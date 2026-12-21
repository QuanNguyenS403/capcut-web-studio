import {
  clipContainsTime,
  type AiRemixStyle,
  type AiRemoveRegion,
  type Clip,
  type ColorAdjustment,
  type Keyframe,
  type KeyframeProperty,
  type MaskConfig,
  type Project,
  type RelightConfig,
  type TimelineTransition,
  type Track,
} from '../types/editor'
import { getFilterCss } from './catalog'
import { getCanonicalMediaKey } from './db'
import { getBeautySignature, hasAnyBeautyEffect } from './retouchCatalog'
import { processBeautyImageData } from './retouchEngine'
import {
  evaluateStabilizeTrajectoryAt,
  getCachedStabilizeTrajectory,
  prewarmStabilizeForProject,
} from './stabilizer'

export interface MediaElementCache {
  videos: Map<string, HTMLVideoElement>
  images: Map<string, HTMLImageElement>
  audios: Map<string, HTMLAudioElement>
}

export function createMediaCache(): MediaElementCache {
  return {
    videos: new Map(),
    images: new Map(),
    audios: new Map(),
  }
}

export type TransformHandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate'

function applyEase(t: number, easing: Keyframe['easing']): number {
  const x = Math.max(0, Math.min(1, t))
  if (easing === 'ease-in') return x * x
  if (easing === 'ease-out') return 1 - (1 - x) * (1 - x)
  if (easing === 'ease-in-out') return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2
  return x
}

export function evaluateKeyframeProperty(
  keyframes: Keyframe[],
  property: KeyframeProperty,
  localTime: number,
  fallback: number
): number {
  const keys = keyframes
    .filter((k) => k.property === property)
    .sort((a, b) => a.time - b.time)
  if (keys.length === 0) return fallback
  if (localTime <= keys[0].time) return keys[0].value
  if (localTime >= keys[keys.length - 1].time) return keys[keys.length - 1].value

  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]
    const b = keys[i + 1]
    if (localTime >= a.time && localTime <= b.time) {
      const span = b.time - a.time
      if (span <= 1e-6) return b.value
      const ratio = applyEase((localTime - a.time) / span, b.easing)
      return a.value + (b.value - a.value) * ratio
    }
  }
  return fallback
}

export function evaluateSpeedAt(clip: Clip, localTime: number): number {
  const norm = clip.duration > 0 ? Math.max(0, Math.min(1, localTime / clip.duration)) : 0
  if (clip.speed.curveId === 'none' || !clip.speed.points || clip.speed.points.length < 2) {
    return Math.max(0.1, clip.speed.rate || 1)
  }
  const pts = [...clip.speed.points].sort((a, b) => a.x - b.x)
  if (norm <= pts[0].x) return Math.max(0.1, pts[0].y)
  if (norm >= pts[pts.length - 1].x) return Math.max(0.1, pts[pts.length - 1].y)
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    if (norm >= a.x && norm <= b.x) {
      const span = b.x - a.x
      const t = span > 1e-6 ? (norm - a.x) / span : 0
      return Math.max(0.1, a.y + (b.y - a.y) * t)
    }
  }
  return clip.speed.rate || 1
}

export function computeSourceTime(clip: Clip, localTime: number): number {
  const rate = evaluateSpeedAt(clip, localTime)
  const raw = clip.speed.reverse
    ? clip.sourceStart + Math.max(0, (clip.duration - localTime) * rate)
    : clip.sourceStart + localTime * rate
  return Math.max(0, raw)
}

export interface AnimationTransformDelta {
  dx: number
  dy: number
  scaleMul: number
  dRot: number
  opacityMul: number
}

export function evaluateAnimationDelta(clip: Clip, localTime: number, width: number, height: number): AnimationTransformDelta {
  let dx = 0
  let dy = 0
  let scaleMul = 1
  let dRot = 0
  let opacityMul = 1

  const { inId, inDuration, outId, outDuration, comboId } = clip.animation

  // Entrance Animation
  if (inId && inId !== 'none' && inDuration > 0 && localTime < inDuration) {
    const p = Math.max(0, Math.min(1, localTime / inDuration))
    const easeOut = 1 - Math.pow(1 - p, 3)
    if (inId === 'fade-in') opacityMul *= easeOut
    else if (inId === 'zoom-in') scaleMul *= 0.25 + 0.75 * easeOut
    else if (inId === 'mini-zoom') scaleMul *= 0.82 + 0.18 * easeOut
    else if (inId === 'slide-up') dy += (1 - easeOut) * height * 0.45
    else if (inId === 'slide-down') dy -= (1 - easeOut) * height * 0.45
    else if (inId === 'slide-left') dx += (1 - easeOut) * width * 0.45
    else if (inId === 'slide-right') dx -= (1 - easeOut) * width * 0.45
    else if (inId === 'pop-bounce') {
      const c1 = 1.70158
      const c3 = c1 + 1
      const overshoot = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2)
      scaleMul *= Math.max(0.05, overshoot)
      opacityMul *= Math.min(1, p * 2.5)
    } else if (inId === 'spin-in') {
      scaleMul *= easeOut
      dRot -= (1 - easeOut) * 180
      opacityMul *= easeOut
    }
  }

  // Exit Animation
  const rem = clip.duration - localTime
  if (outId && outId !== 'none' && outDuration > 0 && rem < outDuration) {
    const p = Math.max(0, Math.min(1, rem / outDuration))
    const easeIn = p * p
    if (outId === 'fade-out') opacityMul *= easeIn
    else if (outId === 'zoom-out') { scaleMul *= 0.25 + 0.75 * easeIn; opacityMul *= easeIn }
    else if (outId === 'slide-out-left') dx -= (1 - easeIn) * width * 0.5
    else if (outId === 'slide-out-right') dx += (1 - easeIn) * width * 0.5
    else if (outId === 'slide-out-down') dy += (1 - easeIn) * height * 0.5
    else if (outId === 'spin-out') {
      scaleMul *= easeIn
      dRot += (1 - easeIn) * 180
      opacityMul *= easeIn
    }
  }

  // Combo Loop Animation
  if (comboId && comboId !== 'none') {
    if (comboId === 'pulse') {
      scaleMul *= 1 + 0.08 * Math.sin(localTime * Math.PI * 3)
    } else if (comboId === 'float') {
      dy += Math.sin(localTime * 2.6) * height * 0.022
    } else if (comboId === 'shake') {
      dx += Math.sin(localTime * 42) * width * 0.012
      dy += Math.cos(localTime * 37) * height * 0.012
    } else if (comboId === 'wobble') {
      dRot += Math.sin(localTime * 6) * 5
    } else if (comboId === 'pendulum') {
      dRot += Math.sin(localTime * 3.2) * 12
    } else if (comboId === 'glitch-jitter') {
      if (Math.sin(localTime * 55) > 0.72) {
        dx += (Math.sin(localTime * 199) > 0 ? 1 : -1) * width * 0.018
      }
    }
  }

  return { dx, dy, scaleMul, dRot, opacityMul }
}

export function buildCssFilter(
  adj: ColorAdjustment,
  filterId?: string,
  filterIntensity = 100,
  brightnessOverride?: number,
  contrastOverride?: number,
  satOverride?: number
): string {
  const b = (brightnessOverride ?? adj.brightness) + adj.exposure * 0.5 + adj.highlights * 0.2 - adj.shadows * 0.15
  const c = (contrastOverride ?? adj.contrast) + adj.sharpen * 0.15 - adj.fade * 0.25
  const s = satOverride ?? adj.saturation

  const parts: string[] = []
  if (b !== 0) parts.push(`brightness(${Math.max(0.05, 1 + b / 100).toFixed(3)})`)
  if (c !== 0) parts.push(`contrast(${Math.max(0.05, 1 + c / 100).toFixed(3)})`)
  if (s !== 0) parts.push(`saturate(${Math.max(0, 1 + s / 100).toFixed(3)})`)
  if (adj.hue !== 0 || adj.tint !== 0) parts.push(`hue-rotate(${(adj.hue + adj.tint * 0.6).toFixed(1)}deg)`)
  if (adj.temperature > 0) parts.push(`sepia(${(adj.temperature / 220).toFixed(3)})`)
  if (adj.temperature < 0) parts.push(`hue-rotate(${(adj.temperature * 0.35).toFixed(1)}deg)`)
  if (adj.blur > 0) parts.push(`blur(${(adj.blur * 0.25).toFixed(1)}px)`)

  const presetCss = getFilterCss(filterId, filterIntensity)
  if (presetCss) parts.push(presetCss)
  return parts.join(' ') || 'none'
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  const num = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16)
  if (Number.isNaN(num)) return [0, 255, 0]
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255]
}

export function applyChromaKeyToImageData(
  imgData: ImageData,
  keyHex: string,
  similarity: number,
  smoothness: number,
  spill: number
): ImageData {
  const [kr, kg, kb] = hexToRgb(keyHex)
  const data = imgData.data
  const simDist = (similarity / 100) * 210 + 15
  const smoothSpan = Math.max(1, (smoothness / 100) * 90)
  const spillFactor = spill / 100

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const dr = r - kr
    const dg = g - kg
    const db = b - kb
    const dist = Math.sqrt(dr * dr + dg * dg + db * db)

    if (dist < simDist) {
      data[i + 3] = 0
    } else if (dist < simDist + smoothSpan) {
      const alphaRatio = (dist - simDist) / smoothSpan
      data[i + 3] = Math.round(data[i + 3] * alphaRatio)
      if (spillFactor > 0 && kg > kr && kg > kb) {
        const avgRB = (r + b) * 0.5
        if (g > avgRB) {
          data[i + 1] = Math.round(g - (g - avgRB) * spillFactor * 0.8)
        }
      }
    }
  }
  return imgData
}

