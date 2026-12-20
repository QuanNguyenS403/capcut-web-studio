import type { Clip, MakeupConfig, ReshapeConfig, RetouchBodyConfig } from '../types/editor'
import { getCanonicalMediaKey } from './db'
import {
  hasActiveBody,
  hasActiveMakeup,
  hasActiveReshape,
  hasActiveRetouchFace,
  MAKEUP_LOOK_PRESETS,
  SKIN_TONE_PRESETS,
} from './retouchCatalog'

export interface Point2D {
  x: number
  y: number
}

export interface FaceLandmarks {
  id: number
  confidence: number
  box: { x: number; y: number; w: number; h: number }
  center: Point2D
  leftEye: Point2D
  rightEye: Point2D
  leftBrow: Point2D
  rightBrow: Point2D
  noseRoot: Point2D
  noseBridge: Point2D
  noseTip: Point2D
  leftNostril: Point2D
  rightNostril: Point2D
  mouthCenter: Point2D
  mouthLeft: Point2D
  mouthRight: Point2D
  upperLip: Point2D
  lowerLip: Point2D
  chin: Point2D
  forehead: Point2D
  hairline: Point2D
  leftCheek: Point2D
  rightCheek: Point2D
  leftJaw: Point2D
  rightJaw: Point2D
  underEyeLeft: Point2D
  underEyeRight: Point2D
  smileLeft: Point2D
  smileRight: Point2D
}

export interface CachedLandmarksEntry {
  faces: FaceLandmarks[]
  skinRatio: number
}

const landmarkLruCache = new Map<string, CachedLandmarksEntry>()
const MAX_LANDMARK_CACHE = 240

export function clearLandmarkCache(): void {
  landmarkLruCache.clear()
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = (hex || '#ffffff').replace('#', '')
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  const num = Number.parseInt(full, 16)
  if (Number.isNaN(num)) return [235, 192, 163]
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255]
}

export function computeSkinMask(data: Uint8ClampedArray, kw: number, kh: number): { mask: Float32Array; skinRatio: number } {
  const len = kw * kh
  const mask = new Float32Array(len)
  let skinCount = 0

  for (let i = 0; i < len; i++) {
    const p = i * 4
    if (data[p + 3] < 20) continue
    const r = data[p]
    const g = data[p + 1]
    const b = data[p + 2]

    const y = 0.299 * r + 0.587 * g + 0.114 * b
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b

    if (y > 42 && cb >= 76 && cb <= 129 && cr >= 132 && cr <= 175 && r > g && r > b && r - Math.min(g, b) > 12) {
      const cbDist = Math.abs(cb - 103) / 27
      const crDist = Math.abs(cr - 151) / 23
      const prob = clamp(1 - 0.45 * (cbDist * cbDist + crDist * crDist), 0.25, 1)
      mask[i] = prob
      if (prob > 0.4) skinCount++
    }
  }

  return { mask, skinRatio: skinCount / Math.max(1, len) }
}

function buildFaceFromBox(
  id: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  confidence: number,
  data?: Uint8ClampedArray,
  kw?: number,
  kh?: number
): FaceLandmarks {
  const cx = bx + bw * 0.5
  const cy = by + bh * 0.5

  let lx = bx + bw * 0.33
  let ly = by + bh * 0.38
  let rx = bx + bw * 0.67
  let ry = by + bh * 0.38
  let mx = cx
  let my = by + bh * 0.72

  // Refine eyes & mouth centroids from image luminance/chroma if pixel buffer is provided
  if (data && kw && kh && bw >= 16 && bh >= 16) {
    let bestLScore = Infinity
    let bestRScore = Infinity
    const eyMin = clamp(Math.floor(by + bh * 0.28), 0, kh - 1)
    const eyMax = clamp(Math.floor(by + bh * 0.48), 0, kh - 1)
    const lMin = clamp(Math.floor(bx + bw * 0.2), 0, kw - 1)
    const lMax = clamp(Math.floor(bx + bw * 0.45), 0, kw - 1)
    const rMin = clamp(Math.floor(bx + bw * 0.55), 0, kw - 1)
    const rMax = clamp(Math.floor(bx + bw * 0.8), 0, kw - 1)

    for (let y = eyMin; y <= eyMax; y += 2) {
      for (let x = lMin; x <= lMax; x += 2) {
        const p = (y * kw + x) * 4
        const luma = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
        if (luma < bestLScore) {
          bestLScore = luma
          lx = x
          ly = y
        }
      }
      for (let x = rMin; x <= rMax; x += 2) {
        const p = (y * kw + x) * 4
        const luma = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
        if (luma < bestRScore) {
          bestRScore = luma
          rx = x
          ry = y
        }
      }
    }

    // Refine mouth by highest (r - g*0.7 - b*0.3) red lip score
    let bestMouthScore = -Infinity
    const mYMin = clamp(Math.floor(by + bh * 0.64), 0, kh - 1)
    const mYMax = clamp(Math.floor(by + bh * 0.84), 0, kh - 1)
    const mXMin = clamp(Math.floor(bx + bw * 0.34), 0, kw - 1)
    const mXMax = clamp(Math.floor(bx + bw * 0.66), 0, kw - 1)
    let sumMX = 0
    let sumMY = 0
    let mCnt = 0
    for (let y = mYMin; y <= mYMax; y += 2) {
      for (let x = mXMin; x <= mXMax; x += 2) {
        const p = (y * kw + x) * 4
        const redScore = data[p] - 0.65 * data[p + 1] - 0.35 * data[p + 2]
        if (redScore > bestMouthScore) {
          bestMouthScore = redScore
        }
        if (redScore > 26) {
          sumMX += x
          sumMY += y
          mCnt++
        }
      }
    }
    if (mCnt >= 3) {
      mx = sumMX / mCnt
      my = sumMY / mCnt
    }
  }

  const eyeMidX = (lx + rx) * 0.5
  const eyeMidY = (ly + ry) * 0.5
  const eyeDist = Math.max(bw * 0.2, rx - lx)

  return {
    id,
    confidence,
    box: { x: bx, y: by, w: bw, h: bh },
    center: { x: cx, y: cy },
    leftEye: { x: lx, y: ly },
    rightEye: { x: rx, y: ry },
    leftBrow: { x: lx, y: ly - bh * 0.085 },
    rightBrow: { x: rx, y: ry - bh * 0.085 },
    noseRoot: { x: eyeMidX, y: eyeMidY },
    noseBridge: { x: eyeMidX, y: eyeMidY + (my - eyeMidY) * 0.35 },
    noseTip: { x: eyeMidX, y: eyeMidY + (my - eyeMidY) * 0.62 },
    leftNostril: { x: eyeMidX - eyeDist * 0.22, y: eyeMidY + (my - eyeMidY) * 0.65 },
    rightNostril: { x: eyeMidX + eyeDist * 0.22, y: eyeMidY + (my - eyeMidY) * 0.65 },
    mouthCenter: { x: mx, y: my },
    mouthLeft: { x: mx - eyeDist * 0.42, y: my },
    mouthRight: { x: mx + eyeDist * 0.42, y: my },
    upperLip: { x: mx, y: my - bh * 0.032 },
    lowerLip: { x: mx, y: my + bh * 0.042 },
    chin: { x: cx, y: by + bh * 0.94 },
    forehead: { x: cx, y: by + bh * 0.16 },
    hairline: { x: cx, y: by + bh * 0.04 },
    leftCheek: { x: bx + bw * 0.23, y: by + bh * 0.57 },
    rightCheek: { x: bx + bw * 0.77, y: by + bh * 0.57 },
    leftJaw: { x: bx + bw * 0.16, y: by + bh * 0.75 },
    rightJaw: { x: bx + bw * 0.84, y: by + bh * 0.75 },
    underEyeLeft: { x: lx, y: ly + bh * 0.075 },
    underEyeRight: { x: rx, y: ry + bh * 0.075 },
    smileLeft: { x: mx - eyeDist * 0.46, y: (eyeMidY + my) * 0.58 },
    smileRight: { x: mx + eyeDist * 0.46, y: (eyeMidY + my) * 0.58 },
  }
}

