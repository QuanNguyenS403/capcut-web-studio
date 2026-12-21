import type { Clip, Project, StabilizeLevel } from '../types/editor'
import type { MediaElementCache } from './compositor'
import {
  getCanonicalMediaKey,
  loadIdbCacheEntry,
  requestServerStabilizeAnalysis,
  resolveFastMediaSrc,
  saveIdbCacheEntry,
} from './db'
import { rgbaToLuma, type LumaFrame } from './tracker'

export interface StabilizeTrajectory {
  key: string
  level: StabilizeLevel
  sourceStart: number
  sourceEnd: number
  cropScale: number
  times: number[]
  dx: number[] // normalized shift of video frame on canvas
  dy: number[] // normalized shift of video frame on canvas
  da: number[] // rotation radians (clockwise positive on canvas)
  ds: number[] // scale >= cropScale
  updatedAt: string
}

export interface StabilizeSampleTransform {
  dx: number
  dy: number
  da: number
  ds: number
}

export interface RawMotionTimeline {
  key: string
  times: number[]
  relX: number[] // frame-to-frame scene shift / width (+ = scene content moved right)
  relY: number[] // frame-to-frame scene shift / height (+ = scene content moved down)
  relA: number[] // frame-to-frame scene CW rotation radians
  confidence: number[] // 0..1 per transition (< 0.2 indicates scene cut or unreadable frame)
  aspect: number
  source: 'ffmpeg-vidstab' | 'optical-flow'
}

const memoryStabilizeCache = new Map<string, StabilizeTrajectory>()
const memoryRawMotionCache = new Map<string, RawMotionTimeline>()

export function getStabilizeCacheKey(clip: Pick<Clip, 'mediaId' | 'src'>, level: StabilizeLevel): string {
  return `${getCanonicalMediaKey(clip)}::${level}`
}

export function clearStabilizeMemoryCache(): void {
  memoryStabilizeCache.clear()
  memoryRawMotionCache.clear()
}

export function setCachedStabilizeTrajectory(traj: StabilizeTrajectory): void {
  memoryStabilizeCache.set(traj.key, traj)
}

export function getCachedStabilizeTrajectory(
  clip: Pick<Clip, 'mediaId' | 'src' | 'stabilize' | 'stabilizeConfig'>,
  levelOverride?: StabilizeLevel
): StabilizeTrajectory | null {
  const level = levelOverride || clip.stabilizeConfig?.level || 'recommended'
  const canonicalKey = getStabilizeCacheKey(clip, level)
  const canonicalHit = memoryStabilizeCache.get(canonicalKey)
  if (canonicalHit) return canonicalHit
  const explicitKey = clip.stabilizeConfig?.cacheKey
  if (explicitKey) {
    const explicitHit = memoryStabilizeCache.get(explicitKey)
    if (explicitHit && explicitHit.level === level) return explicitHit
  }
  return null
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) * 0.5 : sorted[mid]
}

/**
 * Light separable [0.15, 0.70, 0.15] pre-filter damps single-pixel sensor noise
 * without washing out fine corner texture used to disambiguate repeating patterns.
 */
function smoothLuma3x3(luma: Float32Array, w: number, h: number): Float32Array {
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const row = y * w
    tmp[row] = luma[row]
    for (let x = 1; x < w - 1; x++) {
      tmp[row + x] = 0.15 * luma[row + x - 1] + 0.7 * luma[row + x] + 0.15 * luma[row + x + 1]
    }
    if (w > 1) tmp[row + w - 1] = luma[row + w - 1]
  }
  for (let x = 0; x < w; x++) {
    out[x] = tmp[x]
    for (let y = 1; y < h - 1; y++) {
      const idx = y * w + x
      out[idx] = 0.15 * tmp[idx - w] + 0.7 * tmp[idx] + 0.15 * tmp[idx + w]
    }
    if (h > 1) out[(h - 1) * w + x] = tmp[(h - 1) * w + x]
  }
  return out
}

interface PatchFlow {
  cx: number
  cy: number
  vx: number
  vy: number
}

function computePatchMean(buf: Float32Array, w: number, cx: number, cy: number, half: number): number {
  let sum = 0
  let cnt = 0
  for (let py = -half; py <= half; py++) {
    const row = (cy + py) * w
    for (let px = -half; px <= half; px++) {
      sum += buf[row + cx + px]
      cnt++
    }
  }
  return cnt > 0 ? sum / cnt : 0
}

function computeZeroMeanSad(
  prevBuf: Float32Array,
  prevMean: number,
  currBuf: Float32Array,
  w: number,
  cx: number,
  cy: number,
  sx: number,
  sy: number,
  half: number
): number {
  const currMean = computePatchMean(currBuf, w, cx + sx, cy + sy, half)
  let sad = 0
  for (let py = -half; py <= half; py++) {
    const pRow = (cy + py) * w
    const cRow = (cy + py + sy) * w
    for (let px = -half; px <= half; px++) {
      const pVal = prevBuf[pRow + cx + px] - prevMean
      const cVal = currBuf[cRow + cx + sx + px] - currMean
      sad += Math.abs(pVal - cVal)
    }
  }
  return sad
}