export function applySmartCutoutToImageData(imgData: ImageData, kw: number, kh: number): ImageData {
  const d = imgData.data
  if (kw < 3 || kh < 3 || d.length < kw * kh * 4) return imgData

  // Pass 1: Sample perimeter border colors to estimate background cluster
  let sumR = 0
  let sumG = 0
  let sumB = 0
  let borderCount = 0
  const samplePx = (px: number, py: number) => {
    const idx = (py * kw + px) * 4
    sumR += d[idx]
    sumG += d[idx + 1]
    sumB += d[idx + 2]
    borderCount++
  }
  for (let px = 0; px < kw; px += Math.max(1, Math.floor(kw / 16))) {
    samplePx(px, 0)
    samplePx(px, kh - 1)
  }
  for (let py = 0; py < kh; py += Math.max(1, Math.floor(kh / 16))) {
    samplePx(0, py)
    samplePx(kw - 1, py)
  }
  const bgR = sumR / Math.max(1, borderCount)
  const bgG = sumG / Math.max(1, borderCount)
  const bgB = sumB / Math.max(1, borderCount)

  // Pass 2: Compute luma gradient edge map & background color similarity mask
  const alphaBuf = new Uint8ClampedArray(kw * kh)
  const lumaAt = (px: number, py: number) => {
    const idx = (py * kw + px) * 4
    return 0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2]
  }

  for (let py = 0; py < kh; py++) {
    for (let px = 0; px < kw; px++) {
      const pIdx = py * kw + px
      const idx = pIdx * 4
      const origA = d[idx + 3]

      const nx = (px - kw * 0.5) / (kw * 0.44)
      const ny = (py - kh * 0.5) / (kh * 0.46)
      const radial = Math.sqrt(nx * nx + ny * ny)
      const colorDist = Math.hypot(d[idx] - bgR, d[idx + 1] - bgG, d[idx + 2] - bgB)

      let edgeMag = 0
      if (px > 0 && px < kw - 1 && py > 0 && py < kh - 1) {
        const gx = lumaAt(px + 1, py) - lumaAt(px - 1, py)
        const gy = lumaAt(px, py + 1) - lumaAt(px, py - 1)
        edgeMag = Math.hypot(gx, gy)
      }

      // Strong foreground edges resist removal; uniform perimeter matching background is keyed out
      const bgThreshold = 52 - Math.min(28, edgeMag * 0.45)
      if (colorDist < bgThreshold && radial > 0.58) {
        const fade = Math.max(0, Math.min(1, (colorDist - bgThreshold * 0.45) / Math.max(1, bgThreshold * 0.55)))
        const radialWeight = Math.min(1, (radial - 0.58) * 2.4)
        alphaBuf[pIdx] = Math.round(origA * (1 - radialWeight * (1 - fade)))
      } else {
        alphaBuf[pIdx] = origA
      }
    }
  }

  // Pass 3: 3x3 edge-feather smoothing on alpha matte
  for (let py = 1; py < kh - 1; py++) {
    for (let px = 1; px < kw - 1; px++) {
      const c = alphaBuf[py * kw + px]
      const avg =
        (c * 4 +
          alphaBuf[py * kw + px - 1] +
          alphaBuf[py * kw + px + 1] +
          alphaBuf[(py - 1) * kw + px] +
          alphaBuf[(py + 1) * kw + px]) /
        8
      d[(py * kw + px) * 4 + 3] = Math.round(avg)
    }
  }

  return imgData
}

export function applyAiRemoveToImageData(
  imgData: ImageData,
  kw: number,
  kh: number,
  regions: AiRemoveRegion[]
): ImageData {
  if (!regions || regions.length === 0 || kw < 4 || kh < 4) return imgData
  const d = imgData.data
  const src = new Uint8ClampedArray(d)
  const minDim = Math.min(kw, kh)

  for (const reg of regions) {
    const cx = (Math.max(0, Math.min(100, reg.x)) / 100) * kw
    const cy = (Math.max(0, Math.min(100, reg.y)) / 100) * kh
    const r = Math.max(3, (Math.max(2, Math.min(40, reg.radius)) / 100) * minDim)
    const x0 = Math.max(0, Math.floor(cx - r))
    const x1 = Math.min(kw - 1, Math.ceil(cx + r))
    const y0 = Math.max(0, Math.floor(cy - r))
    const y1 = Math.min(kh - 1, Math.ceil(cy + r))

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx
        const dy = y - cy
        const dist = Math.hypot(dx, dy)
        if (dist > r) continue

        // Sample boundary pixels just outside the circle along opposite & orthogonal rays
        const angle = Math.atan2(dy, dx)
        const sampleAngles = [angle, angle + Math.PI, angle + Math.PI * 0.5, angle - Math.PI * 0.5]
        let sumR = 0
        let sumG = 0
        let sumB = 0
        let wSum = 0
        const ringR = r + Math.max(2, r * 0.25)

        for (let aIdx = 0; aIdx < sampleAngles.length; aIdx++) {
          const sx = Math.max(0, Math.min(kw - 1, Math.round(cx + Math.cos(sampleAngles[aIdx]) * ringR)))
          const sy = Math.max(0, Math.min(kh - 1, Math.round(cy + Math.sin(sampleAngles[aIdx]) * ringR)))
          const sp = (sy * kw + sx) * 4
          const w = aIdx === 0 ? 1.5 : 1.0
          sumR += src[sp] * w
          sumG += src[sp + 1] * w
          sumB += src[sp + 2] * w
          wSum += w
        }

        const fillR = sumR / Math.max(1, wSum)
        const fillG = sumG / Math.max(1, wSum)
        const fillB = sumB / Math.max(1, wSum)
        const feather = dist > r * 0.72 ? 1 - (dist - r * 0.72) / Math.max(1, r * 0.28) : 1
        const dp = (y * kw + x) * 4
        d[dp] = Math.round(d[dp] * (1 - feather) + fillR * feather)
        d[dp + 1] = Math.round(d[dp + 1] * (1 - feather) + fillG * feather)
        d[dp + 2] = Math.round(d[dp + 2] * (1 - feather) + fillB * feather)
      }
    }
  }
  return imgData
}

export function applyVideoQualityToImageData(
  imgData: ImageData,
  kw: number,
  kh: number,
  level: 'hd' | 'uhd',
  sharpen: number,
  denoise: number
): ImageData {
  if (kw < 3 || kh < 3) return imgData
  const d = imgData.data
  const src = new Uint8ClampedArray(d)
  const sharpAmt = (Math.max(0, Math.min(100, sharpen)) / 100) * (level === 'uhd' ? 1.15 : 0.75)
  const denoiseAmt = Math.max(0, Math.min(100, denoise)) / 100

  for (let y = 1; y < kh - 1; y++) {
    for (let x = 1; x < kw - 1; x++) {
      const idx = (y * kw + x) * 4
      const up = idx - kw * 4
      const dn = idx + kw * 4
      const lf = idx - 4
      const rt = idx + 4

      for (let c = 0; c < 3; c++) {
        const center = src[idx + c]
        const avg4 = (src[up + c] + src[dn + c] + src[lf + c] + src[rt + c]) * 0.25
        const diff = center - avg4
        // Suppress tiny sensor noise below threshold while enhancing real edges
        let nextVal = center
        if (Math.abs(diff) < 12 * denoiseAmt) {
          nextVal = center * (1 - denoiseAmt * 0.55) + avg4 * (denoiseAmt * 0.55)
        } else {
          nextVal = center + diff * sharpAmt
        }
        if (level === 'uhd') {
          nextVal = (nextVal - 128) * 1.04 + 128
        }
        d[idx + c] = Math.max(0, Math.min(255, Math.round(nextVal)))
      }
    }
  }
  return imgData
}

