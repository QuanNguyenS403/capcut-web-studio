import type { Clip, Project, StabilizeLevel } from '../types/editor'
import type { MediaElementCache } from './compositor'
import { getCanonicalMediaKey, loadIdbCacheEntry, resolveFastMediaSrc, saveIdbCacheEntry } from './db'
import { rgbaToLuma, type LumaFrame } from './tracker'

export interface StabilizeTrajectory {
  key: string
  level: StabilizeLevel
  sourceStart: number
  sourceEnd: number
  cropScale: number
  times: number[]
  dx: number[] // normalized [-0.25..0.25] of frame width
  dy: number[] // normalized [-0.25..0.25] of frame height
  da: number[] // rotation radians
  ds: number[] // scale >= cropScale
  updatedAt: string
}

export interface StabilizeSampleTransform {
  dx: number
  dy: number
  da: number
  ds: number
}

const memoryStabilizeCache = new Map<string, StabilizeTrajectory>()

export function getStabilizeCacheKey(clip: Pick<Clip, 'mediaId' | 'src'>, level: StabilizeLevel): string {
  return `${getCanonicalMediaKey(clip)}::${level}`
}

export function clearStabilizeMemoryCache(): void {
  memoryStabilizeCache.clear()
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

function estimatePairwiseMotion(
  prev: LumaFrame,
  curr: LumaFrame,
  searchRadius = 8
): { dxPx: number; dyPx: number; daRad: number } {
  const w = prev.width
  const h = prev.height
  if (w < 24 || h < 24 || curr.width !== w || curr.height !== h) {
    return { dxPx: 0, dyPx: 0, daRad: 0 }
  }

  const halfPatch = 4 // 9x9 patch
  const marginX = searchRadius + halfPatch + 2
  const marginY = searchRadius + halfPatch + 2
  if (w <= marginX * 2 || h <= marginY * 2) {
    return { dxPx: 0, dyPx: 0, daRad: 0 }
  }

  const cols = [0.25, 0.5, 0.75]
  const rows = [0.28, 0.5, 0.72]
  const dxs: number[] = []
  const dys: number[] = []
  const leftDys: number[] = []
  const rightDys: number[] = []

  for (const ry of rows) {
    for (const rx of cols) {
      const cx = Math.round(rx * w)
      const cy = Math.round(ry * h)
      if (cx < marginX || cx >= w - marginX || cy < marginY || cy >= h - marginY) continue

      // Check patch variance so flat patches don't vote
      let mean = 0
      let cnt = 0
      for (let py = -halfPatch; py <= halfPatch; py++) {
        const rowOff = (cy + py) * w
        for (let px = -halfPatch; px <= halfPatch; px++) {
          mean += prev.luma[rowOff + cx + px]
          cnt++
        }
      }
      mean /= cnt
      let variance = 0
      for (let py = -halfPatch; py <= halfPatch; py++) {
        const rowOff = (cy + py) * w
        for (let px = -halfPatch; px <= halfPatch; px++) {
          const d = prev.luma[rowOff + cx + px] - mean
          variance += d * d
        }
      }
      if (variance / cnt < 18) continue

      let bestSad = Infinity
      let bestDx = 0
      let bestDy = 0

      for (let sy = -searchRadius; sy <= searchRadius; sy++) {
        for (let sx = -searchRadius; sx <= searchRadius; sx++) {
          let sad = 0
          for (let py = -halfPatch; py <= halfPatch; py += 2) {
            const pRow = (cy + py) * w
            const cRow = (cy + py + sy) * w
            for (let px = -halfPatch; px <= halfPatch; px += 2) {
              sad += Math.abs(prev.luma[pRow + cx + px] - curr.luma[cRow + cx + sx + px])
            }
          }
          if (sad < bestSad) {
            bestSad = sad
            bestDx = sx
            bestDy = sy
          }
        }
      }

      dxs.push(bestDx)
      dys.push(bestDy)
      if (rx < 0.4) leftDys.push(bestDy)
      if (rx > 0.6) rightDys.push(bestDy)
    }
  }

  if (dxs.length === 0) return { dxPx: 0, dyPx: 0, daRad: 0 }
  const dxPx = median(dxs)
  const dyPx = median(dys)

  let daRad = 0
  if (leftDys.length > 0 && rightDys.length > 0) {
    const diffY = median(rightDys) - median(leftDys)
    const baseline = Math.max(12, w * 0.5)
    daRad = Math.max(-0.04, Math.min(0.04, Math.atan2(diffY, baseline)))
  }

  return { dxPx, dyPx, daRad }
}

export const STABILIZE_MAX_SAMPLES = 480
export const STABILIZE_OPEN_TIMEOUT_MS = 5000

export function computeStabilizeSampleCount(durationSec: number): number {
  const span = Math.max(0.2, durationSec)
  return Math.max(8, Math.min(STABILIZE_MAX_SAMPLES, Math.round(span * 6)))
}

export function computeStabilizeSmoothRadius(level: StabilizeLevel, sampleFps: number): number {
  const fps = Math.max(0.2, Math.min(60, Number.isFinite(sampleFps) && sampleFps > 0 ? sampleFps : 6))
  if (level === 'minimal') {
    return Math.max(2.0, Math.min(48, 0.5 * fps))
  }
  if (level === 'most_stable') {
    return Math.max(6.0, Math.min(48, 1.85 * fps))
  }
  return Math.max(3.5, Math.min(48, 1.0 * fps))
}

function isFallbackZeroTrajectory(traj: StabilizeTrajectory | null | undefined): boolean {
  if (!traj || !Array.isArray(traj.times) || traj.times.length === 0) return true
  if (traj.times.length <= 2 && traj.dx.every((v) => v === 0) && traj.dy.every((v) => v === 0) && traj.da.every((v) => v === 0)) {
    return true
  }
  return false
}

function gaussianSmooth(arr: number[], radius: number): number[] {
  if (arr.length <= 2 || radius <= 0) return [...arr]
  const out = new Array<number>(arr.length)
  const intRadius = Math.max(1, Math.ceil(radius))
  const sigma = Math.max(0.45, radius * 0.55)
  const twoSigmaSq = 2 * sigma * sigma
  for (let i = 0; i < arr.length; i++) {
    let sum = 0
    let wSum = 0
    const lo = Math.max(0, i - intRadius)
    const hi = Math.min(arr.length - 1, i + intRadius)
    for (let j = lo; j <= hi; j++) {
      const dist = j - i
      const w = Math.exp(-(dist * dist) / twoSigmaSq)
      sum += arr[j] * w
      wSum += w
    }
    out[i] = wSum > 0 ? sum / wSum : arr[i]
  }
  return out
}

export function analyzeLumaFramesStabilize(
  frames: LumaFrame[],
  level: StabilizeLevel,
  cacheKey = 'local-stabilize'
): StabilizeTrajectory {
  if (frames.length === 0) {
    const baseCrop = level === 'minimal' ? 1.04 : level === 'most_stable' ? 1.15 : 1.08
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

  const w = Math.max(1, frames[0].width)
  const h = Math.max(1, frames[0].height)
  const n = frames.length

  const cumX = new Array<number>(n).fill(0)
  const cumY = new Array<number>(n).fill(0)
  const cumA = new Array<number>(n).fill(0)

  for (let i = 1; i < n; i++) {
    const motion = estimatePairwiseMotion(frames[i - 1], frames[i])
    cumX[i] = cumX[i - 1] + motion.dxPx / w
    cumY[i] = cumY[i - 1] + motion.dyPx / h
    cumA[i] = cumA[i - 1] + motion.daRad
  }

  const spanSec = n >= 2 ? frames[n - 1].time - frames[0].time : 0
  const sampleFps = n >= 2 && spanSec > 0 ? (n - 1) / spanSec : 6
  const smoothRadius = computeStabilizeSmoothRadius(level, sampleFps)

  const cfg =
    level === 'minimal'
      ? { blend: 0.62, maxShift: 0.045, maxAngle: 0.025, minCrop: 1.03 }
      : level === 'most_stable'
        ? { blend: 1.0, maxShift: 0.14, maxAngle: 0.075, minCrop: 1.12 }
        : { blend: 0.86, maxShift: 0.085, maxAngle: 0.045, minCrop: 1.07 }

  const smoothX = gaussianSmooth(cumX, smoothRadius)
  const smoothY = gaussianSmooth(cumY, smoothRadius)
  const smoothA = gaussianSmooth(cumA, smoothRadius)

  const times = new Array<number>(n)
  const dx = new Array<number>(n)
  const dy = new Array<number>(n)
  const da = new Array<number>(n)

  let maxReqScale = cfg.minCrop
  const aspect = w / h

  for (let i = 0; i < n; i++) {
    times[i] = Number(frames[i].time.toFixed(3))
    // Correction shifts frame opposite to shake
    const corrX = Math.max(-cfg.maxShift, Math.min(cfg.maxShift, (smoothX[i] - cumX[i]) * cfg.blend))
    const corrY = Math.max(-cfg.maxShift, Math.min(cfg.maxShift, (smoothY[i] - cumY[i]) * cfg.blend))
    const corrA = Math.max(-cfg.maxAngle, Math.min(cfg.maxAngle, (smoothA[i] - cumA[i]) * cfg.blend))

    dx[i] = Number(corrX.toFixed(5))
    dy[i] = Number(corrY.toFixed(5))
    da[i] = Number(corrA.toFixed(5))

    const absA = Math.abs(corrA)
    const cosA = Math.cos(absA)
    const sinA = Math.sin(absA)
    const extentX = 1 + 2 * Math.abs(corrX)
    const extentY = 1 + 2 * Math.abs(corrY)
    const reqX = cosA * extentX + (1 / Math.max(0.25, aspect)) * sinA * extentY
    const reqY = aspect * sinA * extentX + cosA * extentY
    maxReqScale = Math.max(maxReqScale, reqX, reqY)
  }

  const cropScale = Number(Math.min(1.6, maxReqScale + 0.015).toFixed(3))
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

  // Binary search bracket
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
  if (Math.abs(video.currentTime - clamped) < 0.015 && video.readyState >= 2) return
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

  // Try creating a separate muted video element for seeking so we don't disrupt preview playback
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

  onProgress?.(4)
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
      // Cap total analyzed samples at 480 so both short and 10-minute videos stay accurate & compact
      const sampleCount = computeStabilizeSampleCount(span)
      const tw = 96
      const th = Math.max(54, Math.round((project.height / Math.max(1, project.width)) * tw))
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
            frames.push({ time: t, width: tw, height: th, luma: rgbaToLuma(img.data, tw, th) })
          } catch (err) {
            if (err instanceof DOMException && err.name === 'SecurityError') {
              throw err
            }
            break
          }
          onProgress?.(Math.min(96, Math.round(((i + 1) / sampleCount) * 92) + 4))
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

  const traj = analyzeLumaFramesStabilize(frames, level, key)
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