export function detectFacesInImageData(
  imgData: { data: Uint8ClampedArray; width: number; height: number },
  kw = imgData.width,
  kh = imgData.height,
  cacheKey?: string
): { faces: FaceLandmarks[]; skinMask: Float32Array; skinRatio: number } {
  const { mask: skinMask, skinRatio } = computeSkinMask(imgData.data, kw, kh)

  if (cacheKey && landmarkLruCache.has(cacheKey)) {
    const cached = landmarkLruCache.get(cacheKey)!
    landmarkLruCache.delete(cacheKey)
    landmarkLruCache.set(cacheKey, cached)
    return { faces: cached.faces, skinMask, skinRatio: cached.skinRatio }
  }

  const faces: FaceLandmarks[] = []

  if (skinRatio >= 0.015 && kw >= 24 && kh >= 24) {
    // Cluster skin pixels on a 24x24 grid
    const gw = 24
    const gh = 24
    const grid = new Float32Array(gw * gh)
    const cw = kw / gw
    const ch = kh / gh

    for (let gy = 0; gy < gh; gy++) {
      const y0 = Math.floor(gy * ch)
      const y1 = Math.min(kh, Math.floor((gy + 1) * ch))
      for (let gx = 0; gx < gw; gx++) {
        const x0 = Math.floor(gx * cw)
        const x1 = Math.min(kw, Math.floor((gx + 1) * cw))
        let sum = 0
        let cnt = 0
        for (let y = y0; y < y1; y++) {
          const row = y * kw
          for (let x = x0; x < x1; x++) {
            sum += skinMask[row + x]
            cnt++
          }
        }
        grid[gy * gw + gx] = cnt > 0 ? sum / cnt : 0
      }
    }

    const visited = new Uint8Array(gw * gh)
    const components: { minX: number; maxX: number; minY: number; maxY: number; mass: number }[] = []

    for (let sy = 0; sy < gh; sy++) {
      for (let sx = 0; sx < gw; sx++) {
        const idx = sy * gw + sx
        if (visited[idx] || grid[idx] < 0.22) continue
        const stack = [[sx, sy]]
        visited[idx] = 1
        let minX = sx
        let maxX = sx
        let minY = sy
        let maxY = sy
        let mass = 0

        while (stack.length > 0) {
          const [cx, cy] = stack.pop()!
          const w = grid[cy * gw + cx]
          mass += w
          if (cx < minX) minX = cx
          if (cx > maxX) maxX = cx
          if (cy < minY) minY = cy
          if (cy > maxY) maxY = cy

          const dirs = [
            [cx - 1, cy],
            [cx + 1, cy],
            [cx, cy - 1],
            [cx, cy + 1],
          ]
          for (const [nx, ny] of dirs) {
            if (nx < 0 || nx >= gw || ny < 0 || ny >= gh) continue
            const nIdx = ny * gw + nx
            if (!visited[nIdx] && grid[nIdx] >= 0.18) {
              visited[nIdx] = 1
              stack.push([nx, ny])
            }
          }
        }

        if (mass >= 1.2) {
          components.push({ minX, maxX, minY, maxY, mass })
        }
      }
    }

    components.sort((a, b) => b.mass - a.mass)
    const top = components.slice(0, 2).sort((a, b) => a.minX - b.minX)

    for (let i = 0; i < top.length; i++) {
      const c = top[i]
      const bx = c.minX * cw
      const by = c.minY * ch
      const rawW = Math.max(kw * 0.14, (c.maxX - c.minX + 1) * cw)
      // Cap face aspect ratio to realistic head proportions (avoid including entire torso in face box)
      const rawH = Math.min((c.maxY - c.minY + 1) * ch, rawW * 1.45)
      const bh = Math.max(kh * 0.18, rawH)
      faces.push(buildFaceFromBox(i + 1, bx, by, rawW, bh, clamp(c.mass / 16, 0.35, 0.98), imgData.data, kw, kh))
    }
  }

  // Fallback portrait anchor if no clear skin cluster found (e.g. stylized avatars / test cards)
  if (faces.length === 0) {
    const fw = kw * 0.38
    const fh = kh * 0.48
    faces.push(buildFaceFromBox(1, (kw - fw) * 0.5, kh * 0.16, fw, fh, 0.2))
  }

  if (cacheKey) {
    if (landmarkLruCache.size >= MAX_LANDMARK_CACHE) {
      const oldest = landmarkLruCache.keys().next().value
      if (oldest) landmarkLruCache.delete(oldest)
    }
    landmarkLruCache.set(cacheKey, { faces, skinRatio })
  }

  return { faces, skinMask, skinRatio }
}

export function getLandmarkCacheKey(
  clip: Pick<Clip, 'mediaId' | 'src'> & Partial<Pick<Clip, 'cropLeft' | 'cropRight' | 'cropTop' | 'cropBottom'>>,
  frameBucket: number,
  kw: number,
  kh: number
): string {
  const cL = Math.round(clip.cropLeft || 0)
  const cR = Math.round(clip.cropRight || 0)
  const cT = Math.round(clip.cropTop || 0)
  const cB = Math.round(clip.cropBottom || 0)
  const cropSig = cL || cR || cT || cB ? `::c${cL}_${cR}_${cT}_${cB}` : ''
  return `${getCanonicalMediaKey(clip)}::b${frameBucket}::${kw}x${kh}${cropSig}`
}

function resolveEffectiveMakeup(makeup: MakeupConfig): MakeupConfig {
  const look = MAKEUP_LOOK_PRESETS.find((l) => l.id === makeup.lookId)
  if (!look || makeup.lookId === 'none' || makeup.lookIntensity <= 0) {
    return makeup
  }
  const mul = makeup.lookIntensity / 100
  const mergeCat = <T extends { presetId: string; color?: string; intensity: number }>(
    user: T,
    preset?: Partial<T>
  ): T => {
    if (user.presetId !== 'none' && user.intensity > 0) return user
    if (!preset || !preset.presetId || preset.presetId === 'none') return user
    return {
      ...user,
      ...preset,
      intensity: Math.round((preset.intensity || 0) * mul),
    }
  }

  return {
    ...makeup,
    lipstick: mergeCat(makeup.lipstick, look.patch.lipstick),
    blush: mergeCat(makeup.blush, look.patch.blush),
    eyeshadow: mergeCat(makeup.eyeshadow, look.patch.eyeshadow),
    eyelashes: mergeCat(makeup.eyelashes, look.patch.eyelashes),
    eyeliner: mergeCat(makeup.eyeliner, look.patch.eyeliner),
    eyebrows: mergeCat(makeup.eyebrows, look.patch.eyebrows),
    contour: mergeCat(makeup.contour, look.patch.contour),
    highlight: mergeCat(makeup.highlight, look.patch.highlight),
    freckles: mergeCat(makeup.freckles, look.patch.freckles),
    pupils: mergeCat(makeup.pupils, look.patch.pupils),
  }
}

function selectTargetFaces(faces: FaceLandmarks[], target: Clip['retouchTarget']): FaceLandmarks[] {
  if (target === 'face1') return faces[0] ? [faces[0]] : []
  if (target === 'face2') return faces[1] ? [faces[1]] : []
  return faces
}

function buildSeparableBlur(data: Uint8ClampedArray, kw: number, kh: number, radius: number): Uint8ClampedArray {
  const len = kw * kh * 4
  const horiz = new Float32Array(len)
  const out = new Uint8ClampedArray(len)
  const r = Math.max(1, Math.min(6, Math.round(radius)))
  if (kw === 0 || kh === 0) return out

  // O(1) sliding window horizontal pass
  for (let y = 0; y < kh; y++) {
    const row = y * kw
    let sr = 0
    let sg = 0
    let sb = 0
    let cnt = 0
    const initHi = Math.min(kw - 1, r)
    for (let kx = 0; kx <= initHi; kx++) {
      const p = (row + kx) * 4
      sr += data[p]
      sg += data[p + 1]
      sb += data[p + 2]
      cnt++
    }
    for (let x = 0; x < kw; x++) {
      const p = (row + x) * 4
      horiz[p] = sr / cnt
      horiz[p + 1] = sg / cnt
      horiz[p + 2] = sb / cnt
      horiz[p + 3] = data[p + 3]

      const addX = x + r + 1
      if (addX < kw) {
        const ap = (row + addX) * 4
        sr += data[ap]
        sg += data[ap + 1]
        sb += data[ap + 2]
        cnt++
      }
      const remX = x - r
      if (remX >= 0) {
        const rp = (row + remX) * 4
        sr -= data[rp]
        sg -= data[rp + 1]
        sb -= data[rp + 2]
        cnt--
      }
    }
  }

  // O(1) sliding window vertical pass
  for (let x = 0; x < kw; x++) {
    let sr = 0
    let sg = 0
    let sb = 0
    let cnt = 0
    const initHi = Math.min(kh - 1, r)
    for (let ky = 0; ky <= initHi; ky++) {
      const p = (ky * kw + x) * 4
      sr += horiz[p]
      sg += horiz[p + 1]
      sb += horiz[p + 2]
      cnt++
    }
    for (let y = 0; y < kh; y++) {
      const p = (y * kw + x) * 4
      out[p] = clamp(Math.round(sr / cnt), 0, 255)
      out[p + 1] = clamp(Math.round(sg / cnt), 0, 255)
      out[p + 2] = clamp(Math.round(sb / cnt), 0, 255)
      out[p + 3] = data[p + 3]

      const addY = y + r + 1
      if (addY < kh) {
        const ap = (addY * kw + x) * 4
        sr += horiz[ap]
        sg += horiz[ap + 1]
        sb += horiz[ap + 2]
        cnt++
      }
      const remY = y - r
      if (remY >= 0) {
        const rp = (remY * kw + x) * 4
        sr -= horiz[rp]
        sg -= horiz[rp + 1]
        sb -= horiz[rp + 2]
        cnt--
      }
    }
  }

  return out
}

function blendSoftEllipse(
  data: Uint8ClampedArray,
  kw: number,
  kh: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: [number, number, number],
  alpha: number,
  mode: 'normal' | 'multiply' | 'screen' = 'normal',
  angleRad = 0
) {
  if (alpha <= 0.005 || rx <= 0.5 || ry <= 0.5) return
  const cos = Math.cos(angleRad)
  const sin = Math.sin(angleRad)
  const pad = Math.ceil(Math.max(rx, ry) * 1.4)
  const x0 = clamp(Math.floor(cx - pad), 0, kw - 1)
  const x1 = clamp(Math.ceil(cx + pad), 0, kw - 1)
  const y0 = clamp(Math.floor(cy - pad), 0, kh - 1)
  const y1 = clamp(Math.ceil(cy + pad), 0, kh - 1)
  const [cr, cg, cb] = color

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx
      const dy = y - cy
      const lx = dx * cos + dy * sin
      const ly = -dx * sin + dy * cos
      const d2 = (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry)
      if (d2 >= 1) continue
      const falloff = (1 - d2) * (1 - d2)
      const w = alpha * falloff
      const p = (y * kw + x) * 4
      if (data[p + 3] < 10) continue

      const r = data[p]
      const g = data[p + 1]
      const b = data[p + 2]

      if (mode === 'multiply') {
        const mr = (r * cr) / 255
        const mg = (g * cg) / 255
        const mb = (b * cb) / 255
        data[p] = clamp(Math.round(r + (mr - r) * w), 0, 255)
        data[p + 1] = clamp(Math.round(g + (mg - g) * w), 0, 255)
        data[p + 2] = clamp(Math.round(b + (mb - b) * w), 0, 255)
      } else if (mode === 'screen') {
        const sr = 255 - ((255 - r) * (255 - cr)) / 255
        const sg = 255 - ((255 - g) * (255 - cg)) / 255
        const sb = 255 - ((255 - b) * (255 - cb)) / 255
        data[p] = clamp(Math.round(r + (sr - r) * w), 0, 255)
        data[p + 1] = clamp(Math.round(g + (sg - g) * w), 0, 255)
        data[p + 2] = clamp(Math.round(b + (sb - b) * w), 0, 255)
      } else {
        data[p] = clamp(Math.round(r + (cr - r) * w), 0, 255)
        data[p + 1] = clamp(Math.round(g + (cg - g) * w), 0, 255)
        data[p + 2] = clamp(Math.round(b + (cb - b) * w), 0, 255)
      }
    }
  }
}