export function applyAiRemixToImageData(
  imgData: ImageData,
  kw: number,
  kh: number,
  style: AiRemixStyle,
  intensity: number
): ImageData {
  if (style === 'none' || intensity <= 0 || kw < 3 || kh < 3) return imgData
  const d = imgData.data
  const src = new Uint8ClampedArray(d)
  const k = Math.max(0, Math.min(1, intensity / 100))

  if (style === 'pixel') {
    const block = Math.max(4, Math.round(Math.min(kw, kh) * 0.028))
    for (let y = 0; y < kh; y += block) {
      for (let x = 0; x < kw; x += block) {
        const sx = Math.min(kw - 1, x + (block >> 1))
        const sy = Math.min(kh - 1, y + (block >> 1))
        const sp = (sy * kw + sx) * 4
        const pr = src[sp]
        const pg = src[sp + 1]
        const pb = src[sp + 2]
        for (let by = y; by < Math.min(kh, y + block); by++) {
          for (let bx = x; bx < Math.min(kw, x + block); bx++) {
            const p = (by * kw + bx) * 4
            d[p] = Math.round(src[p] * (1 - k) + pr * k)
            d[p + 1] = Math.round(src[p + 1] * (1 - k) + pg * k)
            d[p + 2] = Math.round(src[p + 2] * (1 - k) + pb * k)
          }
        }
      }
    }
    return imgData
  }

  for (let y = 0; y < kh; y++) {
    for (let x = 0; x < kw; x++) {
      const p = (y * kw + x) * 4
      const r = src[p]
      const g = src[p + 1]
      const b = src[p + 2]
      let nr = r
      let ng = g
      let nb = b

      if (style === 'anime') {
        const step = 42
        nr = Math.round(r / step) * step
        ng = Math.round(g / step) * step
        nb = Math.round(b / step) * step
        const luma = 0.299 * r + 0.587 * g + 0.114 * b
        nr = Math.min(255, nr + (nr - luma) * 0.25)
        ng = Math.min(255, ng + (ng - luma) * 0.25)
        nb = Math.min(255, nb + (nb - luma) * 0.25)
        if (x > 0 && y > 0 && x < kw - 1 && y < kh - 1) {
          const right = (y * kw + x + 1) * 4
          const down = ((y + 1) * kw + x) * 4
          const edge =
            Math.abs(r - src[right]) +
            Math.abs(g - src[right + 1]) +
            Math.abs(r - src[down]) +
            Math.abs(g - src[down + 1])
          if (edge > 95) {
            nr *= 0.35
            ng *= 0.35
            nb *= 0.35
          }
        }
      } else if (style === 'oil') {
        const q = 32
        nr = Math.round(r / q) * q * 1.04
        ng = Math.round(g / q) * q * 1.02
        nb = Math.round(b / q) * q * 0.96
      } else if (style === 'sketch') {
        const luma = 0.299 * r + 0.587 * g + 0.114 * b
        let edge = 0
        if (x < kw - 1 && y < kh - 1) {
          const right = (y * kw + x + 1) * 4
          const down = ((y + 1) * kw + x) * 4
          const lr = 0.299 * src[right] + 0.587 * src[right + 1] + 0.114 * src[right + 2]
          const ld = 0.299 * src[down] + 0.587 * src[down + 1] + 0.114 * src[down + 2]
          edge = Math.min(255, (Math.abs(luma - lr) + Math.abs(luma - ld)) * 3.2)
        }
        const paper = Math.max(0, Math.min(255, 248 - edge + (luma - 128) * 0.18))
        nr = paper
        ng = paper
        nb = Math.max(0, paper - 4)
      } else if (style === 'cyberpunk') {
        const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255
        nr = luma * 245 + (1 - luma) * 24
        ng = luma * 75 + (1 - luma) * 210
        nb = Math.min(255, luma * 235 + (1 - luma) * 245)
      } else if (style === 'popart') {
        const luma = 0.299 * r + 0.587 * g + 0.114 * b
        if (luma < 85) {
          nr = 28; ng = 20; nb = 65
        } else if (luma < 170) {
          nr = 236; ng = 64; nb = 148
        } else {
          nr = 250; ng = 224; nb = 72
        }
      }

      d[p] = Math.max(0, Math.min(255, Math.round(r * (1 - k) + nr * k)))
      d[p + 1] = Math.max(0, Math.min(255, Math.round(g * (1 - k) + ng * k)))
      d[p + 2] = Math.max(0, Math.min(255, Math.round(b * (1 - k) + nb * k)))
    }
  }
  return imgData
}

function drawRelightOverlay(ctx: CanvasRenderingContext2D, relight: RelightConfig | undefined, w: number, h: number) {
  if (!relight || !relight.enabled || relight.preset === 'none' || relight.intensity <= 0) return
  const alpha = Math.max(0, Math.min(0.85, (relight.intensity / 100) * 0.65))
  const rad = ((relight.angle || 35) * Math.PI) / 180
  const lx = Math.cos(rad) * w * 0.38
  const ly = Math.sin(rad) * h * 0.38

  const colorMap: Record<RelightConfig['preset'], [string, string]> = {
    none: ['rgba(255,255,255,0)', 'rgba(0,0,0,0)'],
    'warm-sunset': [`rgba(255,148,72,${alpha.toFixed(2)})`, 'rgba(42,18,56,0.22)'],
    'studio-key': [`rgba(255,248,225,${alpha.toFixed(2)})`, 'rgba(15,23,42,0.18)'],
    'neon-cyan': [`rgba(34,211,238,${alpha.toFixed(2)})`, 'rgba(168,85,247,0.24)'],
    'rim-pink': [`rgba(244,114,182,${alpha.toFixed(2)})`, 'rgba(14,116,144,0.2)'],
    'soft-fill': [`rgba(248,250,252,${(alpha * 0.8).toFixed(2)})`, 'rgba(255,255,255,0)'],
  }
  const [hi, lo] = colorMap[relight.preset] || colorMap['studio-key']
  ctx.save()
  ctx.globalCompositeOperation = 'screen'
  const grad = ctx.createRadialGradient(lx, ly, w * 0.05, lx, ly, Math.max(w, h) * 0.78)
  grad.addColorStop(0, hi)
  grad.addColorStop(1, lo)
  ctx.fillStyle = grad
  ctx.fillRect(-w / 2, -h / 2, w, h)
  ctx.restore()
}

function traceMaskPath(ctx: CanvasRenderingContext2D, mask: MaskConfig, w: number, h: number) {
  const cx = (mask.x / 100) * (w * 0.5)
  const cy = (mask.y / 100) * (h * 0.5)
  const mw = (mask.width / 100) * w
  const mh = (mask.height / 100) * h

  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((mask.rotation * Math.PI) / 180)
  ctx.beginPath()

  if (mask.shape === 'circle') {
    ctx.ellipse(0, 0, mw / 2, mh / 2, 0, 0, Math.PI * 2)
  } else if (mask.shape === 'rect') {
    ctx.roundRect(-mw / 2, -mh / 2, mw, mh, 16)
  } else if (mask.shape === 'linear') {
    ctx.rect(-w, -h, w * 2, h)
  } else if (mask.shape === 'mirror') {
    ctx.rect(-mw / 2, -h, mw, h * 2)
  } else if (mask.shape === 'star') {
    const outerR = Math.min(mw, mh) / 2
    const innerR = outerR * 0.45
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR
      const a = (i * Math.PI) / 5 - Math.PI / 2
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    ctx.closePath()
  } else if (mask.shape === 'heart') {
    const s = Math.min(mw, mh) / 2.2
    ctx.moveTo(0, s * 0.85)
    ctx.bezierCurveTo(-s * 1.3, s * 0.1, -s * 0.9, -s * 0.9, 0, -s * 0.35)
    ctx.bezierCurveTo(s * 0.9, -s * 0.9, s * 1.3, s * 0.1, 0, s * 0.85)
    ctx.closePath()
  }

  ctx.restore()
}

function applyMaskClipRegion(ctx: CanvasRenderingContext2D, mask: MaskConfig, regionW: number, regionH: number, centerOffsetX = 0, centerOffsetY = 0) {
  if (mask.shape === 'none') return
  if (centerOffsetX !== 0 || centerOffsetY !== 0) {
    ctx.translate(centerOffsetX, centerOffsetY)
  }
  traceMaskPath(ctx, mask, regionW, regionH)
  if (mask.invert) {
    ctx.rect(-regionW / 2, -regionH / 2, regionW, regionH)
    ctx.clip('evenodd')
  } else {
    ctx.clip()
  }
  if (centerOffsetX !== 0 || centerOffsetY !== 0) {
    ctx.translate(-centerOffsetX, -centerOffsetY)
  }
  if (mask.feather > 0) {
    ctx.filter = [ctx.filter && ctx.filter !== 'none' ? ctx.filter : '', `blur(${(mask.feather * 0.08).toFixed(1)}px)`]
      .filter(Boolean)
      .join(' ')
  }
}

function measureTextBox(ctx: CanvasRenderingContext2D | null, clip: Clip): {
  left: number
  top: number
  width: number
  height: number
} {
  const t = clip.text
  if (!t) return { left: -210, top: -70, width: 420, height: 140 }
  const lines = (t.content || 'Text').split('\n')
  const lineH = t.fontSize * (t.lineHeight || 1.2)
  const totalH = lines.length * lineH
  let maxW = 120
  if (ctx) {
    ctx.save()
    ctx.font = `${t.italic ? 'italic ' : ''}${t.fontWeight} ${t.fontSize}px ${t.fontFamily}`
    maxW = Math.max(...lines.map((ln) => ctx.measureText(ln).width), 40)
    ctx.restore()
  } else {
    maxW = Math.max(...lines.map((ln) => ln.length * t.fontSize * 0.58), 40)
  }
  const pad = t.bgEnabled ? t.bgPadding || 16 : 16
  const bw = maxW + pad * 2
  const bh = totalH + pad * 1.4
  const bx = t.align === 'center' ? -bw / 2 : t.align === 'left' ? -pad : -bw + pad
  const by = -bh / 2
  return { left: bx, top: by, width: bw, height: bh }
}

export interface ClipFrameGeometry {
  cx: number
  cy: number
  scale: number
  rotRad: number
  alpha: number
  boxLeft: number
  boxTop: number
  boxW: number
  boxH: number
  transDx: number
  transScale: number
  transFlash: number
  transOpacity: number
}

export interface JunctionTransitionOverride {
  alphaMul: number
  dx: number
  scaleMul: number
  flash: number
}