function buildPyramid2x(buf: Float32Array, w: number, h: number): { buf: Float32Array; w: number; h: number } {
  const w2 = Math.floor(w / 2)
  const h2 = Math.floor(h / 2)
  const out = new Float32Array(w2 * h2)
  for (let y = 0; y < h2; y++) {
    const r0 = (y * 2) * w
    const r1 = r0 + w
    const dstRow = y * w2
    for (let x = 0; x < w2; x++) {
      const sx = x * 2
      out[dstRow + x] = (buf[r0 + sx] + buf[r0 + sx + 1] + buf[r1 + sx] + buf[r1 + sx + 1]) * 0.25
    }
  }
  return { buf: out, w: w2, h: h2 }
}

export function estimatePairwiseMotion(
  prev: LumaFrame,
  curr: LumaFrame,
  searchRadiusOverride?: number,
  preBlurredPrev?: Float32Array,
  preBlurredCurr?: Float32Array,
  prePyrPrev?: { buf: Float32Array; w: number; h: number },
  prePyrCurr?: { buf: Float32Array; w: number; h: number }
): { dxPx: number; dyPx: number; daRad: number; confidence: number } {
  const w = prev.width
  const h = prev.height
  if (w < 24 || h < 24 || curr.width !== w || curr.height !== h) {
    return { dxPx: 0, dyPx: 0, daRad: 0, confidence: 0 }
  }

  const prevBuf = preBlurredPrev ?? smoothLuma3x3(prev.luma, w, h)
  const currBuf = preBlurredCurr ?? smoothLuma3x3(curr.luma, w, h)
  const pyrPrev = prePyrPrev ?? buildPyramid2x(prevBuf, w, h)
  const pyrCurr = prePyrCurr ?? buildPyramid2x(currBuf, w, h)

  const halfPatch = w >= 64 && h >= 48 ? 3 : 2
  const defaultRadius = Math.max(7, Math.min(18, Math.round(Math.min(w, h) * 0.14)))
  const searchRadius = Math.max(
    4,
    Math.min(searchRadiusOverride ?? defaultRadius, Math.floor((Math.min(w, h) - halfPatch * 2 - 4) * 0.4))
  )
  const r2 = Math.ceil(searchRadius / 2)
  const pyrHalf = 2
  const pyrMargin = r2 + pyrHalf + 1
  const margin = Math.max(searchRadius + halfPatch + 1, pyrMargin * 2 + 1)
  if (w <= margin * 2 || h <= margin * 2 || pyrPrev.w <= pyrMargin * 2 || pyrPrev.h <= pyrMargin * 2) {
    return { dxPx: 0, dyPx: 0, daRad: 0, confidence: 0 }
  }

  const gridCols = w >= 80 ? [0.18, 0.39, 0.61, 0.82] : [0.25, 0.5, 0.75]
  const gridRows = h >= 54 ? [0.22, 0.4, 0.6, 0.78] : [0.28, 0.5, 0.72]
  const patchCount = (halfPatch * 2 + 1) * (halfPatch * 2 + 1)
  const flows: PatchFlow[] = []

  for (const ry of gridRows) {
    for (const rx of gridCols) {
      const cx = Math.max(margin, Math.min(w - 1 - margin, Math.round(rx * w)))
      const cy = Math.max(margin, Math.min(h - 1 - margin, Math.round(ry * h)))
      if (cx < margin || cx >= w - margin || cy < margin || cy >= h - margin) continue

      const prevMean = computePatchMean(prevBuf, w, cx, cy, halfPatch)
      let variance = 0
      let gradEnergy = 0
      for (let py = -halfPatch; py <= halfPatch; py++) {
        const row = (cy + py) * w
        for (let px = -halfPatch; px <= halfPatch; px++) {
          const idx = row + cx + px
          const d = prevBuf[idx] - prevMean
          variance += d * d
          gradEnergy += Math.abs(prevBuf[idx + 1] - prevBuf[idx - 1]) + Math.abs(prevBuf[idx + w] - prevBuf[idx - w])
        }
      }
      const patchVar = variance / patchCount
      const meanGrad = gradEnergy / patchCount
      if (patchVar < 10 || meanGrad < 1.8) continue

      // 1. Coarse 2x-averaged pyramid search (fast & immune to thin-edge aliasing)
      let coarseDx = 0
      let coarseDy = 0
      const cx2 = Math.floor(cx / 2)
      const cy2 = Math.floor(cy / 2)
      if (cx2 >= pyrMargin && cx2 < pyrPrev.w - pyrMargin && cy2 >= pyrMargin && cy2 < pyrPrev.h - pyrMargin) {
        const pMean2 = computePatchMean(pyrPrev.buf, pyrPrev.w, cx2, cy2, pyrHalf)
        const pCount2 = (pyrHalf * 2 + 1) * (pyrHalf * 2 + 1)
        let bestPyrScore = Infinity
        for (let sy2 = -r2; sy2 <= r2; sy2++) {
          for (let sx2 = -r2; sx2 <= r2; sx2++) {
            const sad2 = computeZeroMeanSad(pyrPrev.buf, pMean2, pyrCurr.buf, pyrPrev.w, cx2, cy2, sx2, sy2, pyrHalf)
            const score2 = sad2 + pCount2 * 0.02 * (Math.abs(sx2) + Math.abs(sy2))
            if (score2 < bestPyrScore) {
              bestPyrScore = score2
              coarseDx = Math.max(-searchRadius, Math.min(searchRadius, sx2 * 2))
              coarseDy = Math.max(-searchRadius, Math.min(searchRadius, sy2 * 2))
            }
          }
        }
      }

      // 2. Full-res step=1 refinement around pyramid winner AND always core [-2..+2] around (0, 0)
      let bestSad = Infinity
      let bestScore = Infinity
      let bestDx = 0
      let bestDy = 0

      const scanFineBox = (centerX: number, centerY: number, boxR: number) => {
        const minX = Math.max(-searchRadius, centerX - boxR)
        const maxX = Math.min(searchRadius, centerX + boxR)
        const minY = Math.max(-searchRadius, centerY - boxR)
        const maxY = Math.min(searchRadius, centerY + boxR)
        for (let sy = minY; sy <= maxY; sy++) {
          for (let sx = minX; sx <= maxX; sx++) {
            const sad = computeZeroMeanSad(prevBuf, prevMean, currBuf, w, cx, cy, sx, sy, halfPatch)
            const score = sad + patchCount * 0.02 * (Math.abs(sx) + Math.abs(sy))
            if (score < bestScore) {
              bestScore = score
              bestSad = sad
              bestDx = sx
              bestDy = sy
            }
          }
        }
      }

      scanFineBox(coarseDx, coarseDy, 2)
      if (Math.abs(coarseDx) > 2 || Math.abs(coarseDy) > 2) {
        scanFineBox(0, 0, 2)
      }

      // Match quality gate prevents blank/occluded blocks from voting
      const normErr = bestSad / (patchCount * Math.max(8, Math.sqrt(patchVar)))
      if (normErr > 1.75) continue

      // 2D quadratic parabolic sub-pixel refinement
      let subX = 0
      let subY = 0
      if (bestDx - 1 >= -searchRadius && bestDx + 1 <= searchRadius) {
        const sadL = computeZeroMeanSad(prevBuf, prevMean, currBuf, w, cx, cy, bestDx - 1, bestDy, halfPatch)
        const sadR = computeZeroMeanSad(prevBuf, prevMean, currBuf, w, cx, cy, bestDx + 1, bestDy, halfPatch)
        const denomX = sadL - 2 * bestSad + sadR
        if (denomX > 1e-3) {
          subX = Math.max(-0.5, Math.min(0.5, (0.5 * (sadL - sadR)) / denomX))
        }
      }
      if (bestDy - 1 >= -searchRadius && bestDy + 1 <= searchRadius) {
        const sadU = computeZeroMeanSad(prevBuf, prevMean, currBuf, w, cx, cy, bestDx, bestDy - 1, halfPatch)
        const sadD = computeZeroMeanSad(prevBuf, prevMean, currBuf, w, cx, cy, bestDx, bestDy + 1, halfPatch)
        const denomY = sadU - 2 * bestSad + sadD
        if (denomY > 1e-3) {
          subY = Math.max(-0.5, Math.min(0.5, (0.5 * (sadU - sadD)) / denomY))
        }
      }

      flows.push({
        cx,
        cy,
        vx: bestDx + subX,
        vy: bestDy + subY,
      })
    }
  }

  if (flows.length === 0) return { dxPx: 0, dyPx: 0, daRad: 0, confidence: 0 }

  // Robust 4-iteration Huber/Tukey IRLS rigid 3-DOF fit (tx, ty, da)
  // Centered model: vx_i ≈ tx - da * (cy_i - h/2), vy_i ≈ ty + da * (cx_i - w/2)
  let tx = median(flows.map((f) => f.vx))
  let ty = median(flows.map((f) => f.vy))
  let da = 0
  const halfW = w * 0.5
  const halfH = h * 0.5

  if (flows.length >= 3) {
    for (let iter = 0; iter < 4; iter++) {
      const residuals: number[] = new Array(flows.length)
      for (let k = 0; k < flows.length; k++) {
        const f = flows[k]
        const rx = f.cx - halfW
        const ry = f.cy - halfH
        const resX = f.vx - (tx - da * ry)
        const resY = f.vy - (ty + da * rx)
        residuals[k] = Math.hypot(resX, resY)
      }
      const mad = Math.max(0.38, 1.4826 * median(residuals))

      let wSum = 0
      let sumRx = 0
      let sumRy = 0
      let sumVx = 0
      let sumVy = 0
      const weights = new Float64Array(flows.length)

      for (let k = 0; k < flows.length; k++) {
        const r = residuals[k]
        let wt = 1
        if (r > 3.2 * mad) wt = 0
        else if (r > 1.2 * mad) wt = (1.2 * mad) / r
        weights[k] = wt
        if (wt > 0) {
          const f = flows[k]
          wSum += wt
          sumRx += wt * (f.cx - halfW)
          sumRy += wt * (f.cy - halfH)
          sumVx += wt * f.vx
          sumVy += wt * f.vy
        }
      }

      if (wSum <= 1e-6) break
      const meanRx = sumRx / wSum
      const meanRy = sumRy / wSum
      const meanVx = sumVx / wSum
      const meanVy = sumVy / wSum

      let denA = 0
      let numA = 0
      for (let k = 0; k < flows.length; k++) {
        const wt = weights[k]
        if (wt <= 0) continue
        const f = flows[k]
        const ux = f.cx - halfW - meanRx
        const uy = f.cy - halfH - meanRy
        const dvx = f.vx - meanVx
        const dvy = f.vy - meanVy
        denA += wt * (ux * ux + uy * uy)
        numA += wt * (ux * dvy - uy * dvx)
      }

      const nextDa = denA > 24 ? Math.max(-0.08, Math.min(0.08, numA / denA)) : 0
      tx = meanVx + nextDa * meanRy
      ty = meanVy - nextDa * meanRx
      da = nextDa
    }
  }

  let inliers = 0
  for (const f of flows) {
    const rx = f.cx - halfW
    const ry = f.cy - halfH
    const err = Math.hypot(f.vx - (tx - da * ry), f.vy - (ty + da * rx))
    if (err <= 1.75) inliers++
  }

  const confidence =
    flows.length < 3
      ? Math.min(0.65, flows.length * 0.25)
      : Math.max(0, Math.min(1, inliers / Math.max(3, flows.length * 0.65)))

  return {
    dxPx: tx,
    dyPx: ty,
    daRad: da,
    confidence,
  }
}