function drawSoftCurveStroke(
  data: Uint8ClampedArray,
  kw: number,
  kh: number,
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  thickness: number,
  color: [number, number, number],
  alpha: number
) {
  if (alpha <= 0.005) return
  const steps = 18
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const inv = 1 - t
    const x = inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x
    const y = inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y
    const taper = Math.sin(Math.PI * (0.1 + 0.8 * t))
    blendSoftEllipse(data, kw, kh, x, y, thickness * taper, thickness * 0.72 * taper, color, alpha * 0.45, 'normal')
  }
}

export function applyRetouchAndMakeupToImageData(
  imgData: { data: Uint8ClampedArray; width: number; height: number },
  kw: number,
  kh: number,
  clip: Clip,
  faces: FaceLandmarks[],
  skinMask: Float32Array,
  skinRatio: number
): void {
  const data = imgData.data
  const retouch = clip.retouch
  const body = clip.retouchBody
  const targetFaces = selectTargetFaces(faces, clip.retouchTarget)

  const needRetouch = hasActiveRetouchFace(clip) || (body?.smooth || 0) > 0 || (body?.brighten || 0) > 0
  if (needRetouch) {
    const autoBoost = (retouch?.auto || 0) / 100
    const effSmooth = clamp(Math.max(clip.beautySmooth || 0, retouch?.smooth || 0) + autoBoost * 42, 0, 100) / 100
    const effBrighten = clamp((retouch?.brighten || 0) + autoBoost * 28, 0, 100) / 100
    const effClear = clamp((retouch?.clear || 0) + autoBoost * 18, 0, 100) / 100
    const effWrinkles = (retouch?.wrinkles || 0) / 100
    const effDarkCircles = clamp((retouch?.darkCircles || 0) + autoBoost * 24, 0, 100) / 100
    const effSmileLines = clamp((retouch?.smileLines || 0) + autoBoost * 15, 0, 100) / 100
    const effWhiteTeeth = (retouch?.whiteTeeth || 0) / 100
    const effBrightenEyes = clamp((retouch?.brightenEyes || 0) + autoBoost * 22, 0, 100) / 100
    const bodySmooth = (body?.smooth || 0) / 100
    const bodyBrighten = (body?.brighten || 0) / 100

    const tonePreset = SKIN_TONE_PRESETS.find((s) => s.id === retouch?.skinToneId)
    const hasSkinTone = Boolean(tonePreset && tonePreset.id !== 'none' && (retouch?.skinToneIntensity || 0) > 0)
    const toneRgb = hasSkinTone ? hexToRgbTuple(tonePreset!.hex) : [0, 0, 0]
    const toneStrength = hasSkinTone ? (retouch.skinToneIntensity / 100) * 0.42 : 0
    const warmthShift = (retouch?.skinToneWarmth || 0) / 50 // -1..1

    const needsBlur = effSmooth > 0 || effClear > 0 || effWrinkles > 0 || effSmileLines > 0 || bodySmooth > 0
    const blurRadius = Math.max(2, Math.round(Math.min(kw, kh) * 0.012))
    const blurBuf = needsBlur ? buildSeparableBlur(data, kw, kh, blurRadius) : null
    const useSubjectFallback = skinRatio < 0.015

    // Pass 1: Skin smoothing, clear/blemish, skin brighten, skin tone
    for (let y = 0; y < kh; y++) {
      for (let x = 0; x < kw; x++) {
        const idx = y * kw + x
        const p = idx * 4
        if (data[p + 3] < 10) continue

        let maskW = skinMask[idx]
        if (useSubjectFallback) {
          const nx = (x - kw * 0.5) / (kw * 0.42)
          const ny = (y - kh * 0.45) / (kh * 0.42)
          maskW = clamp(1 - Math.hypot(nx, ny) * 0.65, 0.25, 0.9)
        }
        if (maskW <= 0.02) continue

        // Target face weighting when specific face1/face2 is chosen
        let inTargetFace = 0
        let inBodySkin = 0
        for (const f of targetFaces) {
          const dx = (x - f.center.x) / Math.max(1, f.box.w * 0.62)
          const dy = (y - f.center.y) / Math.max(1, f.box.h * 0.62)
          const dist = Math.hypot(dx, dy)
          if (dist < 1.25) {
            inTargetFace = Math.max(inTargetFace, clamp(1.25 - dist, 0, 1))
          }
          if (y > f.box.y + f.box.h * 0.85) {
            inBodySkin = 1
          }
        }
        if (clip.retouchTarget === 'all' && inTargetFace === 0) {
          inTargetFace = 0.55
        }
        if (inTargetFace === 0 && inBodySkin === 0) continue

        let r = data[p]
        let g = data[p + 1]
        let b = data[p + 2]

        // Edge-preserving surface smooth + blemish clear
        const smoothStrength = Math.max(effSmooth * inTargetFace, bodySmooth * inBodySkin)
        if (blurBuf && (smoothStrength > 0 || effClear > 0)) {
          const br = blurBuf[p]
          const bg = blurBuf[p + 1]
          const bb = blurBuf[p + 2]
          const diff = Math.abs(r - br) + Math.abs(g - bg) + Math.abs(b - bb)
          const edgeKeep = Math.exp(-(diff * diff) / 1600)

          if (smoothStrength > 0) {
            const blend = maskW * smoothStrength * 0.72 * edgeKeep
            r += (br - r) * blend
            g += (bg - g) * blend
            b += (bb - b) * blend
          }

          if (effClear > 0 && inTargetFace > 0.1) {
            const origLuma = 0.299 * r + 0.587 * g + 0.114 * b
            const blurLuma = 0.299 * br + 0.587 * bg + 0.114 * bb
            const redSpike = r - g - (br - bg)
            if (origLuma < blurLuma - 6 || redSpike > 7) {
              const spotBlend = maskW * inTargetFace * effClear * 0.82
              r += (br - r) * spotBlend
              g += (bg - g) * spotBlend
              b += (bb - b) * spotBlend
            }
          }
        }

        // Skin brighten + body brighten
        const brightAmt = Math.max(effBrighten * inTargetFace, bodyBrighten * inBodySkin)
        if (brightAmt > 0) {
          const lift = maskW * brightAmt * 32
          r = r + lift * (1 - r / 310)
          g = g + lift * (1 - g / 310)
          b = b + lift * 1.03 * (1 - b / 310)
        }

        // Skin tone swatch + warmth
        if ((toneStrength > 0 || Math.abs(warmthShift) > 0.01) && inTargetFace > 0) {
          const tw = maskW * inTargetFace * toneStrength
          if (tw > 0) {
            const curLuma = Math.max(1, 0.299 * r + 0.587 * g + 0.114 * b)
            const tgtLuma = Math.max(1, 0.299 * toneRgb[0] + 0.587 * toneRgb[1] + 0.114 * toneRgb[2])
            const lumaScale = clamp(curLuma / tgtLuma, 0.55, 1.45)
            const sr = toneRgb[0] * lumaScale * 0.35 + toneRgb[0] * 0.65
            const sg = toneRgb[1] * lumaScale * 0.35 + toneRgb[1] * 0.65
            const sb = toneRgb[2] * lumaScale * 0.35 + toneRgb[2] * 0.65
            r += (sr - r) * tw
            g += (sg - g) * tw
            b += (sb - b) * tw
          }
          if (Math.abs(warmthShift) > 0.01 && hasSkinTone) {
            const warmAmt = warmthShift * maskW * inTargetFace * 20
            r += warmAmt
            g += warmAmt * 0.25
            b -= warmAmt * 0.85
          }
        }

        data[p] = clamp(Math.round(r), 0, 255)
        data[p + 1] = clamp(Math.round(g), 0, 255)
        data[p + 2] = clamp(Math.round(b), 0, 255)
      }
    }

    // Pass 2: Local face zones (Dark circles, Smile lines, Wrinkles, White teeth, Brighten eyes)
    for (const f of targetFaces) {
      const bw = f.box.w
      const bh = f.box.h

      if (effDarkCircles > 0) {
        for (const pt of [f.underEyeLeft, f.underEyeRight]) {
          blendSoftEllipse(data, kw, kh, pt.x, pt.y, bw * 0.12, bh * 0.055, [238, 206, 186], effDarkCircles * 0.32, 'screen')
        }
      }

      if (effSmileLines > 0) {
        for (const pt of [f.smileLeft, f.smileRight]) {
          blendSoftEllipse(data, kw, kh, pt.x, pt.y, bw * 0.07, bh * 0.09, [240, 212, 194], effSmileLines * 0.26, 'screen')
        }
      }

      if (effWrinkles > 0 && blurBuf) {
        const fx0 = clamp(Math.floor(f.box.x + bw * 0.2), 0, kw - 1)
        const fx1 = clamp(Math.ceil(f.box.x + bw * 0.8), 0, kw - 1)
        const fy0 = clamp(Math.floor(f.box.y + bh * 0.08), 0, kh - 1)
        const fy1 = clamp(Math.ceil(f.box.y + bh * 0.28), 0, kh - 1)
        for (let y = fy0; y <= fy1; y++) {
          for (let x = fx0; x <= fx1; x++) {
            const idx = y * kw + x
            const w = skinMask[idx] * effWrinkles * 0.72
            if (w <= 0.02) continue
            const p = idx * 4
            data[p] = clamp(Math.round(data[p] + (blurBuf[p] - data[p]) * w), 0, 255)
            data[p + 1] = clamp(Math.round(data[p + 1] + (blurBuf[p + 1] - data[p + 1]) * w), 0, 255)
            data[p + 2] = clamp(Math.round(data[p + 2] + (blurBuf[p + 2] - data[p + 2]) * w), 0, 255)
          }
        }
      }

      if (effBrightenEyes > 0) {
        const rx = bw * 0.095
        const ry = bh * 0.055
        for (const eye of [f.leftEye, f.rightEye]) {
          const x0 = clamp(Math.floor(eye.x - rx), 0, kw - 1)
          const x1 = clamp(Math.ceil(eye.x + rx), 0, kw - 1)
          const y0 = clamp(Math.floor(eye.y - ry), 0, kh - 1)
          const y1 = clamp(Math.ceil(eye.y + ry), 0, kh - 1)
          for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
              const d = Math.hypot((x - eye.x) / rx, (y - eye.y) / ry)
              if (d >= 1) continue
              const p = (y * kw + x) * 4
              const luma = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
              const boost = (1 - d) * effBrightenEyes
              if (luma > 135) {
                const lift = boost * 30
                data[p] = clamp(Math.round(data[p] + lift), 0, 255)
                data[p + 1] = clamp(Math.round(data[p + 1] + lift), 0, 255)
                data[p + 2] = clamp(Math.round(data[p + 2] + lift * 1.05), 0, 255)
              } else {
                // Boost iris contrast & catchlight clarity
                const ctr = 1 + boost * 0.28
                data[p] = clamp(Math.round((data[p] - 90) * ctr + 90), 0, 255)
                data[p + 1] = clamp(Math.round((data[p + 1] - 90) * ctr + 90), 0, 255)
                data[p + 2] = clamp(Math.round((data[p + 2] - 90) * ctr + 90), 0, 255)
              }
            }
          }
        }
      }

      if (effWhiteTeeth > 0) {
        const mx0 = clamp(Math.floor(f.mouthLeft.x), 0, kw - 1)
        const mx1 = clamp(Math.ceil(f.mouthRight.x), 0, kw - 1)
        const my0 = clamp(Math.floor(f.mouthCenter.y - bh * 0.03), 0, kh - 1)
        const my1 = clamp(Math.ceil(f.mouthCenter.y + bh * 0.035), 0, kh - 1)
        for (let y = my0; y <= my1; y++) {
          for (let x = mx0; x <= mx1; x++) {
            const p = (y * kw + x) * 4
            const r = data[p]
            const g = data[p + 1]
            const b = data[p + 2]
            const luma = 0.299 * r + 0.587 * g + 0.114 * b
            const sat = Math.max(r, g, b) - Math.min(r, g, b)
            if (luma > 135 && sat < 55) {
              const w = effWhiteTeeth
              const target = clamp(Math.round(luma + w * 42), 0, 255)
              data[p] = clamp(Math.round(r + (target - r) * w * 0.65), 0, 255)
              data[p + 1] = clamp(Math.round(g + (target - g) * w * 0.68), 0, 255)
              data[p + 2] = clamp(Math.round(b + (target - b) * w * 0.78), 0, 255)
            }
          }
        }
      }
    }
  }

  // Pass 3: Makeup (all 11 categories)
  if (hasActiveMakeup(clip) && clip.makeup) {
    const mk = resolveEffectiveMakeup(clip.makeup)
    for (const f of targetFaces) {
      const bw = f.box.w
      const bh = f.box.h

      // 1. Contour (natural-contour / vline / nose-bridge / sculpt-pro)
      if (mk.contour.presetId !== 'none' && mk.contour.intensity > 0) {
        const preset = mk.contour.presetId
        const a = (mk.contour.intensity / 100) * (preset === 'sculpt-pro' ? 0.34 : 0.26)
        const cRgb = hexToRgbTuple(mk.contour.color || '#7a5442')
        if (preset !== 'nose-bridge') {
          const cheekMul = preset === 'vline' ? 1.15 : preset === 'natural-contour' ? 0.78 : 1.0
          blendSoftEllipse(data, kw, kh, f.leftCheek.x - bw * 0.04, f.leftCheek.y + bh * 0.06, bw * 0.08, bh * 0.16, cRgb, a * cheekMul, 'multiply', -0.45)
          blendSoftEllipse(data, kw, kh, f.rightCheek.x + bw * 0.04, f.rightCheek.y + bh * 0.06, bw * 0.08, bh * 0.16, cRgb, a * cheekMul, 'multiply', 0.45)
          blendSoftEllipse(data, kw, kh, f.leftJaw.x, f.leftJaw.y, bw * 0.08, bh * 0.12, cRgb, a * (preset === 'vline' ? 1.12 : 0.85), 'multiply', -0.5)
          blendSoftEllipse(data, kw, kh, f.rightJaw.x, f.rightJaw.y, bw * 0.08, bh * 0.12, cRgb, a * (preset === 'vline' ? 1.12 : 0.85), 'multiply', 0.5)
        }
        if (preset !== 'vline') {
          const noseMul = preset === 'nose-bridge' ? 1.25 : 0.75
          blendSoftEllipse(data, kw, kh, f.noseBridge.x - bw * 0.045, f.noseBridge.y, bw * 0.025, bh * 0.12, cRgb, a * noseMul, 'multiply')
          blendSoftEllipse(data, kw, kh, f.noseBridge.x + bw * 0.045, f.noseBridge.y, bw * 0.025, bh * 0.12, cRgb, a * noseMul, 'multiply')
        }
      }

      // 2. Highlight (nose bridge, cheekbones, forehead, chin)
      if (mk.highlight.presetId !== 'none' && mk.highlight.intensity > 0) {
        const a = (mk.highlight.intensity / 100) * 0.24
        const hRgb = hexToRgbTuple(mk.highlight.color || '#fff5e6')
        blendSoftEllipse(data, kw, kh, f.noseBridge.x, f.noseBridge.y, bw * 0.026, bh * 0.11, hRgb, a, 'screen')
        blendSoftEllipse(data, kw, kh, f.noseTip.x, f.noseTip.y, bw * 0.032, bh * 0.032, hRgb, a, 'screen')
        blendSoftEllipse(data, kw, kh, f.leftCheek.x, f.leftCheek.y - bh * 0.05, bw * 0.09, bh * 0.04, hRgb, a * 0.8, 'screen', -0.25)
        blendSoftEllipse(data, kw, kh, f.rightCheek.x, f.rightCheek.y - bh * 0.05, bw * 0.09, bh * 0.04, hRgb, a * 0.8, 'screen', 0.25)
        blendSoftEllipse(data, kw, kh, f.forehead.x, f.forehead.y, bw * 0.12, bh * 0.055, hRgb, a * 0.6, 'screen')
      }

      // 3. Blush (classic / sunkissed / lifted)
      if (mk.blush.presetId !== 'none' && mk.blush.intensity > 0) {
        const a = (mk.blush.intensity / 100) * 0.34
        const bRgb = hexToRgbTuple(mk.blush.color || '#ee7b82')
        if (mk.blush.style === 'sunkissed') {
          blendSoftEllipse(data, kw, kh, f.leftCheek.x + bw * 0.04, f.leftCheek.y - bh * 0.04, bw * 0.15, bh * 0.07, bRgb, a, 'normal')
          blendSoftEllipse(data, kw, kh, f.rightCheek.x - bw * 0.04, f.rightCheek.y - bh * 0.04, bw * 0.15, bh * 0.07, bRgb, a, 'normal')
          blendSoftEllipse(data, kw, kh, f.noseBridge.x, f.noseBridge.y + bh * 0.03, bw * 0.08, bh * 0.04, bRgb, a * 0.72, 'normal')
        } else if (mk.blush.style === 'lifted') {
          blendSoftEllipse(data, kw, kh, f.leftCheek.x - bw * 0.03, f.leftCheek.y - bh * 0.07, bw * 0.13, bh * 0.055, bRgb, a, 'normal', -0.42)
          blendSoftEllipse(data, kw, kh, f.rightCheek.x + bw * 0.03, f.rightCheek.y - bh * 0.07, bw * 0.13, bh * 0.055, bRgb, a, 'normal', 0.42)
        } else {
          blendSoftEllipse(data, kw, kh, f.leftCheek.x + bw * 0.02, f.leftCheek.y - bh * 0.03, bw * 0.12, bh * 0.075, bRgb, a, 'normal')
          blendSoftEllipse(data, kw, kh, f.rightCheek.x - bw * 0.02, f.rightCheek.y - bh * 0.03, bw * 0.12, bh * 0.075, bRgb, a, 'normal')
        }
      }

      // 4. Freckles (light / summer-sun / bold / fairy)
      if (mk.freckles.presetId !== 'none' && mk.freckles.intensity > 0) {
        const fPreset = mk.freckles.presetId
        const a = (mk.freckles.intensity / 100) * (fPreset === 'bold' ? 0.58 : fPreset === 'light' ? 0.3 : 0.45)
        const fRgb = hexToRgbTuple(
          mk.freckles.color || (fPreset === 'fairy' ? '#c88c5a' : '#8f593b')
        )
        const dotR = Math.max(1, bw * (fPreset === 'bold' ? 0.012 : 0.009))
        const baseOffsets = [
          [-0.24, -0.02], [-0.18, -0.05], [-0.14, 0.01], [-0.08, -0.03], [-0.03, -0.01],
          [0.03, -0.02], [0.09, -0.04], [0.15, 0.01], [0.21, -0.04], [0.26, -0.01],
          [-0.21, 0.03], [-0.11, 0.04], [0.0, 0.02], [0.12, 0.04], [0.22, 0.03],
        ]
        const offsets =
          fPreset === 'light'
            ? baseOffsets.filter((_, i) => i % 2 === 0)
            : fPreset === 'fairy'
              ? [...baseOffsets, [-0.27, -0.06], [0.27, -0.06], [-0.15, -0.07], [0.15, -0.07]]
              : baseOffsets
        for (const [ox, oy] of offsets) {
          blendSoftEllipse(data, kw, kh, f.center.x + ox * bw, f.noseTip.y + oy * bh, dotR, dotR, fRgb, a, 'multiply')
        }
      }

      // 5. Pupils / Eye Color Lens
      if (mk.pupils.presetId !== 'none' && mk.pupils.intensity > 0) {
        const a = (mk.pupils.intensity / 100) * 0.48
        const pRgb = hexToRgbTuple(mk.pupils.color || '#6b4c35')
        const irisR = Math.max(2, bw * 0.032)
        for (const eye of [f.leftEye, f.rightEye]) {
          const x0 = clamp(Math.floor(eye.x - irisR), 0, kw - 1)
          const x1 = clamp(Math.ceil(eye.x + irisR), 0, kw - 1)
          const y0 = clamp(Math.floor(eye.y - irisR), 0, kh - 1)
          const y1 = clamp(Math.ceil(eye.y + irisR), 0, kh - 1)
          for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
              const d = Math.hypot(x - eye.x, y - eye.y) / irisR
              // Keep central pupil black & outer sclera untouched
              if (d < 0.34 || d > 1) continue
              const ringW = Math.sin(Math.PI * ((d - 0.34) / 0.66)) * a
              const p = (y * kw + x) * 4
              data[p] = clamp(Math.round(data[p] + (pRgb[0] - data[p]) * ringW), 0, 255)
              data[p + 1] = clamp(Math.round(data[p + 1] + (pRgb[1] - data[p + 1]) * ringW), 0, 255)
              data[p + 2] = clamp(Math.round(data[p + 2] + (pRgb[2] - data[p + 2]) * ringW), 0, 255)
            }
          }
        }
      }

      // 6. Eyeshadow
      if (mk.eyeshadow.presetId !== 'none' && mk.eyeshadow.intensity > 0) {
        const a = (mk.eyeshadow.intensity / 100) * 0.42
        const sRgb = hexToRgbTuple(mk.eyeshadow.color || '#8f5f4f')
        blendSoftEllipse(data, kw, kh, f.leftEye.x, f.leftEye.y - bh * 0.032, bw * 0.1, bh * 0.042, sRgb, a, 'multiply')
        blendSoftEllipse(data, kw, kh, f.rightEye.x, f.rightEye.y - bh * 0.032, bw * 0.1, bh * 0.042, sRgb, a, 'multiply')
      }

      // 7. Eyeliner (natural-line / cat-eye / elongated / sharp-wing / soft-brown)
      if (mk.eyeliner.presetId !== 'none' && mk.eyeliner.intensity > 0) {
        const elPreset = mk.eyeliner.presetId
        const a = (mk.eyeliner.intensity / 100) * (elPreset === 'soft-brown' ? 0.56 : 0.72)
        const elRgb = hexToRgbTuple(mk.eyeliner.color || '#1c181a')
        const ew = bw * 0.095
        const wingOut = elPreset === 'sharp-wing' ? 1.48 : elPreset === 'cat-eye' ? 1.35 : elPreset === 'elongated' ? 1.42 : 1.05
        const wingLift = elPreset === 'sharp-wing' ? 0.042 : elPreset === 'cat-eye' ? 0.032 : elPreset === 'elongated' ? 0.012 : 0.015
        const thick = Math.max(1.2, bw * (elPreset === 'sharp-wing' || elPreset === 'cat-eye' ? 0.015 : 0.011))
        drawSoftCurveStroke(
          data, kw, kh,
          { x: f.leftEye.x + ew * 0.85, y: f.leftEye.y },
          { x: f.leftEye.x, y: f.leftEye.y - bh * 0.035 },
          { x: f.leftEye.x - ew * wingOut, y: f.leftEye.y - bh * wingLift },
          thick, elRgb, a
        )
        drawSoftCurveStroke(
          data, kw, kh,
          { x: f.rightEye.x - ew * 0.85, y: f.rightEye.y },
          { x: f.rightEye.x, y: f.rightEye.y - bh * 0.035 },
          { x: f.rightEye.x + ew * wingOut, y: f.rightEye.y - bh * wingLift },
          thick, elRgb, a
        )
      }

      // 8. Eyelashes (natural-curl / lifted-curl / thick-glam / doll-lash / long-tail)
      if (mk.eyelashes.presetId !== 'none' && mk.eyelashes.intensity > 0) {
        const lashPreset = mk.eyelashes.presetId
        const a = (mk.eyelashes.intensity / 100) * (lashPreset === 'thick-glam' ? 0.82 : 0.65)
        const lashRgb: [number, number, number] = [22, 18, 20]
        const ew = bw * 0.085
        const countHalf = lashPreset === 'thick-glam' || lashPreset === 'doll-lash' ? 3 : 2
        const lashThick = Math.max(1, bw * (lashPreset === 'thick-glam' ? 0.0095 : 0.007))
        for (const [eye, dir] of [[f.leftEye, -1], [f.rightEye, 1]] as const) {
          for (let k = -countHalf; k <= countHalf; k++) {
            const bx = eye.x + k * ew * (0.72 / countHalf)
            const by = eye.y - bh * 0.025
            const isOuter = k * dir > 0
            const lenMul =
              lashPreset === 'doll-lash' && Math.abs(k) <= 1
                ? 1.35
                : lashPreset === 'long-tail' && isOuter
                  ? 1.45
                  : lashPreset === 'lifted-curl'
                    ? 1.2
                    : 1.0
            drawSoftCurveStroke(
              data, kw, kh,
              { x: bx, y: by },
              { x: bx + dir * bw * 0.012 * lenMul, y: by - bh * 0.025 * lenMul },
              { x: bx + dir * bw * 0.024 * lenMul, y: by - bh * 0.042 * lenMul },
              lashThick, lashRgb, a
            )
          }
        }
      }

      // 9. Eyebrows (natural-brow / korean-straight / soft-arch / sharp-brow / ash-brown)
      if (mk.eyebrows.presetId !== 'none' && mk.eyebrows.intensity > 0) {
        const ebPreset = mk.eyebrows.presetId
        const a = (mk.eyebrows.intensity / 100) * (ebPreset === 'sharp-brow' ? 0.68 : 0.56)
        const ebRgb = hexToRgbTuple(mk.eyebrows.color || '#46352d')
        const browHalf = bw * 0.12
        const archLift = ebPreset === 'korean-straight' ? 0.004 : ebPreset === 'sharp-brow' ? 0.028 : ebPreset === 'soft-arch' ? 0.022 : 0.016
        const tailDrop = ebPreset === 'korean-straight' ? 0.004 : 0.016
        const thick = Math.max(1.4, bw * (ebPreset === 'sharp-brow' ? 0.015 : 0.018))
        drawSoftCurveStroke(
          data, kw, kh,
          { x: f.leftBrow.x + browHalf * 0.85, y: f.leftBrow.y + bh * 0.008 },
          { x: f.leftBrow.x - browHalf * 0.1, y: f.leftBrow.y - bh * archLift },
          { x: f.leftBrow.x - browHalf, y: f.leftBrow.y + bh * tailDrop },
          thick, ebRgb, a
        )
        drawSoftCurveStroke(
          data, kw, kh,
          { x: f.rightBrow.x - browHalf * 0.85, y: f.rightBrow.y + bh * 0.008 },
          { x: f.rightBrow.x + browHalf * 0.1, y: f.rightBrow.y - bh * archLift },
          { x: f.rightBrow.x + browHalf, y: f.rightBrow.y + bh * tailDrop },
          thick, ebRgb, a
        )
      }

      // 10. Lipstick (matte / velvet / gloss)
      if (mk.lipstick.presetId !== 'none' && mk.lipstick.intensity > 0) {
        const a = (mk.lipstick.intensity / 100) * (mk.lipstick.finish === 'matte' ? 0.62 : mk.lipstick.finish === 'gloss' ? 0.48 : 0.54)
        const lipRgb = hexToRgbTuple(mk.lipstick.color || '#c84b59')
        const rx = Math.max(6, (f.mouthRight.x - f.mouthLeft.x) * 0.55)
        const ry = Math.max(4, bh * 0.056)
        const x0 = clamp(Math.floor(f.mouthCenter.x - rx), 0, kw - 1)
        const x1 = clamp(Math.ceil(f.mouthCenter.x + rx), 0, kw - 1)
        const y0 = clamp(Math.floor(f.mouthCenter.y - ry), 0, kh - 1)
        const y1 = clamp(Math.ceil(f.mouthCenter.y + ry), 0, kh - 1)

        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const nx = (x - f.mouthCenter.x) / rx
            const ny = (y - f.mouthCenter.y) / ry
            // Cupid's bow upper curve + rounded lower curve
            const upperEnv = Math.abs(nx) < 0.5 ? 0.82 + 0.14 * Math.cos(nx * Math.PI * 2) : 0.85
            const d2 = nx * nx + (ny < 0 ? (ny / upperEnv) * (ny / upperEnv) : ny * ny)
            if (d2 >= 1) continue

            const p = (y * kw + x) * 4
            if (data[p + 3] < 10) continue
            const luma = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
            // Avoid painting over white teeth inside open mouth
            if (Math.abs(ny) < 0.28 && Math.abs(nx) < 0.6 && luma > 165) continue

            const feather = clamp(1 - d2, 0, 1)
            const w = a * Math.pow(feather, mk.lipstick.finish === 'matte' ? 0.55 : 0.75)
            const shadeFactor = clamp(luma / 145, 0.55, 1.3)
            const tr = lipRgb[0] * shadeFactor
            const tg = lipRgb[1] * shadeFactor
            const tb = lipRgb[2] * shadeFactor

            data[p] = clamp(Math.round(data[p] + (tr - data[p]) * w), 0, 255)
            data[p + 1] = clamp(Math.round(data[p + 1] + (tg - data[p + 1]) * w), 0, 255)
            data[p + 2] = clamp(Math.round(data[p + 2] + (tb - data[p + 2]) * w), 0, 255)

            // Specular highlight for gloss / velvet on lower lip center
            if (mk.lipstick.finish !== 'matte' && ny > 0.22 && ny < 0.65 && Math.abs(nx) < 0.5) {
              const shine = (mk.lipstick.finish === 'gloss' ? 42 : 16) * (1 - Math.abs(nx) / 0.5) * (mk.lipstick.intensity / 100)
              data[p] = clamp(Math.round(data[p] + shine), 0, 255)
              data[p + 1] = clamp(Math.round(data[p + 1] + shine), 0, 255)
              data[p + 2] = clamp(Math.round(data[p + 2] + shine), 0, 255)
            }
          }
        }
      }
    }
  }
}