export function computeClipFrameGeometry(
  ctx: CanvasRenderingContext2D | null,
  clip: Clip,
  project: Project,
  time: number,
  cache: MediaElementCache,
  extraEffectIds: string[] = [],
  junctionOverride?: JunctionTransitionOverride
): ClipFrameGeometry {
  const { width, height } = project
  const localTime = Math.max(0, time - clip.start)
  const xNorm = evaluateKeyframeProperty(clip.keyframes, 'x', localTime, clip.x)
  const yNorm = evaluateKeyframeProperty(clip.keyframes, 'y', localTime, clip.y)
  const scalePct = evaluateKeyframeProperty(clip.keyframes, 'scale', localTime, clip.scale)
  const rotDeg = evaluateKeyframeProperty(clip.keyframes, 'rotation', localTime, clip.rotation)
  const opacityPct = evaluateKeyframeProperty(clip.keyframes, 'opacity', localTime, clip.opacity)

  const anim = evaluateAnimationDelta(clip, localTime, width, height)

  let transOpacity = 1
  let transDx = 0
  let transScale = 1
  let transFlash = 0
  if (junctionOverride) {
    transOpacity = junctionOverride.alphaMul
    transDx = junctionOverride.dx
    transScale = junctionOverride.scaleMul
    transFlash = junctionOverride.flash
  } else if (clip.transitionIn && clip.transitionIn.duration > 0 && localTime < clip.transitionIn.duration) {
    const tp = Math.max(0, Math.min(1, localTime / clip.transitionIn.duration))
    const tid = clip.transitionIn.id.toLowerCase()
    if (tid.includes('flash')) transFlash = 1 - tp
    else if (tid.includes('whip-left')) transDx = (1 - tp) * width
    else if (tid.includes('whip-right')) transDx = -(1 - tp) * width
    else if (tid.includes('zoom')) transScale = 1.6 - 0.6 * tp
    else transOpacity = tp
  }

  const allEffects = [
    ...clip.effects.map((e) => e.effectId.toLowerCase()),
    ...extraEffectIds.map((id) => id.toLowerCase()),
  ]
  let effShakeX = 0
  let effShakeY = 0
  if (allEffects.some((id) => id.includes('shake') || id.includes('earthquake'))) {
    effShakeX = Math.sin(time * 48) * width * 0.014
    effShakeY = Math.cos(time * 41) * height * 0.014
  }

  const cx = width / 2 + (xNorm / 100) * (width / 2) + anim.dx + transDx + effShakeX
  const cy = height / 2 + (yNorm / 100) * (height / 2) + anim.dy + effShakeY
  const scale = (scalePct / 100) * anim.scaleMul * transScale
  const rotRad = ((rotDeg + anim.dRot) * Math.PI) / 180
  const alpha = Math.max(0, Math.min(1, (opacityPct / 100) * anim.opacityMul * transOpacity))

  let boxLeft = -width * 0.425
  let boxTop = -height * 0.425
  let boxW = width * 0.85
  let boxH = height * 0.85

  if (clip.kind === 'text') {
    const tb = measureTextBox(ctx, clip)
    boxLeft = tb.left
    boxTop = tb.top
    boxW = tb.width
    boxH = tb.height
  } else if (clip.kind === 'sticker') {
    const img = clip.src ? cache.images.get(clip.src) : undefined
    const sw = 320
    const sh = img && img.complete && img.naturalWidth > 0 ? (img.naturalHeight / img.naturalWidth) * sw : 220
    boxLeft = -sw / 2
    boxTop = -sh / 2
    boxW = sw
    boxH = sh
  } else if (clip.kind === 'color') {
    boxLeft = -width / 2
    boxTop = -height / 2
    boxW = width
    boxH = height
  } else if ((clip.kind === 'video' || clip.kind === 'image') && clip.src) {
    const resolved = resolveVisualDrawable(clip, project, cache)
    if (resolved) {
      const { drawW, drawH } = computeClipVisualDimensions(resolved.srcW, resolved.srcH, width, height, clip)
      boxW = drawW
      boxH = drawH
      boxLeft = -boxW / 2
      boxTop = -boxH / 2
    }
  }

  return { cx, cy, scale, rotRad, alpha, boxLeft, boxTop, boxW, boxH, transDx, transScale, transFlash, transOpacity }
}

export function getClipTransformHandles(
  geom: ClipFrameGeometry,
  canvasWidth: number
): { id: TransformHandleId; lx: number; ly: number }[] {
  const { boxLeft, boxTop, boxW, boxH, scale } = geom
  const cx = boxLeft + boxW / 2
  const r = boxLeft + boxW
  const b = boxTop + boxH
  const stemOffset = Math.max(36, canvasWidth * 0.032) / Math.max(0.25, Math.abs(scale))
  return [
    { id: 'nw', lx: boxLeft, ly: boxTop },
    { id: 'ne', lx: r, ly: boxTop },
    { id: 'se', lx: r, ly: b },
    { id: 'sw', lx: boxLeft, ly: b },
    { id: 'rotate', lx: cx, ly: b + stemOffset },
  ]
}

export function hitTestTransformHandle(
  ctx: CanvasRenderingContext2D | null,
  clip: Clip,
  project: Project,
  time: number,
  cache: MediaElementCache,
  px: number,
  py: number
): TransformHandleId | null {
  if (time < clip.start || time > clip.start + clip.duration) return null
  if (clip.kind === 'audio' || clip.kind === 'effect' || clip.kind === 'adjustment') return null
  const geom = computeClipFrameGeometry(ctx, clip, project, time, cache)
  const sx = (clip.flipH ? -1 : 1) * geom.scale
  const sy = (clip.flipV ? -1 : 1) * geom.scale
  if (Math.abs(sx) < 1e-4 || Math.abs(sy) < 1e-4) return null

  const dx = px - geom.cx
  const dy = py - geom.cy
  const cos = Math.cos(-geom.rotRad)
  const sin = Math.sin(-geom.rotRad)
  const lx = (dx * cos - dy * sin) / sx
  const ly = (dx * sin + dy * cos) / sy

  const hitRadius = Math.max(18, project.width * 0.018) / Math.max(0.25, Math.abs(geom.scale))
  const handles = getClipTransformHandles(geom, project.width)
  for (const h of handles) {
    if (Math.hypot(lx - h.lx, ly - h.ly) <= hitRadius) {
      return h.id
    }
  }
  return null
}

export function hitTestCanvasClip(
  ctx: CanvasRenderingContext2D | null,
  project: Project,
  time: number,
  cache: MediaElementCache,
  px: number,
  py: number
): Clip | null {
  const hitOrder: Track['type'][] = ['text', 'sticker', 'overlay', 'video']
  const activeEffects: string[] = []
  for (const tr of project.tracks) {
    if (tr.hidden || tr.type !== 'effect') continue
    for (const c of tr.clips) {
      if (time >= c.start && time <= c.start + c.duration) {
        for (const ef of c.effects) activeEffects.push(ef.effectId)
      }
    }
  }

  const candidates = [...project.tracks]
    .filter((tr) => !tr.hidden && tr.type !== 'audio' && tr.type !== 'effect' && tr.type !== 'adjustment')
    .sort((a, b) => hitOrder.indexOf(a.type) - hitOrder.indexOf(b.type))
    .flatMap((tr) => [...tr.clips].reverse())
    .filter((c) => time >= c.start && time <= c.start + c.duration && c.kind !== 'adjustment')

  for (const clip of candidates) {
    const g = computeClipFrameGeometry(ctx, clip, project, time, cache, activeEffects)
    const sx = (clip.flipH ? -1 : 1) * g.scale
    const sy = (clip.flipV ? -1 : 1) * g.scale
    if (Math.abs(sx) < 1e-4 || Math.abs(sy) < 1e-4) continue

    const dx = px - g.cx
    const dy = py - g.cy
    const cos = Math.cos(-g.rotRad)
    const sin = Math.sin(-g.rotRad)
    const lx = (dx * cos - dy * sin) / sx
    const ly = (dx * sin + dy * cos) / sy

    if (lx >= g.boxLeft && lx <= g.boxLeft + g.boxW && ly >= g.boxTop && ly <= g.boxTop + g.boxH) {
      return clip
    }
  }
  return null
}

function drawTextClip(ctx: CanvasRenderingContext2D, clip: Clip) {
  const t = clip.text
  if (!t) return
  ctx.font = `${t.italic ? 'italic ' : ''}${t.fontWeight} ${t.fontSize}px ${t.fontFamily}`
  ctx.textAlign = t.align
  ctx.textBaseline = 'middle'

  const lines = (t.content || 'Text').split('\n')
  const lineH = t.fontSize * (t.lineHeight || 1.2)
  const totalH = lines.length * lineH
  const maxW = Math.max(...lines.map((ln) => ctx.measureText(ln).width), 40)

  if (t.bgEnabled) {
    const pad = t.bgPadding || 16
    const bw = maxW + pad * 2
    const bh = totalH + pad * 1.4
    const bx = t.align === 'center' ? -bw / 2 : t.align === 'left' ? -pad : -bw + pad
    const by = -bh / 2
    ctx.save()
    ctx.globalAlpha *= (t.bgOpacity ?? 70) / 100
    ctx.fillStyle = t.bgColor || '#000000'
    ctx.beginPath()
    ctx.roundRect(bx, by, bw, bh, t.bgRadius || 12)
    ctx.fill()
    ctx.restore()
  }

  lines.forEach((line, idx) => {
    const ly = -totalH / 2 + lineH * (idx + 0.5)
    ctx.save()
    if (t.shadowBlur > 0) {
      ctx.shadowColor = t.shadowColor || 'rgba(0,0,0,0.6)'
      ctx.shadowBlur = t.shadowBlur
      ctx.shadowOffsetX = t.shadowOffsetX || 0
      ctx.shadowOffsetY = t.shadowOffsetY || 3
    }
    if (t.strokeWidth > 0) {
      ctx.lineWidth = t.strokeWidth * 2
      ctx.lineJoin = 'round'
      ctx.strokeStyle = t.strokeColor || '#000000'
      ctx.strokeText(line, 0, ly)
    }
    ctx.fillStyle = t.color || '#ffffff'
    ctx.fillText(line, 0, ly)
    ctx.restore()
  })
}