export const STABILIZE_TARGET_FPS = 18
export const STABILIZE_MAX_SAMPLES = 900
export const STABILIZE_OPEN_TIMEOUT_MS = 5000

export function computeStabilizeSampleCount(durationSec: number): number {
  const span = Math.max(0.2, durationSec)
  return Math.max(8, Math.min(STABILIZE_MAX_SAMPLES, Math.round(span * STABILIZE_TARGET_FPS)))
}

export function computeStabilizeSmoothRadius(level: StabilizeLevel, sampleFps: number): number {
  const fps = Math.max(0.2, Math.min(60, Number.isFinite(sampleFps) && sampleFps > 0 ? sampleFps : STABILIZE_TARGET_FPS))
  if (level === 'minimal') {
    return Math.max(2.0, Math.min(48, 0.5 * fps))
  }
  if (level === 'most_stable') {
    return Math.max(6.0, Math.min(64, 1.85 * fps))
  }
  return Math.max(3.5, Math.min(54, 1.0 * fps))
}

function isFallbackZeroTrajectory(traj: StabilizeTrajectory | null | undefined): boolean {
  if (!traj || !Array.isArray(traj.times) || traj.times.length === 0) return true
  if (traj.times.length <= 2 && traj.dx.every((v) => v === 0) && traj.dy.every((v) => v === 0) && traj.da.every((v) => v === 0)) {
    return true
  }
  return false
}