function addRadialScaleWarp(
  gx: number,
  gy: number,
  cx: number,
  cy: number,
  radius: number,
  strength: number
): [number, number] {
  if (Math.abs(strength) < 1e-4 || radius <= 1) return [0, 0]
  const dx = gx - cx
  const dy = gy - cy
  const dist2 = dx * dx + dy * dy
  const r2 = radius * radius
  if (dist2 >= r2) return [0, 0]
  const falloff = (1 - dist2 / r2)
  const w = falloff * falloff * strength
  // Inverse mapping: negative w pulls source closer (magnifying), positive pushes outward (shrinking)
  return [-dx * w, -dy * w]
}

function addDirectionalPinch(
  gx: number,
  gy: number,
  ax: number,
  ay: number,
  radiusX: number,
  radiusY: number,
  dirX: number,
  dirY: number
): [number, number] {
  if ((Math.abs(dirX) < 1e-4 && Math.abs(dirY) < 1e-4) || radiusX <= 1 || radiusY <= 1) return [0, 0]
  const nx = (gx - ax) / radiusX
  const ny = (gy - ay) / radiusY
  const d2 = nx * nx + ny * ny
  if (d2 >= 1) return [0, 0]
  const f = (1 - d2) * (1 - d2)
  // Inverse mapping: subtract desired forward displacement
  return [-dirX * f, -dirY * f]
}