// Reusable offscreen buffer for chroma-key, smart-cutout, beauty & adjustment-layer compositing
let offCanvas: HTMLCanvasElement | null = null
function getOffscreen(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  if (!offCanvas) offCanvas = document.createElement('canvas')
  if (offCanvas.width !== w) offCanvas.width = w
  if (offCanvas.height !== h) offCanvas.height = h
  return [offCanvas, offCanvas.getContext('2d', { willReadFrequently: true })!]
}

const processedImageCache = new Map<string, HTMLCanvasElement>()
const MAX_PROCESSED_IMAGE_CACHE = 24
const lastValidVideoFrameCache = new Map<string, { canvas: HTMLCanvasElement; capturedAt: number }>()
const MAX_VIDEO_FRAME_CACHE = 12

export function clearProcessedImageCache(): void {
  processedImageCache.clear()
  lastValidVideoFrameCache.clear()
}

export function computeClipVisualDimensions(
  srcW: number,
  srcH: number,
  canvasW: number,
  canvasH: number,
  clip: Pick<Clip, 'cropLeft' | 'cropRight' | 'cropTop' | 'cropBottom'>
): { sx: number; sy: number; sw: number; sh: number; drawW: number; drawH: number } {
  const cl = Math.max(0, Math.min(45, clip.cropLeft || 0))
  const cr = Math.max(0, Math.min(45, clip.cropRight || 0))
  const ct = Math.max(0, Math.min(45, clip.cropTop || 0))
  const cb = Math.max(0, Math.min(45, clip.cropBottom || 0))
  const sx = (cl / 100) * srcW
  const sy = (ct / 100) * srcH
  const sw = Math.max(1, srcW * Math.max(0.05, 1 - (cl + cr) / 100))
  const sh = Math.max(1, srcH * Math.max(0.05, 1 - (ct + cb) / 100))
  const baseFit = Math.min(canvasW / Math.max(1, srcW), canvasH / Math.max(1, srcH))
  return {
    sx,
    sy,
    sw,
    sh,
    drawW: sw * baseFit,
    drawH: sh * baseFit,
  }
}

function captureLastValidVideoFrame(key: string, video: HTMLVideoElement): void {
  if (typeof document === 'undefined' || video.seeking || video.videoWidth <= 0 || video.videoHeight <= 0) return
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const existing = lastValidVideoFrameCache.get(key)
  if (existing && now - existing.capturedAt < 90) return

  const maxSide = 720
  const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight))
  const w = Math.max(16, Math.round(video.videoWidth * scale))
  const h = Math.max(16, Math.round(video.videoHeight * scale))
  const snap = existing?.canvas || document.createElement('canvas')
  if (snap.width !== w) snap.width = w
  if (snap.height !== h) snap.height = h
  const sctx = snap.getContext('2d')
  if (!sctx) return
  try {
    sctx.clearRect(0, 0, w, h)
    sctx.drawImage(video, 0, 0, w, h)
    if (!existing && lastValidVideoFrameCache.size >= MAX_VIDEO_FRAME_CACHE) {
      const oldest = lastValidVideoFrameCache.keys().next().value
      if (oldest) lastValidVideoFrameCache.delete(oldest)
    }
    lastValidVideoFrameCache.set(key, { canvas: snap, capturedAt: now })
  } catch {
    // ignore cross-origin or unready decode errors
  }
}

function resolveVisualDrawable(
  clip: Clip,
  project: Project,
  cache: MediaElementCache
): { source: CanvasImageSource; srcW: number; srcH: number; isLiveVideo: boolean } | null {
  if (!clip.src) return null
  if (clip.kind === 'image') {
    const img = cache.images.get(clip.src)
    if (img && img.complete && img.naturalWidth > 0) {
      return { source: img, srcW: img.naturalWidth, srcH: img.naturalHeight, isLiveVideo: false }
    }
    return null
  }
  const v = cache.videos.get(clip.src)
  const key = getCanonicalMediaKey(clip) || clip.src
  if (v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
    return { source: v, srcW: v.videoWidth, srcH: v.videoHeight, isLiveVideo: true }
  }
  // Never vanish to black while seeking or buffering: use cached last decoded frame or thumbnail
  const cachedSnap = lastValidVideoFrameCache.get(key)
  if (cachedSnap && cachedSnap.canvas.width > 0 && cachedSnap.canvas.height > 0) {
    return { source: cachedSnap.canvas, srcW: cachedSnap.canvas.width, srcH: cachedSnap.canvas.height, isLiveVideo: false }
  }
  const mediaAsset = clip.mediaId
    ? project.media.find((m) => m.id === clip.mediaId)
    : project.media.find((m) => m.src === clip.src)
  if (mediaAsset?.thumbnail) {
    const thumbImg = cache.images.get(mediaAsset.thumbnail)
    if (thumbImg && thumbImg.complete && thumbImg.naturalWidth > 0) {
      return { source: thumbImg, srcW: thumbImg.naturalWidth, srcH: thumbImg.naturalHeight, isLiveVideo: false }
    }
  }
  return null
}

export interface RenderFrameOptions {
  compareBeforeClipId?: string | null
  isExport?: boolean
}

function drawAdjustOverlays(ctx: CanvasRenderingContext2D, adj: ColorAdjustment, width: number, height: number, time: number) {
  if (adj.fade > 0) {
    ctx.fillStyle = `rgba(220, 225, 235, ${(adj.fade / 350).toFixed(3)})`
    ctx.fillRect(-width / 2, -height / 2, width, height)
  }
  if (adj.grain > 0) {
    const count = Math.round((adj.grain / 100) * 140)
    ctx.fillStyle = 'rgba(255,255,255,0.18)'
    for (let g = 0; g < count; g++) {
      const gx = (((g * 7919 + Math.floor(time * 60) * 104729) % 997) / 997 - 0.5) * width
      const gy = (((g * 6271 + Math.floor(time * 60) * 3313) % 991) / 991 - 0.5) * height
      ctx.fillRect(gx, gy, 2, 2)
    }
  }
  if (adj.vignette > 0) {
    const vig = ctx.createRadialGradient(0, 0, width * 0.25, 0, 0, width * 0.72)
    vig.addColorStop(0, 'rgba(0,0,0,0)')
    vig.addColorStop(1, `rgba(0,0,0,${(adj.vignette / 115).toFixed(2)})`)
    ctx.fillStyle = vig
    ctx.fillRect(-width / 2, -height / 2, width, height)
  }
}