/**
 * Tangent-reflected Gaussian smoothing preserves linear pans across clip start/end
 * boundaries without introducing boundary snap artifacts.
 */
function gaussianSmoothSegmentReflected(arr: number[], loBound: number, hiBound: number, radius: number): number[] {
  const segLen = hiBound - loBound + 1
  if (segLen <= 2 || radius <= 0) {
    return arr.slice(loBound, hiBound + 1)
  }
  const intRadius = Math.max(1, Math.min(segLen * 2, Math.ceil(radius)))
  const sigma = Math.max(0.55, radius * 0.55)
  const twoSigmaSq = 2 * sigma * sigma

  const weights = new Float64Array(intRadius * 2 + 1)
  for (let d = -intRadius; d <= intRadius; d++) {
    weights[d + intRadius] = Math.exp(-(d * d) / twoSigmaSq)
  }

  const out = new Array<number>(segLen)
  const sampleAt = (idx: number): number => {
    if (idx < loBound) {
      const mirror = Math.min(hiBound, loBound + (loBound - idx))
      return 2 * arr[loBound] - arr[mirror]
    }
    if (idx > hiBound) {
      const mirror = Math.max(loBound, hiBound - (idx - hiBound))
      return 2 * arr[hiBound] - arr[mirror]
    }
    return arr[idx]
  }

  for (let i = loBound; i <= hiBound; i++) {
    let sum = 0
    let wSum = 0
    for (let d = -intRadius; d <= intRadius; d++) {
      const w = weights[d + intRadius]
      sum += sampleAt(i + d) * w
      wSum += w
    }
    out[i - loBound] = wSum > 0 ? sum / wSum : arr[i]
  }
  return out
}