function computeGridDisplacementAt(
  gx: number,
  gy: number,
  kw: number,
  kh: number,
  faces: FaceLandmarks[],
  reshape: ReshapeConfig | undefined,
  body: RetouchBodyConfig | undefined
): [number, number] {
  let ux = 0
  let uy = 0

  if (reshape) {
    for (const f of faces) {
      const bw = f.box.w
      const bh = f.box.h

      // 1. Face Slim & Jaw & Cheekbones (horizontal pull on cheeks/jaw)
      if (reshape.faceSlim !== 0) {
        const amt = (reshape.faceSlim / 50) * bw * 0.08
        const [lx, ly] = addDirectionalPinch(gx, gy, f.leftCheek.x, f.leftCheek.y + bh * 0.08, bw * 0.25, bh * 0.28, amt, 0)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.rightCheek.x, f.rightCheek.y + bh * 0.08, bw * 0.25, bh * 0.28, -amt, 0)
        ux += lx + rx
        uy += ly + ry
      }
      if (reshape.faceJaw !== 0) {
        const amt = (reshape.faceJaw / 100) * bw * 0.08
        const [lx, ly] = addDirectionalPinch(gx, gy, f.leftJaw.x, f.leftJaw.y, bw * 0.22, bh * 0.2, amt, -amt * 0.25)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.rightJaw.x, f.rightJaw.y, bw * 0.22, bh * 0.2, -amt, -amt * 0.25)
        ux += lx + rx
        uy += ly + ry
      }
      if (reshape.faceCheekbones !== 0) {
        const amt = (reshape.faceCheekbones / 100) * bw * 0.065
        const [lx, ly] = addDirectionalPinch(gx, gy, f.leftCheek.x - bw * 0.03, f.leftCheek.y - bh * 0.06, bw * 0.18, bh * 0.16, amt, 0)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.rightCheek.x + bw * 0.03, f.rightCheek.y - bh * 0.06, bw * 0.18, bh * 0.16, -amt, 0)
        ux += lx + rx
        uy += ly + ry
      }
      if (reshape.faceChinLength !== 0) {
        const amt = (reshape.faceChinLength / 50) * bh * 0.065
        const [dx, dy] = addDirectionalPinch(gx, gy, f.chin.x, f.chin.y, bw * 0.26, bh * 0.18, 0, amt)
        ux += dx
        uy += dy
      }
      if (reshape.faceShorten !== 0) {
        const amt = (reshape.faceShorten / 100) * bh * 0.065
        const [dx, dy] = addDirectionalPinch(gx, gy, f.chin.x, f.chin.y - bh * 0.06, bw * 0.36, bh * 0.26, 0, -amt)
        ux += dx
        uy += dy
      }
      if (reshape.faceLower !== 0) {
        const amt = (reshape.faceLower / 50) * 0.12
        const [dx, dy] = addRadialScaleWarp(gx, gy, f.mouthCenter.x, f.mouthCenter.y + bh * 0.08, bw * 0.42, amt)
        ux += dx
        uy += dy
      }
      if (reshape.faceMiddle !== 0) {
        const amt = (reshape.faceMiddle / 50) * bh * 0.045
        const [dx, dy] = addDirectionalPinch(gx, gy, f.noseBridge.x, f.noseBridge.y, bw * 0.42, bh * 0.22, 0, amt)
        ux += dx
        uy += dy
      }
      if (reshape.faceUpper !== 0) {
        const amt = (reshape.faceUpper / 50) * bh * 0.055
        const [dx, dy] = addDirectionalPinch(gx, gy, f.forehead.x, f.forehead.y, bw * 0.42, bh * 0.2, 0, -amt)
        ux += dx
        uy += dy
      }
      if (reshape.faceHairline !== 0) {
        const amt = (reshape.faceHairline / 50) * bh * 0.06
        const [dx, dy] = addDirectionalPinch(gx, gy, f.hairline.x, f.hairline.y, bw * 0.45, bh * 0.16, 0, amt)
        ux += dx
        uy += dy
      }

      // 2. Eyes (4)
      if (reshape.eyeSize !== 0) {
        const s = (reshape.eyeSize / 100) * 0.32
        const [lx, ly] = addRadialScaleWarp(gx, gy, f.leftEye.x, f.leftEye.y, bw * 0.16, s)
        const [rx, ry] = addRadialScaleWarp(gx, gy, f.rightEye.x, f.rightEye.y, bw * 0.16, s)
        ux += lx + rx
        uy += ly + ry
      }
      if (reshape.eyeDistance !== 0) {
        const amt = (reshape.eyeDistance / 50) * bw * 0.045
        const [lx, ly] = addDirectionalPinch(gx, gy, f.leftEye.x, f.leftEye.y, bw * 0.16, bh * 0.12, -amt, 0)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.rightEye.x, f.rightEye.y, bw * 0.16, bh * 0.12, amt, 0)
        ux += lx + rx
        uy += ly + ry
      }
      if (reshape.eyeInner !== 0) {
        const amt = (reshape.eyeInner / 100) * bw * 0.038
        const [lx, ly] = addDirectionalPinch(gx, gy, f.leftEye.x + bw * 0.07, f.leftEye.y, bw * 0.1, bh * 0.08, amt, 0)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.rightEye.x - bw * 0.07, f.rightEye.y, bw * 0.1, bh * 0.08, -amt, 0)
        ux += lx + rx
        uy += ly + ry
      }
      if (reshape.eyePosition !== 0) {
        const amt = (reshape.eyePosition / 50) * bh * 0.04
        const [lx, ly] = addDirectionalPinch(gx, gy, f.leftEye.x, f.leftEye.y, bw * 0.16, bh * 0.12, 0, -amt)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.rightEye.x, f.rightEye.y, bw * 0.16, bh * 0.12, 0, -amt)
        ux += lx + rx
        uy += ly + ry
      }

      // 3. Nose (5)
      if (reshape.noseWidth !== 0) {
        const amt = (reshape.noseWidth / 100) * bw * 0.05
        const [lx, ly] = addDirectionalPinch(gx, gy, f.leftNostril.x, f.leftNostril.y, bw * 0.1, bh * 0.1, amt, 0)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.rightNostril.x, f.rightNostril.y, bw * 0.1, bh * 0.1, -amt, 0)
        ux += lx + rx
        uy += ly + ry
      }
      if (reshape.noseBridge !== 0) {
        const amt = (reshape.noseBridge / 50) * bw * 0.035
        const [lx, ly] = addDirectionalPinch(gx, gy, f.noseBridge.x - bw * 0.05, f.noseBridge.y, bw * 0.09, bh * 0.14, amt, 0)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.noseBridge.x + bw * 0.05, f.noseBridge.y, bw * 0.09, bh * 0.14, -amt, 0)
        ux += lx + rx
        uy += ly + ry
      }
      if (reshape.noseHeight !== 0) {
        const amt = (reshape.noseHeight / 50) * bh * 0.045
        const [dx, dy] = addDirectionalPinch(gx, gy, f.noseTip.x, f.noseTip.y, bw * 0.14, bh * 0.14, 0, -amt)
        ux += dx
        uy += dy
      }
      if (reshape.noseRoot !== 0) {
        const amt = (reshape.noseRoot / 50) * 0.15
        const [dx, dy] = addRadialScaleWarp(gx, gy, f.noseRoot.x, f.noseRoot.y, bw * 0.11, -amt)
        ux += dx
        uy += dy
      }
      if (reshape.noseSize !== 0) {
        const amt = (reshape.noseSize / 50) * 0.22
        const [dx, dy] = addRadialScaleWarp(gx, gy, f.noseTip.x, f.noseTip.y, bw * 0.16, amt)
        ux += dx
        uy += dy
      }

      // 4. Mouth (3)
      if (reshape.mouthSize !== 0) {
        const amt = (reshape.mouthSize / 50) * 0.22
        const [dx, dy] = addRadialScaleWarp(gx, gy, f.mouthCenter.x, f.mouthCenter.y, bw * 0.2, amt)
        ux += dx
        uy += dy
      }
      if (reshape.mouthPosition !== 0) {
        const amt = (reshape.mouthPosition / 50) * bh * 0.04
        const [dx, dy] = addDirectionalPinch(gx, gy, f.mouthCenter.x, f.mouthCenter.y, bw * 0.22, bh * 0.12, 0, -amt)
        ux += dx
        uy += dy
      }
      if (reshape.mouthSmile !== 0) {
        const amt = (reshape.mouthSmile / 50) * bh * 0.04
        const [lx, ly] = addDirectionalPinch(gx, gy, f.mouthLeft.x, f.mouthLeft.y, bw * 0.1, bh * 0.08, -amt * 0.35, -amt)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.mouthRight.x, f.mouthRight.y, bw * 0.1, bh * 0.08, amt * 0.35, -amt)
        ux += lx + rx
        uy += ly + ry
      }

      // 5. Eyebrows (4)
      if (reshape.browDistance !== 0) {
        const amt = (reshape.browDistance / 50) * bw * 0.04
        const [lx, ly] = addDirectionalPinch(gx, gy, f.leftBrow.x, f.leftBrow.y, bw * 0.15, bh * 0.09, -amt, 0)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.rightBrow.x, f.rightBrow.y, bw * 0.15, bh * 0.09, amt, 0)
        ux += lx + rx
        uy += ly + ry
      }
      if (reshape.browPosition !== 0) {
        const amt = (reshape.browPosition / 50) * bh * 0.038
        const [lx, ly] = addDirectionalPinch(gx, gy, f.leftBrow.x, f.leftBrow.y, bw * 0.16, bh * 0.09, 0, -amt)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.rightBrow.x, f.rightBrow.y, bw * 0.16, bh * 0.09, 0, -amt)
        ux += lx + rx
        uy += ly + ry
      }
      if (reshape.browShape !== 0) {
        const amt = (reshape.browShape / 50) * bh * 0.035
        const [lx, ly] = addDirectionalPinch(gx, gy, f.leftBrow.x - bw * 0.04, f.leftBrow.y, bw * 0.1, bh * 0.08, 0, -amt)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.rightBrow.x + bw * 0.04, f.rightBrow.y, bw * 0.1, bh * 0.08, 0, -amt)
        ux += lx + rx
        uy += ly + ry
      }
      if (reshape.browTilt !== 0) {
        const amt = (reshape.browTilt / 50) * bh * 0.035
        const [lx, ly] = addDirectionalPinch(gx, gy, f.leftBrow.x - bw * 0.1, f.leftBrow.y, bw * 0.1, bh * 0.08, 0, -amt)
        const [rx, ry] = addDirectionalPinch(gx, gy, f.rightBrow.x + bw * 0.1, f.rightBrow.y, bw * 0.1, bh * 0.08, 0, -amt)
        ux += lx + rx
        uy += ly + ry
      }
    }
  }

  // Body 12 sliders (10 warp sliders + 2 skin sliders handled above)
  if (body) {
    const primary = faces[0]
    const cx = primary ? primary.center.x : kw * 0.5
    const headY = primary ? primary.center.y : kh * 0.22
    const faceW = primary ? primary.box.w : kw * 0.22
    const faceH = primary ? primary.box.h : kh * 0.22
    const neckY = primary ? primary.chin.y + faceH * 0.22 : kh * 0.36
    const shoulderY = neckY + faceH * 0.35
    const chestY = shoulderY + kh * 0.09
    const waistY = clamp(chestY + kh * 0.14, kh * 0.42, kh * 0.72)
    const hipY = clamp(waistY + kh * 0.12, kh * 0.52, kh * 0.84)

    if (body.overall !== 0) {
      const s = (body.overall / 100) * 0.06
      // Slim horizontally and slightly lengthen vertically
      const dxC = (gx - cx) / Math.max(1, kw * 0.5)
      const dyC = (gy - kh * 0.5) / Math.max(1, kh * 0.5)
      const env = Math.max(0, 1 - dxC * dxC * 0.45)
      ux += -dxC * kw * s * 0.65 * env
      uy += dyC * kh * s * 0.45 * env
    }
    if (body.head !== 0) {
      const s = -(body.head / 100) * 0.18
      const [dx, dy] = addRadialScaleWarp(gx, gy, cx, headY, Math.max(faceW, faceH) * 0.75, s)
      ux += dx
      uy += dy
    }
    if (body.neck !== 0) {
      const amt = (body.neck / 100) * faceW * 0.12
      const [lx, ly] = addDirectionalPinch(gx, gy, cx - faceW * 0.24, neckY, faceW * 0.24, faceH * 0.32, amt, 0)
      const [rx, ry] = addDirectionalPinch(gx, gy, cx + faceW * 0.24, neckY, faceW * 0.24, faceH * 0.32, -amt, 0)
      ux += lx + rx
      uy += ly + ry
    }
    if (body.shoulders !== 0) {
      const amt = (body.shoulders / 50) * kw * 0.045
      const [lx, ly] = addDirectionalPinch(gx, gy, cx - kw * 0.2, shoulderY, kw * 0.14, kh * 0.1, -amt, 0)
      const [rx, ry] = addDirectionalPinch(gx, gy, cx + kw * 0.2, shoulderY, kw * 0.14, kh * 0.1, amt, 0)
      ux += lx + rx
      uy += ly + ry
    }
    if (body.arms !== 0) {
      const amt = (body.arms / 100) * kw * 0.04
      const [lx, ly] = addDirectionalPinch(gx, gy, cx - kw * 0.24, chestY + kh * 0.05, kw * 0.12, kh * 0.18, amt, 0)
      const [rx, ry] = addDirectionalPinch(gx, gy, cx + kw * 0.24, chestY + kh * 0.05, kw * 0.12, kh * 0.18, -amt, 0)
      ux += lx + rx
      uy += ly + ry
    }
    if (body.torso !== 0) {
      const amt = (body.torso / 100) * kh * 0.045
      const [dx, dy] = addDirectionalPinch(gx, gy, cx, waistY, kw * 0.26, kh * 0.18, 0, amt)
      ux += dx
      uy += dy
    }
    if (body.waist !== 0) {
      const amt = (body.waist / 100) * kw * 0.06
      const [lx, ly] = addDirectionalPinch(gx, gy, cx - kw * 0.13, waistY, kw * 0.14, kh * 0.13, amt, 0)
      const [rx, ry] = addDirectionalPinch(gx, gy, cx + kw * 0.13, waistY, kw * 0.14, kh * 0.13, -amt, 0)
      ux += lx + rx
      uy += ly + ry
    }
    if (body.chest !== 0) {
      const s = (body.chest / 50) * 0.18
      const [lx, ly] = addRadialScaleWarp(gx, gy, cx - kw * 0.08, chestY, kw * 0.14, s)
      const [rx, ry] = addRadialScaleWarp(gx, gy, cx + kw * 0.08, chestY, kw * 0.14, s)
      ux += lx + rx
      uy += ly + ry
    }
    if (body.hips !== 0) {
      const amt = (body.hips / 50) * kw * 0.048
      const [lx, ly] = addDirectionalPinch(gx, gy, cx - kw * 0.16, hipY, kw * 0.14, kh * 0.14, -amt, 0)
      const [rx, ry] = addDirectionalPinch(gx, gy, cx + kw * 0.16, hipY, kw * 0.14, kh * 0.14, amt, 0)
      ux += lx + rx
      uy += ly + ry
    }
    if (body.legs !== 0) {
      const amt = (body.legs / 100) * kh * 0.075
      if (gy > hipY) {
        const legT = clamp((gy - hipY) / Math.max(1, kh - hipY), 0, 1)
        const lat = Math.max(0, 1 - Math.abs(gx - cx) / Math.max(1, kw * 0.45))
        uy += -Math.sin(legT * Math.PI) * amt * lat
      }
    }
  }

  return [ux, uy]
}