function renderVisualClip(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  project: Project,
  time: number,
  cache: MediaElementCache,
  selectedClipId: string | null | undefined,
  activeEffectOverlays: string[],
  globalExtraFilter: string,
  junctionOverride?: JunctionTransitionOverride,
  renderOptions?: RenderFrameOptions
) {
  const { width, height } = project
  const localTime = Math.max(0, time - clip.start)

  const kBright = evaluateKeyframeProperty(clip.keyframes, 'brightness', localTime, clip.adjustments.brightness)
  const kCont = evaluateKeyframeProperty(clip.keyframes, 'contrast', localTime, clip.adjustments.contrast)
  const kSat = evaluateKeyframeProperty(clip.keyframes, 'saturation', localTime, clip.adjustments.saturation)

  const allEffects = [...clip.effects.map((e) => e.effectId.toLowerCase()), ...activeEffectOverlays.map((id) => id.toLowerCase())]
  const geom = computeClipFrameGeometry(ctx, clip, project, time, cache, activeEffectOverlays, junctionOverride)
  const { cx, cy, scale, rotRad, alpha, transFlash } = geom

  let mimicDx = 0
  let mimicDy = 0
  let mimicRot = 0
  if (clip.mimicMotion && clip.mimicMotion.preset !== 'none' && clip.mimicMotion.intensity > 0) {
    const mk = clip.mimicMotion.intensity / 100
    const p = clip.mimicMotion.preset
    if (p === 'nod') {
      mimicDy = Math.sin(localTime * 4.2) * height * 0.018 * mk
      mimicRot = Math.sin(localTime * 4.2) * 0.025 * mk
    } else if (p === 'sway') {
      mimicDx = Math.sin(localTime * 2.6) * width * 0.022 * mk
      mimicRot = Math.sin(localTime * 2.6) * 0.035 * mk
    } else if (p === 'bounce') {
      mimicDy = Math.abs(Math.sin(localTime * 5.2)) * -height * 0.028 * mk
    } else if (p === 'tilt') {
      mimicRot = Math.sin(localTime * 2.1) * 0.06 * mk
    }
  }

  ctx.save()
  ctx.globalAlpha = alpha
  ctx.globalCompositeOperation = clip.blendMode === 'normal' ? 'source-over' : clip.blendMode
  ctx.translate(cx + mimicDx, cy + mimicDy)
  ctx.rotate(rotRad + mimicRot)
  ctx.scale((clip.flipH ? -1 : 1) * scale, (clip.flipV ? -1 : 1) * scale)

  const extraCss: string[] = []
  if (allEffects.some((id) => id.includes('blur') || id.includes('bokeh') || id.includes('soft'))) {
    extraCss.push('blur(4px)')
  }
  if (allEffects.some((id) => id.includes('invert') || id.includes('negative'))) {
    extraCss.push('invert(1)')
  }
  if (allEffects.some((id) => id.includes('sepia') || id.includes('vintage') || id.includes('retro'))) {
    extraCss.push('sepia(0.55)')
  }
  if (allEffects.some((id) => id.includes('glow') || id.includes('bloom') || id.includes('hal'))) {
    extraCss.push('brightness(1.15) contrast(1.1)')
  }

  const filterStr = buildCssFilter(clip.adjustments, clip.filterId, clip.filterIntensity, kBright, kCont, kSat)
  const combinedFilter = [filterStr !== 'none' ? filterStr : '', globalExtraFilter.trim(), ...extraCss].filter(Boolean).join(' ')
  if (combinedFilter) ctx.filter = combinedFilter

      if (clip.compoundChildren && clip.compoundChildren.length > 0) {
    const childTime = localTime + (clip.sourceStart || 0)
    ctx.save()
    ctx.translate(-width / 2, -height / 2)
    for (const child of clip.compoundChildren) {
      if (child.kind === 'audio' || child.kind === 'adjustment') continue
      if (childTime >= child.start && childTime <= child.start + child.duration) {
        renderVisualClip(ctx, child, project, childTime, cache, null, activeEffectOverlays, '', undefined, renderOptions)
      }
    }
    ctx.restore()
  } else if (clip.kind === 'text') {
    if (clip.mask.shape !== 'none') {
      const mcx = geom.boxLeft + geom.boxW / 2
      const mcy = geom.boxTop + geom.boxH / 2
      ctx.save()
      applyMaskClipRegion(ctx, clip.mask, geom.boxW, geom.boxH, mcx, mcy)
      drawTextClip(ctx, clip)
      ctx.restore()
    } else {
      drawTextClip(ctx, clip)
    }
  } else if (clip.kind === 'sticker' && clip.src) {
    const img = cache.images.get(clip.src)
    if (img && img.complete) {
      const sw = 320
      const sh = (img.naturalHeight / Math.max(1, img.naturalWidth)) * sw
      ctx.save()
      if (clip.mask.shape !== 'none') {
        applyMaskClipRegion(ctx, clip.mask, sw, sh)
      }
      ctx.drawImage(img, -sw / 2, -sh / 2, sw, sh)
      ctx.restore()
    } else if (clip.mask.shape !== 'none') {
      // Even if image isn't cached (e.g. headless test), still exercise mask path consistently
      ctx.save()
      applyMaskClipRegion(ctx, clip.mask, geom.boxW, geom.boxH)
      ctx.restore()
    }
  } else if (clip.kind === 'color') {
    ctx.save()
    if (clip.mask.shape !== 'none') {
      applyMaskClipRegion(ctx, clip.mask, width, height)
    }
    if (clip.cornerRadius > 0) {
      const rad = (clip.cornerRadius / 100) * Math.min(width, height)
      ctx.beginPath()
      ctx.roundRect(-width / 2, -height / 2, width, height, rad)
      ctx.clip()
    }
    ctx.fillStyle = clip.color || '#1e293b'
    ctx.fillRect(-width / 2, -height / 2, width, height)
    ctx.restore()
  } else if ((clip.kind === 'video' || clip.kind === 'image') && clip.src) {
    const resolved = resolveVisualDrawable(clip, project, cache)

    if (resolved) {
      const { source: el, srcW, srcH, isLiveVideo } = resolved
      if (isLiveVideo) {
        captureLastValidVideoFrame(getCanonicalMediaKey(clip) || clip.src, el as HTMLVideoElement)
      }
      const { sx, sy, sw, sh, drawW, drawH } = computeClipVisualDimensions(srcW, srcH, width, height, clip)

      if (clip.mask.shape !== 'none') {
        applyMaskClipRegion(ctx, clip.mask, drawW, drawH)
      }

      if (clip.cornerRadius > 0) {
        const rad = (clip.cornerRadius / 100) * Math.min(drawW, drawH)
        ctx.beginPath()
        ctx.roundRect(-drawW / 2, -drawH / 2, drawW, drawH, rad)
        ctx.clip()
      }

      const stabEnabled = clip.kind === 'video' && Boolean(clip.stabilizeConfig?.enabled || clip.stabilize)
      const stabTraj = stabEnabled ? getCachedStabilizeTrajectory(clip) : null
      const timelineSrcTime = computeSourceTime(clip, localTime)
      const videoEl = isLiveVideo ? (el as HTMLVideoElement) : null
      const sampleSrcTime =
        videoEl &&
        !videoEl.seeking &&
        Number.isFinite(videoEl.currentTime) &&
        Math.abs(videoEl.currentTime - timelineSrcTime) <= 0.75
          ? videoEl.currentTime
          : timelineSrcTime
      const stabXform = stabEnabled
        ? stabTraj
          ? evaluateStabilizeTrajectoryAt(stabTraj, sampleSrcTime)
          : { dx: 0, dy: 0, da: 0, ds: clip.stabilizeConfig?.cropScale || 1 }
        : null

      ctx.save()
      if (stabXform) {
        ctx.beginPath()
        ctx.rect(-drawW / 2, -drawH / 2, drawW, drawH)
        ctx.clip()
        ctx.translate(stabXform.dx * drawW, stabXform.dy * drawH)
        ctx.rotate(stabXform.da)
        ctx.scale(stabXform.ds, stabXform.ds)
      }

      const compareOriginal = Boolean(renderOptions?.compareBeforeClipId && renderOptions.compareBeforeClipId === clip.id)
      const applyBeauty = !compareOriginal && hasAnyBeautyEffect(clip)
      const applyQuality = Boolean(clip.videoQuality?.enabled)
      const applyAiRemove = Boolean(clip.aiRemove?.enabled && clip.aiRemove.regions.length > 0)
      const applyAiRemix = Boolean(clip.aiRemix && clip.aiRemix.style !== 'none' && clip.aiRemix.intensity > 0)
      const needsPixelPipeline =
        applyBeauty || applyQuality || applyAiRemove || applyAiRemix || clip.chromaKey.enabled || clip.smartCutout

      const drawExpandedBackdrop = () => {
        if (!clip.aiExpand?.enabled || clip.aiExpand.amount <= 0) return { innerScale: 1 }
        const amt = Math.max(0, Math.min(45, clip.aiExpand.amount)) / 100
        const innerScale = 1 - amt
        ctx.save()
        if (clip.aiExpand.mode === 'mirror') {
          ctx.scale(-1.08, 1.08)
          ctx.filter = 'blur(8px) brightness(0.92)'
        } else {
          ctx.scale(1.12, 1.12)
          ctx.filter = 'blur(18px) brightness(0.86)'
        }
        ctx.drawImage(el, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH)
        ctx.restore()
        return { innerScale }
      }

      const drawReplacementBgIfKeyed = () => {
        if (!clip.chromaKey.enabled && !clip.smartCutout) return
        const cbg = clip.changeBg
        if (!cbg || cbg.mode === 'none') return
        ctx.save()
        if (cbg.mode === 'color') {
          ctx.fillStyle = cbg.color || '#0f172a'
          ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH)
        } else if (cbg.mode === 'blur') {
          ctx.filter = `blur(${Math.max(4, Math.round((cbg.blurAmount || 45) * 0.3))}px)`
          ctx.drawImage(el, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH)
        } else if (cbg.mode === 'image' && cbg.imageSrc) {
          const bgImg = cache.images.get(cbg.imageSrc)
          if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
            ctx.drawImage(bgImg, -drawW / 2, -drawH / 2, drawW, drawH)
          } else {
            ctx.fillStyle = cbg.color || '#0f172a'
            ctx.fillRect(-drawW / 2, -drawH / 2, drawW, drawH)
          }
        }
        ctx.restore()
      }

      const { innerScale } = drawExpandedBackdrop()
      if (innerScale !== 1) {
        ctx.save()
        ctx.scale(innerScale, innerScale)
      }

      drawReplacementBgIfKeyed()

      const drawWithMotionBlur = (drawSource: CanvasImageSource, isFullCanvas: boolean) => {
        const mb = clip.motionBlur
        if (!mb?.enabled || mb.blur <= 0) {
          if (isFullCanvas) {
            ctx.drawImage(drawSource, -drawW / 2, -drawH / 2, drawW, drawH)
          } else {
            ctx.drawImage(drawSource, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH)
          }
          return
        }
        const shiftPx = (mb.blur / 100) * drawW * 0.032
        const trailAlpha = Math.max(0.08, Math.min(0.45, (mb.blend / 100) * 0.42))
        const dirSign = mb.direction === 'backward' ? -1 : 1
        const offsets = mb.direction === 'both' ? [-shiftPx, shiftPx] : [dirSign * shiftPx * 0.5, dirSign * shiftPx]
        const prevAlpha = ctx.globalAlpha
        for (const ox of offsets) {
          ctx.globalAlpha = prevAlpha * trailAlpha
          if (isFullCanvas) {
            ctx.drawImage(drawSource, -drawW / 2 + ox, -drawH / 2, drawW, drawH)
          } else {
            ctx.drawImage(drawSource, sx, sy, sw, sh, -drawW / 2 + ox, -drawH / 2, drawW, drawH)
          }
        }
        ctx.globalAlpha = prevAlpha
        if (isFullCanvas) {
          ctx.drawImage(drawSource, -drawW / 2, -drawH / 2, drawW, drawH)
        } else {
          ctx.drawImage(drawSource, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH)
        }
      }

      if (needsPixelPipeline) {
        const maxDim = renderOptions?.isExport ? 720 : 540
        const aspectRatio = drawW / Math.max(1, drawH)
        let kw = Math.max(16, Math.round(drawW))
        let kh = Math.max(16, Math.round(drawH))
        if (kw > maxDim || kh > maxDim) {
          if (kw >= kh) {
            kw = maxDim
            kh = Math.max(16, Math.round(maxDim / Math.max(0.1, aspectRatio)))
          } else {
            kh = maxDim
            kw = Math.max(16, Math.round(maxDim * aspectRatio))
          }
        }

        const isAnimatedFace = Boolean(clip.lipSync?.enabled && clip.lipSync.intensity > 0)
        const staticCacheKey =
          clip.kind === 'image' && !isAnimatedFace
            ? `${getCanonicalMediaKey(clip)}::${kw}x${kh}::${sx.toFixed(1)},${sy.toFixed(1)},${sw.toFixed(1)},${sh.toFixed(1)}::${
                clip.chromaKey.enabled ? `${clip.chromaKey.color}_${clip.chromaKey.similarity}_${clip.chromaKey.smoothness}_${clip.chromaKey.spill}` : ''
              }::${clip.smartCutout ? 1 : 0}::${applyBeauty ? getBeautySignature(clip) : 'orig'}::${
                applyQuality ? JSON.stringify(clip.videoQuality) : ''
              }::${applyAiRemove ? JSON.stringify(clip.aiRemove) : ''}::${
                applyAiRemix ? JSON.stringify(clip.aiRemix) : ''
              }`
            : null

        const cachedCanvas = staticCacheKey ? processedImageCache.get(staticCacheKey) : undefined
        if (cachedCanvas) {
          drawWithMotionBlur(cachedCanvas, true)
        } else {
          const [off, octx] = getOffscreen(kw, kh)
          octx.clearRect(0, 0, kw, kh)
          octx.drawImage(el, sx, sy, sw, sh, 0, 0, kw, kh)
          const imgData = octx.getImageData(0, 0, kw, kh)

          if (applyAiRemove && clip.aiRemove) {
            applyAiRemoveToImageData(imgData, kw, kh, clip.aiRemove.regions)
          }
          if (applyQuality && clip.videoQuality) {
            applyVideoQualityToImageData(
              imgData,
              kw,
              kh,
              clip.videoQuality.level,
              clip.videoQuality.sharpen,
              clip.videoQuality.denoise
            )
          }
          if (applyBeauty) {
            const frameBucket = clip.kind === 'video' ? Math.floor(computeSourceTime(clip, localTime) * 10) : 0
            processBeautyImageData(imgData, kw, kh, clip, frameBucket, localTime)
          }
          if (applyAiRemix && clip.aiRemix) {
            applyAiRemixToImageData(imgData, kw, kh, clip.aiRemix.style, clip.aiRemix.intensity)
          }
          if (clip.chromaKey.enabled) {
            applyChromaKeyToImageData(
              imgData,
              clip.chromaKey.color,
              clip.chromaKey.similarity,
              clip.chromaKey.smoothness,
              clip.chromaKey.spill
            )
          }
          if (clip.smartCutout) {
            applySmartCutoutToImageData(imgData, kw, kh)
          }
          octx.putImageData(imgData, 0, 0)

          if (staticCacheKey && typeof document !== 'undefined') {
            if (processedImageCache.size >= MAX_PROCESSED_IMAGE_CACHE) {
              const oldest = processedImageCache.keys().next().value
              if (oldest) processedImageCache.delete(oldest)
            }
            const snapCanvas = document.createElement('canvas')
            snapCanvas.width = kw
            snapCanvas.height = kh
            snapCanvas.getContext('2d')?.drawImage(off, 0, 0)
            processedImageCache.set(staticCacheKey, snapCanvas)
          }

          drawWithMotionBlur(off, true)
        }
      } else {
        drawWithMotionBlur(el, false)
      }

      drawRelightOverlay(ctx, clip.relight, drawW, drawH)

      if (innerScale !== 1) {
        ctx.restore()
      }

      ctx.restore()
    }
  }

  // Per-clip Fade / Grain / Vignette / Concat Effects overlays
  drawAdjustOverlays(ctx, clip.adjustments, width, height, time)

  if (allEffects.some((id) => id.includes('vhs') || id.includes('crt') || id.includes('scan'))) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)'
    for (let y = -height / 2; y < height / 2; y += 6) {
      ctx.fillRect(-width / 2, y, width, 2)
    }
  }

  if (allEffects.some((id) => id.includes('glitch') || id.includes('chromatic') || id.includes('rgb'))) {
    ctx.fillStyle = 'rgba(0, 255, 255, 0.14)'
    const sliceY = ((time * 180) % height) - height / 2
    ctx.fillRect(-width / 2, sliceY, width, 18)
    ctx.fillStyle = 'rgba(255, 0, 128, 0.14)'
    ctx.fillRect(-width / 2, -sliceY, width, 12)
  }

  if (allEffects.some((id) => id.includes('light-leak') || id.includes('corona') || id.includes('warm') || id.includes('lens'))) {
    const leak = ctx.createRadialGradient(-width * 0.35, -height * 0.3, 10, -width * 0.35, -height * 0.3, width * 0.55)
    leak.addColorStop(0, 'rgba(251, 146, 60, 0.35)')
    leak.addColorStop(1, 'rgba(251, 146, 60, 0)')
    ctx.fillStyle = leak
    ctx.fillRect(-width / 2, -height / 2, width, height)
  }

  if (allEffects.some((id) => id.includes('letterbox') || id.includes('cinema'))) {
    ctx.fillStyle = '#000000'
    const barH = height * 0.11
    ctx.fillRect(-width / 2, -height / 2, width, barH)
    ctx.fillRect(-width / 2, height / 2 - barH, width, barH)
  }

  if (allEffects.some((id) => id.includes('strobe') || id.includes('flash'))) {
    if (Math.sin(time * 24) > 0.75) {
      ctx.fillStyle = 'rgba(255,255,255,0.28)'
      ctx.fillRect(-width / 2, -height / 2, width, height)
    }
  }

  if (transFlash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${transFlash.toFixed(2)})`
    ctx.fillRect(-width / 2, -height / 2, width, height)
  }

  // Selection Bounding Box + 4 Corner Handles + Bottom Rotation Stem Handle
  if (selectedClipId && clip.id === selectedClipId) {
    ctx.filter = 'none'
    const invScale = 1 / Math.max(0.2, Math.abs(scale))
    const lw = Math.max(2, width / 520) * invScale
    ctx.strokeStyle = '#00C4CC'
    ctx.lineWidth = lw
    ctx.strokeRect(geom.boxLeft, geom.boxTop, geom.boxW, geom.boxH)

    const handles = getClipTransformHandles(geom, width)
    const rotHandle = handles.find((h) => h.id === 'rotate')!
    const bottomMidX = geom.boxLeft + geom.boxW / 2
    const bottomY = geom.boxTop + geom.boxH

    // Rotation stem line (below image)
    ctx.beginPath()
    ctx.moveTo(bottomMidX, bottomY)
    ctx.lineTo(rotHandle.lx, rotHandle.ly)
    ctx.stroke()

    const hSize = Math.max(12, width / 96) * invScale
    for (const h of handles) {
      if (h.id === 'rotate') {
        ctx.beginPath()
        ctx.arc(h.lx, h.ly, hSize * 0.68, 0, Math.PI * 2)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
        ctx.strokeStyle = '#00C4CC'
        ctx.lineWidth = lw
        ctx.stroke()
      } else {
        ctx.beginPath()
        ctx.arc(h.lx, h.ly, hSize * 0.48, 0, Math.PI * 2)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
        ctx.strokeStyle = '#00C4CC'
        ctx.lineWidth = lw
        ctx.stroke()
      }
    }
  }

  ctx.restore()
}

export function renderProjectFrame(
  ctx: CanvasRenderingContext2D,
  project: Project,
  time: number,
  cache: MediaElementCache,
  selectedClipId?: string | null,
  snapGuides?: { xCenter?: boolean; yCenter?: boolean },
  renderOptions?: RenderFrameOptions
) {
  const { width, height } = project
  ctx.save()
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = project.canvasBgColor || '#05060a'
  ctx.fillRect(0, 0, width, height)

  // Optional Blur Canvas Fill from first active visual clip
  if (project.canvasBgMode === 'blur') {
    const firstVisual = project.tracks
      .filter((tr) => !tr.hidden && (tr.type === 'video' || tr.type === 'overlay'))
      .flatMap((tr) => tr.clips)
      .find((c) => (c.kind === 'video' || c.kind === 'image') && c.src && time >= c.start && time <= c.start + c.duration)
    if (firstVisual?.src) {
      const el = firstVisual.kind === 'video' ? cache.videos.get(firstVisual.src) : cache.images.get(firstVisual.src)
      const ready =
        firstVisual.kind === 'video'
          ? el && (el as HTMLVideoElement).readyState >= 2
          : el && (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0
      if (el && ready) {
        const srcW = firstVisual.kind === 'video' ? (el as HTMLVideoElement).videoWidth : (el as HTMLImageElement).naturalWidth
        const srcH = firstVisual.kind === 'video' ? (el as HTMLVideoElement).videoHeight : (el as HTMLImageElement).naturalHeight
        const cover = Math.max(width / Math.max(1, srcW), height / Math.max(1, srcH))
        const dw = srcW * cover
        const dh = srcH * cover
        ctx.save()
        ctx.filter = 'blur(32px) brightness(0.65)'
        ctx.drawImage(el, (width - dw) / 2, (height - dh) / 2, dw, dh)
        ctx.restore()
      }
    }
  }

  // Track rendering order: video -> overlay -> adjustment -> effect -> sticker -> text
  const renderOrder: Track['type'][] = ['video', 'overlay', 'adjustment', 'effect', 'sticker', 'text']
  const sortedTracks = [...project.tracks]
    .filter((tr) => !tr.hidden && tr.type !== 'audio')
    .sort((a, b) => renderOrder.indexOf(a.type) - renderOrder.indexOf(b.type))

  // Collect global effect overlays & adjustment clips
  let globalExtraFilter = ''
  const activeEffectOverlays: string[] = []
  const activeAdjustmentClips: Clip[] = []
  for (const tr of sortedTracks) {
    if (tr.type !== 'effect' && tr.type !== 'adjustment') continue
    for (const clip of tr.clips) {
      if (time >= clip.start && time <= clip.start + clip.duration) {
        if (clip.kind === 'adjustment') {
          activeAdjustmentClips.push(clip)
        } else {
          if (clip.filterId) globalExtraFilter += ' ' + getFilterCss(clip.filterId, clip.filterIntensity)
          for (const ef of clip.effects) activeEffectOverlays.push(ef.effectId)
        }
      }
    }
  }

  // In mock canvas environments without ctx.canvas, fold active adjustment filters into underneath layers
  let headlessAdjustmentFallbackFilter = ''
  if (!ctx.canvas && activeAdjustmentClips.length > 0) {
    headlessAdjustmentFallbackFilter = activeAdjustmentClips
      .map((adjClip) => {
        const lt = Math.max(0, time - adjClip.start)
        const kb = evaluateKeyframeProperty(adjClip.keyframes, 'brightness', lt, adjClip.adjustments.brightness)
        const kc = evaluateKeyframeProperty(adjClip.keyframes, 'contrast', lt, adjClip.adjustments.contrast)
        const ks = evaluateKeyframeProperty(adjClip.keyframes, 'saturation', lt, adjClip.adjustments.saturation)
        const css = buildCssFilter(adjClip.adjustments, adjClip.filterId, adjClip.filterIntensity, kb, kc, ks)
        return css === 'none' ? '' : css
      })
      .filter(Boolean)
      .join(' ')
  }

  for (const track of sortedTracks) {
    if (track.type === 'effect' || track.type === 'adjustment') {
      // Apply active adjustment clips onto already-rendered layers below
      for (const adjClip of track.clips) {
        if (adjClip.kind !== 'adjustment') continue
        if (time < adjClip.start || time > adjClip.start + adjClip.duration) continue
        const lt = Math.max(0, time - adjClip.start)
        const kb = evaluateKeyframeProperty(adjClip.keyframes, 'brightness', lt, adjClip.adjustments.brightness)
        const kc = evaluateKeyframeProperty(adjClip.keyframes, 'contrast', lt, adjClip.adjustments.contrast)
        const ks = evaluateKeyframeProperty(adjClip.keyframes, 'saturation', lt, adjClip.adjustments.saturation)
        const adjCss = buildCssFilter(adjClip.adjustments, adjClip.filterId, adjClip.filterIntensity, kb, kc, ks)

        if (ctx.canvas && typeof document !== 'undefined' && adjCss !== 'none') {
          const [off, octx] = getOffscreen(width, height)
          octx.clearRect(0, 0, width, height)
          octx.drawImage(ctx.canvas, 0, 0, width, height)
          ctx.save()
          ctx.clearRect(0, 0, width, height)
          ctx.filter = adjCss
          ctx.drawImage(off, 0, 0, width, height)
          ctx.restore()
        }

        ctx.save()
        ctx.translate(width / 2, height / 2)
        drawAdjustOverlays(ctx, adjClip.adjustments, width, height, time)
        ctx.restore()
      }
      continue
    }

    const junctionList: TimelineTransition[] = (project.transitions || []).filter((t) => t.trackId === track.id)
    const combinedGlobal = [globalExtraFilter.trim(), headlessAdjustmentFallbackFilter].filter(Boolean).join(' ')

    const renderedClipIds = new Set<string>()
    for (const trans of junctionList) {
      const leftClip = track.clips.find((c) => c.id === trans.leftClipId)
      const rightClip = track.clips.find((c) => c.id === trans.rightClipId)
      if (!leftClip || !rightClip || trans.duration <= 0) continue
      const boundary = rightClip.start
      const half = trans.duration / 2
      if (time >= boundary - half && time < boundary + half) {
        const p = Math.max(0, Math.min(1, (time - (boundary - half)) / trans.duration))
        const tid = trans.transitionId.toLowerCase()
        let leftOverride: JunctionTransitionOverride = { alphaMul: 1 - p, dx: 0, scaleMul: 1, flash: 0 }
        let rightOverride: JunctionTransitionOverride = { alphaMul: p, dx: 0, scaleMul: 1, flash: 0 }
        if (tid.includes('flash')) {
          const flash = 1 - Math.abs(p - 0.5) * 2
          leftOverride = { alphaMul: p < 0.5 ? 1 : 0, dx: 0, scaleMul: 1, flash }
          rightOverride = { alphaMul: p >= 0.5 ? 1 : 0, dx: 0, scaleMul: 1, flash }
        } else if (tid.includes('whip-left')) {
          leftOverride = { alphaMul: 1, dx: -p * width, scaleMul: 1, flash: 0 }
          rightOverride = { alphaMul: 1, dx: (1 - p) * width, scaleMul: 1, flash: 0 }
        } else if (tid.includes('whip-right')) {
          leftOverride = { alphaMul: 1, dx: p * width, scaleMul: 1, flash: 0 }
          rightOverride = { alphaMul: 1, dx: -(1 - p) * width, scaleMul: 1, flash: 0 }
        } else if (tid.includes('zoom')) {
          leftOverride = { alphaMul: 1 - p, dx: 0, scaleMul: 1 + p * 0.45, flash: 0 }
          rightOverride = { alphaMul: p, dx: 0, scaleMul: 1.45 - p * 0.45, flash: 0 }
        }
        renderVisualClip(ctx, leftClip, project, time, cache, selectedClipId, activeEffectOverlays, combinedGlobal, leftOverride, renderOptions)
        renderVisualClip(ctx, rightClip, project, time, cache, selectedClipId, activeEffectOverlays, combinedGlobal, rightOverride, renderOptions)
        renderedClipIds.add(leftClip.id)
        renderedClipIds.add(rightClip.id)
      }
    }

    for (const clip of track.clips) {
      if (renderedClipIds.has(clip.id)) continue
      if (!clipContainsTime(clip.start, clip.duration, time)) continue
      if (clip.kind === 'adjustment') continue
      renderVisualClip(ctx, clip, project, time, cache, selectedClipId, activeEffectOverlays, combinedGlobal, undefined, renderOptions)
    }
  }

  // Magnetic Center Snap Guide Lines
  if (snapGuides?.xCenter || snapGuides?.yCenter) {
    ctx.save()
    ctx.strokeStyle = '#00E5FF'
    ctx.lineWidth = Math.max(1.5, width / 640)
    ctx.setLineDash([8, 6])
    if (snapGuides.xCenter) {
      ctx.beginPath()
      ctx.moveTo(width / 2, 0)
      ctx.lineTo(width / 2, height)
      ctx.stroke()
    }
    if (snapGuides.yCenter) {
      ctx.beginPath()
      ctx.moveTo(0, height / 2)
      ctx.lineTo(width, height / 2)
      ctx.stroke()
    }
    ctx.restore()
  }

  ctx.restore()
}

export async function prewarmVisualProcessors(
  project: Project,
  cache: MediaElementCache
): Promise<void> {
  await prewarmStabilizeForProject(project, cache)
  if (typeof document !== 'undefined') {
    try {
      const tmp = document.createElement('canvas')
      tmp.width = Math.max(16, project.width)
      tmp.height = Math.max(16, project.height)
      const ctx = tmp.getContext('2d')
      if (ctx) {
        for (const tr of project.tracks) {
          if (tr.hidden || tr.type === 'audio') continue
          for (const clip of tr.clips) {
            if (clip.kind === 'image' && clip.src && hasAnyBeautyEffect(clip)) {
              const img = cache.images.get(clip.src)
              if (img && img.complete && img.naturalWidth > 0) {
                renderVisualClip(ctx, clip, project, clip.start, cache, null, [], '', undefined, { isExport: true })
              }
            }
          }
        }
      }
    } catch {
      // ignore in mock/headless test environments
    }
  }
}