function softClampCorrection(val: number, limit: number): number {
  const abs = Math.abs(val)
  if (abs <= limit * 0.7) return val
  const excess = (abs - limit * 0.7) / Math.max(1e-6, limit * 0.3)
  return Math.sign(val) * (limit * 0.7 + limit * 0.3 * Math.tanh(excess))
}

export function smoothRelativeMotionToTrajectory(
  raw: RawMotionTimeline,
  level: StabilizeLevel,
  cacheKey = 'local-stabilize'
): StabilizeTrajectory {
  const n = raw.times.length
  const baseCrop = level === 'minimal' ? 1.03 : level === 'most_stable' ? 1.12 : 1.07
  if (n === 0) {
    return {
      key: cacheKey,
      level,
      sourceStart: 0,
      sourceEnd: 0,
      cropScale: baseCrop,
      times: [0],
      dx: [0],
      dy: [0],
      da: [0],
      ds: [baseCrop],
      updatedAt: new Date().toISOString(),
    }
  }

  const cfg =
    level === 'minimal'
      ? { blend: 0.65, maxShift: 0.045, maxAngle: 0.025, minCrop: 1.03 }
      : level === 'most_stable'
        ? { blend: 1.0, maxShift: 0.14, maxAngle: 0.075, minCrop: 1.12 }
        : { blend: 0.88, maxShift: 0.085, maxAngle: 0.045, minCrop: 1.07 }

  const times = new Array<number>(n)
  const dx = new Array<number>(n).fill(0)
  const dy = new Array<number>(n).fill(0)
  const da = new Array<number>(n).fill(0)

  for (let i = 0; i < n; i++) {
    times[i] = Number(raw.times[i].toFixed(4))
  }

  // Partition by low-confidence scene cuts so smoothing never pulls across hard cuts
  const segments: Array<[number, number]> = []
  let segStart = 0
  for (let i = 1; i < n; i++) {
    if ((raw.confidence[i] ?? 1) < 0.2) {
      if (i - 1 >= segStart) segments.push([segStart, i - 1])
      segStart = i
    }
  }
  segments.push([segStart, n - 1])

  const aspect = Math.max(0.25, raw.aspect || 16 / 9)
  let maxReqScale = cfg.minCrop
  const microDeadzone = level === 'most_stable' ? 0.0001 : 0.00018

  for (const [s, e] of segments) {
    const segLen = e - s + 1
    if (segLen < 2) continue

    const cumX = new Array<number>(n).fill(0)
    const cumY = new Array<number>(n).fill(0)
    const cumA = new Array<number>(n).fill(0)

    for (let i = s + 1; i <= e; i++) {
      cumX[i] = cumX[i - 1] + (raw.relX[i] || 0)
      cumY[i] = cumY[i - 1] + (raw.relY[i] || 0)
      cumA[i] = cumA[i - 1] + (raw.relA[i] || 0)
    }

    const spanSec = times[e] - times[s]
    const sampleFps = spanSec > 0 ? (segLen - 1) / spanSec : STABILIZE_TARGET_FPS
    const smoothRadius = computeStabilizeSmoothRadius(level, sampleFps)

    const smoothX = gaussianSmoothSegmentReflected(cumX, s, e, smoothRadius)
    const smoothY = gaussianSmoothSegmentReflected(cumY, s, e, smoothRadius)
    const smoothA = gaussianSmoothSegmentReflected(cumA, s, e, smoothRadius)

    for (let k = 0; k < segLen; k++) {
      const i = s + k
      let corrX = softClampCorrection((smoothX[k] - cumX[i]) * cfg.blend, cfg.maxShift)
      let corrY = softClampCorrection((smoothY[k] - cumY[i]) * cfg.blend, cfg.maxShift)
      let corrA = softClampCorrection((smoothA[k] - cumA[i]) * cfg.blend, cfg.maxAngle)

      if (Math.abs(corrX) < microDeadzone) corrX = 0
      if (Math.abs(corrY) < microDeadzone) corrY = 0
      if (Math.abs(corrA) < microDeadzone * 0.5) corrA = 0

      dx[i] = Number(corrX.toFixed(5))
      dy[i] = Number(corrY.toFixed(5))
      da[i] = Number(corrA.toFixed(5))

      const absA = Math.abs(corrA)
      const cosA = Math.cos(absA)
      const sinA = Math.sin(absA)
      const extentX = 1 + 2 * Math.abs(corrX)
      const extentY = 1 + 2 * Math.abs(corrY)
      const reqX = cosA * extentX + (1 / aspect) * sinA * extentY
      const reqY = aspect * sinA * extentX + cosA * extentY
      maxReqScale = Math.max(maxReqScale, reqX, reqY)
    }
  }

  const hasAnyMotion = dx.some((v) => v !== 0) || dy.some((v) => v !== 0) || da.some((v) => v !== 0)
  const cropScale = hasAnyMotion
    ? Number(Math.min(1.6, maxReqScale + 0.015).toFixed(3))
    : Number(cfg.minCrop.toFixed(3))
  const ds = new Array<number>(n).fill(cropScale)

  return {
    key: cacheKey,
    level,
    sourceStart: times[0],
    sourceEnd: times[n - 1],
    cropScale,
    times,
    dx,
    dy,
    da,
    ds,
    updatedAt: new Date().toISOString(),
  }
}