export function applyReshapeAndBodyWarpToImageData(
  imgData: { data: Uint8ClampedArray; width: number; height: number },
  kw: number,
  kh: number,
  clip: Clip,
  faces: FaceLandmarks[]
): void {
  const needReshape = hasActiveReshape(clip)
  const needBodyWarp = hasActiveBody(clip) && Object.entries(clip.retouchBody || {}).some(([k, v]) => k !== 'smooth' && k !== 'brighten' && v !== 0)
  if (!needReshape && !needBodyWarp) return

  const targetFaces = needReshape ? selectTargetFaces(faces, clip.retouchTarget) : faces
  const gridCols = 28
  const gridRows = 28
  const gw = gridCols + 1
  const gh = gridRows + 1
  const dispX = new Float32Array(gw * gh)
  const dispY = new Float32Array(gw * gh)

  for (let r = 0; r < gh; r++) {
    const gy = (r / gridRows) * (kh - 1)
    for (let c = 0; c < gw; c++) {
      const gx = (c / gridCols) * (kw - 1)
      const [ux, uy] = computeGridDisplacementAt(
        gx,
        gy,
        kw,
        kh,
        targetFaces,
        needReshape ? clip.reshape : undefined,
        needBodyWarp ? clip.retouchBody : undefined
      )
      dispX[r * gw + c] = ux
      dispY[r * gw + c] = uy
    }
  }

  const src = new Uint8ClampedArray(imgData.data)
  const dst = imgData.data
  const invCellW = gridCols / Math.max(1, kw - 1)
  const invCellH = gridRows / Math.max(1, kh - 1)

  for (let y = 0; y < kh; y++) {
    const gyf = y * invCellH
    const r0 = Math.min(gridRows - 1, Math.floor(gyf))
    const ty = gyf - r0
    const rowOff0 = r0 * gw
    const rowOff1 = (r0 + 1) * gw

    for (let x = 0; x < kw; x++) {
      const gxf = x * invCellW
      const c0 = Math.min(gridCols - 1, Math.floor(gxf))
      const tx = gxf - c0

      const i00 = rowOff0 + c0
      const i10 = i00 + 1
      const i01 = rowOff1 + c0
      const i11 = i01 + 1

      const w00 = (1 - tx) * (1 - ty)
      const w10 = tx * (1 - ty)
      const w01 = (1 - tx) * ty
      const w11 = tx * ty

      const ux = dispX[i00] * w00 + dispX[i10] * w10 + dispX[i01] * w01 + dispX[i11] * w11
      const uy = dispY[i00] * w00 + dispY[i10] * w10 + dispY[i01] * w01 + dispY[i11] * w11

      const sx = clamp(x + ux, 0, kw - 1.001)
      const sy = clamp(y + uy, 0, kh - 1.001)
      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const fx = sx - x0
      const fy = sy - y0

      const p00 = (y0 * kw + x0) * 4
      const p10 = p00 + 4
      const p01 = p00 + kw * 4
      const p11 = p01 + 4

      const bw00 = (1 - fx) * (1 - fy)
      const bw10 = fx * (1 - fy)
      const bw01 = (1 - fx) * fy
      const bw11 = fx * fy

      const dp = (y * kw + x) * 4
      dst[dp] = Math.round(src[p00] * bw00 + src[p10] * bw10 + src[p01] * bw01 + src[p11] * bw11)
      dst[dp + 1] = Math.round(src[p00 + 1] * bw00 + src[p10 + 1] * bw10 + src[p01 + 1] * bw01 + src[p11 + 1] * bw11)
      dst[dp + 2] = Math.round(src[p00 + 2] * bw00 + src[p10 + 2] * bw10 + src[p01 + 2] * bw01 + src[p11 + 2] * bw11)
      dst[dp + 3] = Math.round(src[p00 + 3] * bw00 + src[p10 + 3] * bw10 + src[p01 + 3] * bw01 + src[p11 + 3] * bw11)
    }
  }
}