export function analyzeLumaFramesStabilize(
  frames: LumaFrame[],
  level: StabilizeLevel,
  cacheKey = 'local-stabilize'
): StabilizeTrajectory {
  if (frames.length === 0) {
    return smoothRelativeMotionToTrajectory(
      { key: cacheKey, times: [], relX: [], relY: [], relA: [], confidence: [], aspect: 16 / 9, source: 'optical-flow' },
      level,
      cacheKey
    )
  }

  const w = Math.max(1, frames[0].width)
  const h = Math.max(1, frames[0].height)
  const n = frames.length

  const times = new Array<number>(n)
  const relX = new Array<number>(n).fill(0)
  const relY = new Array<number>(n).fill(0)
  const relA = new Array<number>(n).fill(0)
  const confidence = new Array<number>(n).fill(1)

  times[0] = frames[0].time
  let prevBlur = smoothLuma3x3(frames[0].luma, w, h)
  let prevPyr = buildPyramid2x(prevBlur, w, h)

  for (let i = 1; i < n; i++) {
    times[i] = frames[i].time
    if (frames[i].width !== w || frames[i].height !== h) {
      confidence[i] = 0
      continue
    }
    const currBlur = smoothLuma3x3(frames[i].luma, w, h)
    const currPyr = buildPyramid2x(currBlur, w, h)
    const motion = estimatePairwiseMotion(frames[i - 1], frames[i], undefined, prevBlur, currBlur, prevPyr, currPyr)
    relX[i] = motion.dxPx / w
    relY[i] = motion.dyPx / h
    relA[i] = motion.daRad
    confidence[i] = motion.confidence
    prevBlur = currBlur
    prevPyr = currPyr
  }

  return smoothRelativeMotionToTrajectory(
    {
      key: cacheKey,
      times,
      relX,
      relY,
      relA,
      confidence,
      aspect: w / h,
      source: 'optical-flow',
    },
    level,
    cacheKey
  )
}

export function evaluateStabilizeTrajectoryAt(
  traj: StabilizeTrajectory,
  sourceTime: number
): StabilizeSampleTransform {
  const { times, dx, dy, da, ds, cropScale } = traj
  const n = times.length
  if (n === 0) return { dx: 0, dy: 0, da: 0, ds: cropScale || 1 }
  if (n === 1 || sourceTime <= times[0]) {
    return { dx: dx[0], dy: dy[0], da: da[0], ds: ds[0] ?? cropScale }
  }
  if (sourceTime >= times[n - 1]) {
    return { dx: dx[n - 1], dy: dy[n - 1], da: da[n - 1], ds: ds[n - 1] ?? cropScale }
  }

  let lo = 0
  let hi = n - 1
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] <= sourceTime) lo = mid
    else hi = mid
  }
  const span = Math.max(1e-6, times[hi] - times[lo])
  const t = Math.max(0, Math.min(1, (sourceTime - times[lo]) / span))

  return {
    dx: dx[lo] + (dx[hi] - dx[lo]) * t,
    dy: dy[lo] + (dy[hi] - dy[lo]) * t,
    da: da[lo] + (da[hi] - da[lo]) * t,
    ds: (ds[lo] ?? cropScale) + ((ds[hi] ?? cropScale) - (ds[lo] ?? cropScale)) * t,
  }
}

async function seekDetachedVideo(video: HTMLVideoElement, targetSec: number): Promise<void> {
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : targetSec
  const clamped = Math.max(0, Math.min(dur, targetSec))
  if (Math.abs(video.currentTime - clamped) < 0.008 && video.readyState >= 2) return
  await new Promise<void>((resolve) => {
    let done = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = () => {
      if (done) return
      done = true
      if (timer !== undefined) clearTimeout(timer)
      video.removeEventListener('seeked', finish)
      resolve()
    }
    video.addEventListener('seeked', finish, { once: true })
    timer = setTimeout(finish, 600)
    try {
      video.currentTime = clamped
    } catch {
      finish()
    }
  })
}

async function openAnalysisVideoElement(src: string, mediaCache: MediaElementCache): Promise<{ video: HTMLVideoElement; owned: boolean } | null> {
  if (typeof document === 'undefined' || !src) return null
  const fastSrc = resolveFastMediaSrc(src)

  const v = document.createElement('video')
  v.muted = true
  v.playsInline = true
  v.preload = 'auto'
  if (!fastSrc.startsWith('blob:') && !fastSrc.startsWith('data:')) {
    v.crossOrigin = 'anonymous'
  }
  v.src = fastSrc

  const loaded = await new Promise<boolean>((resolve) => {
    if (v.readyState >= 2) {
      resolve(true)
      return
    }
    let settled = false
    const done = (ok: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(ok)
    }
    const timer = setTimeout(() => done(v.readyState >= 2), STABILIZE_OPEN_TIMEOUT_MS)
    v.addEventListener('loadeddata', () => done(true), { once: true })
    v.addEventListener('canplay', () => done(true), { once: true })
    v.addEventListener('error', () => done(false), { once: true })
  })

  if (loaded && v.videoWidth > 0 && v.videoHeight > 0) {
    return { video: v, owned: true }
  }
  try {
    v.removeAttribute('src')
    v.load?.()
  } catch {}

  const existing = mediaCache.videos.get(src) || mediaCache.videos.get(fastSrc)
  if (existing && existing.readyState >= 2 && existing.videoWidth > 0) {
    return { video: existing, owned: false }
  }
  return null
}

export async function analyzeClipStabilize(
  clip: Clip,
  project: Project,
  mediaCache: MediaElementCache,
  level: StabilizeLevel,
  onProgress?: (pct: number) => void,
  options?: { signal?: AbortSignal }
): Promise<StabilizeTrajectory> {
  const signal = options?.signal
  if (signal?.aborted) {
    throw new DOMException('Stabilize analysis aborted', 'AbortError')
  }

  const key = getStabilizeCacheKey(clip, level)
  const cachedMem = memoryStabilizeCache.get(key)
  if (cachedMem) {
    onProgress?.(100)
    return cachedMem
  }

  const cachedIdb = await loadIdbCacheEntry<StabilizeTrajectory>(key)
  if (cachedIdb && !isFallbackZeroTrajectory(cachedIdb)) {
    memoryStabilizeCache.set(key, cachedIdb)
    onProgress?.(100)
    return cachedIdb
  }

  // Re-smooth instantly if raw per-frame motion has already been analyzed for another level
  const canonicalKey = getCanonicalMediaKey(clip)
  const rawCached = memoryRawMotionCache.get(canonicalKey)
  if (rawCached && rawCached.times.length >= 2) {
    const traj = smoothRelativeMotionToTrajectory(rawCached, level, key)
    memoryStabilizeCache.set(key, traj)
    await saveIdbCacheEntry(traj)
    onProgress?.(100)
    return traj
  }

  onProgress?.(6)

  // Fast path: server-side FFmpeg vidstabdetect analyzes all native frames (30/60fps) in C
  if (clip.src) {
    const serverMotion = await requestServerStabilizeAnalysis(clip.src, signal)
    if (signal?.aborted) {
      throw new DOMException('Stabilize analysis aborted', 'AbortError')
    }
    if (serverMotion) {
      const rawTimeline: RawMotionTimeline = {
        key: canonicalKey,
        times: serverMotion.times,
        relX: serverMotion.relX,
        relY: serverMotion.relY,
        relA: serverMotion.relA,
        confidence: serverMotion.confidence,
        aspect: serverMotion.aspect || (project.width / Math.max(1, project.height)),
        source: 'ffmpeg-vidstab',
      }
      memoryRawMotionCache.set(canonicalKey, rawTimeline)
      const traj = smoothRelativeMotionToTrajectory(rawTimeline, level, key)
      memoryStabilizeCache.set(key, traj)
      await saveIdbCacheEntry(traj)
      onProgress?.(100)
      return traj
    }
  }

  // Client-side fallback: sub-pixel ZSAD optical flow using natural video aspect ratio
  onProgress?.(10)
  const opened = clip.src ? await openAnalysisVideoElement(clip.src, mediaCache) : null
  if (signal?.aborted) {
    if (opened?.owned) {
      try {
        opened.video.removeAttribute('src')
        opened.video.load?.()
      } catch {}
    }
    throw new DOMException('Stabilize analysis aborted', 'AbortError')
  }
  const frames: LumaFrame[] = []

  if (opened && typeof document !== 'undefined') {
    const { video, owned } = opened
    try {
      const srcDur =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : clip.sourceDuration || clip.duration
      const startSec = 0
      const endSec = Math.max(0.2, srcDur)
      const span = endSec - startSec
      const sampleCount = computeStabilizeSampleCount(span)
      const vw = video.videoWidth || project.width || 160
      const vh = video.videoHeight || project.height || 90
      const vidAspect = vw / Math.max(1, vh)
      const tw = 160
      const th = Math.max(54, Math.min(288, Math.round(tw / Math.max(0.35, vidAspect))))
      const canvas = document.createElement('canvas')
      canvas.width = tw
      canvas.height = th
      const ctx = canvas.getContext('2d', { willReadFrequently: true })

      if (ctx) {
        for (let i = 0; i < sampleCount; i++) {
          if (signal?.aborted) {
            throw new DOMException('Stabilize analysis aborted', 'AbortError')
          }
          const t = startSec + (i / Math.max(1, sampleCount - 1)) * span
          await seekDetachedVideo(video, t)
          if (signal?.aborted) {
            throw new DOMException('Stabilize analysis aborted', 'AbortError')
          }
          try {
            ctx.clearRect(0, 0, tw, th)
            ctx.drawImage(video, 0, 0, tw, th)
            const img = ctx.getImageData(0, 0, tw, th)
            const fw = img.width || tw
            const fh = img.height || th
            frames.push({ time: t, width: fw, height: fh, luma: rgbaToLuma(img.data, fw, fh) })
          } catch (err) {
            if (err instanceof DOMException && err.name === 'SecurityError') {
              throw err
            }
            break
          }
          onProgress?.(Math.min(96, Math.round(((i + 1) / sampleCount) * 86) + 10))
        }
      }
    } finally {
      if (owned) {
        try {
          opened.video.removeAttribute('src')
          opened.video.load?.()
        } catch {}
      }
    }
  }

  // Fallback trajectory if video stream couldn't be read (e.g. headless/mock/slow load):
  // Do NOT persist all-zero fallback into IndexedDB or memory cache so future retries can analyze properly.
  if (frames.length < 2) {
    const span = Math.max(0.5, clip.sourceDuration || clip.duration)
    const fallbackTraj = analyzeLumaFramesStabilize(
      [
        { time: 0, width: 96, height: 54, luma: new Float32Array(96 * 54) },
        { time: span, width: 96, height: 54, luma: new Float32Array(96 * 54) },
      ],
      level,
      key
    )
    onProgress?.(100)
    return fallbackTraj
  }

  const w = Math.max(1, frames[0].width)
  const h = Math.max(1, frames[0].height)
  const n = frames.length
  const times = new Array<number>(n)
  const relX = new Array<number>(n).fill(0)
  const relY = new Array<number>(n).fill(0)
  const relA = new Array<number>(n).fill(0)
  const confidence = new Array<number>(n).fill(1)
  times[0] = frames[0].time
  let prevBlur = smoothLuma3x3(frames[0].luma, w, h)
  let prevPyr = buildPyramid2x(prevBlur, w, h)
  for (let i = 1; i < n; i++) {
    times[i] = frames[i].time
    if (frames[i].width !== w || frames[i].height !== h) {
      confidence[i] = 0
      continue
    }
    const currBlur = smoothLuma3x3(frames[i].luma, w, h)
    const currPyr = buildPyramid2x(currBlur, w, h)
    const motion = estimatePairwiseMotion(frames[i - 1], frames[i], undefined, prevBlur, currBlur, prevPyr, currPyr)
    relX[i] = motion.dxPx / w
    relY[i] = motion.dyPx / h
    relA[i] = motion.daRad
    confidence[i] = motion.confidence
    prevBlur = currBlur
    prevPyr = currPyr
  }
  const rawTimeline: RawMotionTimeline = {
    key: canonicalKey,
    times,
    relX,
    relY,
    relA,
    confidence,
    aspect: w / h,
    source: 'optical-flow',
  }
  memoryRawMotionCache.set(canonicalKey, rawTimeline)

  const traj = smoothRelativeMotionToTrajectory(rawTimeline, level, key)
  memoryStabilizeCache.set(key, traj)
  await saveIdbCacheEntry(traj)
  onProgress?.(100)
  return traj
}