export function applyEyeContactAndExpression(
  imgData: { data: Uint8ClampedArray; width: number; height: number },
  kw: number,
  kh: number,
  clip: Clip,
  faces: FaceLandmarks[],
  timeSec = 0
): void {
  const data = imgData.data
  const eyeOn = Boolean(clip.eyeContact?.enabled && (clip.eyeContact.intensity ?? 0) > 0)
  const expr = clip.expression
  const exprOn = Boolean(expr && expr.preset !== 'none' && (expr.intensity ?? 0) > 0)
  const lipOn = Boolean(clip.lipSync?.enabled && (clip.lipSync.intensity ?? 0) > 0)
  if (!eyeOn && !exprOn && !lipOn) return

  const targetFaces = selectTargetFaces(faces, clip.retouchTarget)

  for (const face of targetFaces) {
    // 1. Eye contact: sharpen & recenter iris contrast cleanly inside sclera bounds
    if (eyeOn) {
      const k = clamp((clip.eyeContact!.intensity || 0) / 100, 0, 1) * 0.45
      const rEye = Math.max(3, face.box.w * 0.055)
      for (const eye of [face.leftEye, face.rightEye]) {
        const y0 = Math.max(0, Math.floor(eye.y - rEye))
        const y1 = Math.min(kh - 1, Math.ceil(eye.y + rEye))
        const x0 = Math.max(0, Math.floor(eye.x - rEye * 1.4))
        const x1 = Math.min(kw - 1, Math.ceil(eye.x + rEye * 1.4))
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const dx = (x - eye.x) / (rEye * 0.65)
            const dy = (y - eye.y) / (rEye * 0.65)
            const d2 = dx * dx + dy * dy
            if (d2 <= 1) {
              // Deepen centered pupil/iris ring so gaze focuses directly on camera lens
              const w = Math.exp(-d2 * 2.4) * k
              const p = (y * kw + x) * 4
              data[p] = clamp(Math.round(data[p] * (1 - w * 0.45)), 0, 255)
              data[p + 1] = clamp(Math.round(data[p + 1] * (1 - w * 0.45)), 0, 255)
              data[p + 2] = clamp(Math.round(data[p + 2] * (1 - w * 0.45)), 0, 255)
            }
          }
        }
      }
    }

    // 2. Expression & Lip Sync subtle geometric landmark modulation
    const mouthPulse = lipOn
      ? (0.5 + 0.5 * Math.sin(timeSec * 14 + (clip.lipSync?.script?.length || 3))) *
        clamp((clip.lipSync?.intensity || 0) / 100, 0, 1)
      : 0

    if (exprOn || mouthPulse > 0) {
      const ek = exprOn ? clamp((expr!.intensity || 0) / 100, 0, 1) : 0
      const preset = expr?.preset || 'none'
      const mRad = Math.max(8, face.box.w * 0.22)
      const y0 = Math.max(0, Math.floor(face.mouthCenter.y - mRad * 0.9))
      const y1 = Math.min(kh - 1, Math.ceil(face.mouthCenter.y + mRad * 0.9))
      const x0 = Math.max(0, Math.floor(face.mouthCenter.x - mRad * 1.4))
      const x1 = Math.min(kw - 1, Math.ceil(face.mouthCenter.x + mRad * 1.4))
      const src = new Uint8ClampedArray(data)

      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = (x - face.mouthCenter.x) / (mRad * 1.25)
          const dy = (y - face.mouthCenter.y) / (mRad * 0.75)
          const r2 = dx * dx + dy * dy
          if (r2 >= 1) continue
          const falloff = (1 - r2) * (1 - r2)
          let ux = 0
          let uy = 0
          if (preset === 'smile') {
            uy += Math.abs(dx) * ek * falloff * face.box.h * 0.045
          } else if (preset === 'surprised') {
            uy += (y < face.mouthCenter.y ? 1 : -1) * ek * falloff * face.box.h * 0.035
          } else if (preset === 'cool') {
            ux -= dx * ek * falloff * face.box.w * 0.025
          }
          if (mouthPulse > 0) {
            uy += (y < face.mouthCenter.y ? 1 : -1) * mouthPulse * falloff * face.box.h * 0.04
          }
          const sx = clamp(x + ux, 0, kw - 1)
          const sy = clamp(y + uy, 0, kh - 1)
          const sp = (Math.round(sy) * kw + Math.round(sx)) * 4
          const dp = (y * kw + x) * 4
          data[dp] = src[sp]
          data[dp + 1] = src[sp + 1]
          data[dp + 2] = src[sp + 2]
        }
      }

      if (preset === 'wink' && ek > 0.05) {
        const winkR = Math.max(4, face.box.w * 0.08)
        const wy0 = Math.max(0, Math.floor(face.rightEye.y - winkR))
        const wy1 = Math.min(kh - 1, Math.ceil(face.rightEye.y + winkR))
        const wx0 = Math.max(0, Math.floor(face.rightEye.x - winkR * 1.4))
        const wx1 = Math.min(kw - 1, Math.ceil(face.rightEye.x + winkR * 1.4))
        for (let y = wy0; y <= wy1; y++) {
          for (let x = wx0; x <= wx1; x++) {
            const dx = (x - face.rightEye.x) / (winkR * 1.3)
            const dy = (y - face.rightEye.y) / winkR
            if (dx * dx + dy * dy < 1) {
              const w = (1 - (dx * dx + dy * dy)) * ek * 0.65
              const p = (y * kw + x) * 4
              const sy = clamp(Math.round(face.rightEye.y - winkR * 0.55), 0, kh - 1)
              const sp = (sy * kw + x) * 4
              data[p] = Math.round(data[p] * (1 - w) + src[sp] * w)
              data[p + 1] = Math.round(data[p + 1] * (1 - w) + src[sp + 1] * w)
              data[p + 2] = Math.round(data[p + 2] * (1 - w) + src[sp + 2] * w)
            }
          }
        }
      }
    }
  }
}

export function processBeautyImageData(
  imgData: { data: Uint8ClampedArray; width: number; height: number },
  kw: number,
  kh: number,
  clip: Clip,
  frameBucket = 0,
  timeSec = 0
): FaceLandmarks[] {
  const cacheKey = getLandmarkCacheKey(clip, frameBucket, kw, kh)
  const { faces, skinMask, skinRatio } = detectFacesInImageData(imgData, kw, kh, cacheKey)
  applyRetouchAndMakeupToImageData(imgData, kw, kh, clip, faces, skinMask, skinRatio)
  applyReshapeAndBodyWarpToImageData(imgData, kw, kh, clip, faces)
  applyEyeContactAndExpression(imgData, kw, kh, clip, faces, timeSec)
  return faces
}