export async function hydrateStabilizeCacheForProject(project: Project): Promise<boolean> {
  let hydrated = false
  const loads: Promise<void>[] = []
  for (const tr of project.tracks) {
    if (tr.hidden || tr.type === 'audio') continue
    for (const clip of tr.clips) {
      if (clip.kind !== 'video' || !(clip.stabilizeConfig?.enabled || clip.stabilize)) continue
      const level = clip.stabilizeConfig?.level || 'recommended'
      if (getCachedStabilizeTrajectory(clip, level)) continue
      const key = getStabilizeCacheKey(clip, level)
      loads.push(
        loadIdbCacheEntry<StabilizeTrajectory>(key).then((entry) => {
          if (entry && !isFallbackZeroTrajectory(entry)) {
            memoryStabilizeCache.set(key, entry)
            hydrated = true
          }
        })
      )
    }
  }
  if (loads.length > 0) {
    await Promise.allSettled(loads)
  }
  return hydrated
}

export async function prewarmStabilizeForProject(
  project: Project,
  mediaCache: MediaElementCache
): Promise<void> {
  const tasks: Promise<unknown>[] = []
  for (const tr of project.tracks) {
    if (tr.hidden || tr.type === 'audio') continue
    for (const clip of tr.clips) {
      if (clip.kind === 'video' && (clip.stabilizeConfig?.enabled || clip.stabilize)) {
        const level = clip.stabilizeConfig?.level || 'recommended'
        if (!getCachedStabilizeTrajectory(clip, level)) {
          tasks.push(analyzeClipStabilize(clip, project, mediaCache, level))
        }
      }
    }
  }
  if (tasks.length > 0) {
    await Promise.allSettled(tasks)
  }
}
