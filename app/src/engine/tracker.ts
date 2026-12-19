import type { Clip, Keyframe, Project } from '../types/editor'
import { computeSourceTime, type MediaElementCache } from './compositor'

export interface LumaFrame {
  time: number
  width: number
  height: number
  luma: Float32Array
}

export function rgbaToLuma(rgba: Uint8ClampedArray, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height)
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]
  }
  return out
}

export function trackPatchAcrossFrames(
  frames: LumaFrame[],
  initXNorm = 0,
  initYNorm = 0,
  boxSizePx = 16,
  searchRadiusPx = 28
): { time: number; x: number; y: number }[] {
  if (frames.length === 0) return []
  const first = frames[0]
  const w = first.width
  const h = first.height
  if (w < 8 || h < 8) return []

  const halfBox = Math.max(3, Math.floor(boxSizePx / 2))
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

  let curPx = clamp(Math.round((initXNorm / 100 + 1) * 0.5 * (w - 1)), halfBox, w - 1 - halfBox)
  let curPy = clamp(Math.round((initYNorm / 100 + 1) * 0.5 * (h - 1)), halfBox, h - 1 - halfBox)

  // Extract initial reference patch and mean
  const patchW = halfBox * 2 + 1
  const patchLen = patchW * patchW
  const refPatch = new Float32Array(patchLen)
  let refMean = 0
  for (let dy = -halfBox; dy <= halfBox; dy++) {
    for (let dx = -halfBox; dx <= halfBox; dx++) {
      const val = first.luma[(curPy + dy) * w + (curPx + dx)]
      refPatch[(dy + halfBox) * patchW + (dx + halfBox)] = val
      refMean += val
    }
  }
  refMean /= patchLen
  let refVar = 0
  for (let i = 0; i < patchLen; i++) {
    refPatch[i] -= refMean
    refVar += refPatch[i] * refPatch[i]
  }

  const results: { time: number; x: number; y: number }[] = [
    {
      time: Number(first.time.toFixed(3)),
      x: Math.round(((curPx / Math.max(1, w - 1)) * 2 - 1) * 100),
      y: Math.round(((curPy / Math.max(1, h - 1)) * 2 - 1) * 100),
    },
  ]

  for (let fIdx = 1; fIdx < frames.length; fIdx++) {
    const fr = frames[fIdx]
    if (fr.width !== w || fr.height !== h) continue

    const minX = clamp(curPx - searchRadiusPx, halfBox, w - 1 - halfBox)
    const maxX = clamp(curPx + searchRadiusPx, halfBox, w - 1 - halfBox)
    const minY = clamp(curPy - searchRadiusPx, halfBox, h - 1 - halfBox)
    const maxY = clamp(curPy + searchRadiusPx, halfBox, h - 1 - halfBox)

    let bestScore = -Infinity
    let bestX = curPx
    let bestY = curPy

    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        let mean = 0
        for (let dy = -halfBox; dy <= halfBox; dy++) {
          const row = (cy + dy) * w
          for (let dx = -halfBox; dx <= halfBox; dx++) {
            mean += fr.luma[row + cx + dx]
          }
        }
        mean /= patchLen

        let dot = 0
        let candVar = 0
        for (let dy = -halfBox; dy <= halfBox; dy++) {
          const row = (cy + dy) * w
          const pRow = (dy + halfBox) * patchW
          for (let dx = -halfBox; dx <= halfBox; dx++) {
            const d = fr.luma[row + cx + dx] - mean
            dot += d * refPatch[pRow + dx + halfBox]
            candVar += d * d
          }
        }

        let score: number
        if (refVar < 1e-3 && candVar < 1e-3) {
          // Flat region fallback: prefer minimal displacement
          const dist = Math.hypot(cx - curPx, cy - curPy)
          score = -dist * 0.01
        } else {
          const denom = Math.sqrt(Math.max(1e-6, refVar * candVar))
          score = dot / denom
        }

        if (score > bestScore) {
          bestScore = score
          bestX = cx
          bestY = cy
        }
      }
    }

    curPx = bestX
    curPy = bestY
    results.push({
      time: Number(fr.time.toFixed(3)),
      x: Math.round(((curPx / Math.max(1, w - 1)) * 2 - 1) * 100),
      y: Math.round(((curPy / Math.max(1, h - 1)) * 2 - 1) * 100),
    })
  }

  return results
}

export function trackPointsToKeyframes(
  clipId: string,
  points: { time: number; x: number; y: number }[]
): Keyframe[] {
  const out: Keyframe[] = []
  points.forEach((pt, idx) => {
    out.push({
      id: `trk-${clipId}-x-${idx}-${Date.now()}`,
      time: pt.time,
      property: 'x',
      value: pt.x,
      easing: 'linear',
    })
    out.push({
      id: `trk-${clipId}-y-${idx}-${Date.now()}`,
      time: pt.time,
      property: 'y',
      value: pt.y,
      easing: 'linear',
    })
  })
  return out
}

async function seekVideo(video: HTMLVideoElement, t: number): Promise<void> {
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : t
  const target = Math.max(0, Math.min(dur, t))
  if (Math.abs(video.currentTime - target) < 0.02 && video.readyState >= 2) return
  await new Promise<void>((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      video.removeEventListener('seeked', finish)
      resolve()
    }
    video.addEventListener('seeked', finish, { once: true })
    setTimeout(finish, 180)
    try {
      video.currentTime = target
    } catch {
      finish()
    }
  })
}

export async function trackClipMotion(
  clip: Clip,
  project: Project,
  mediaCache: MediaElementCache,
  options: { targetX?: number; targetY?: number; boxSize?: number; sampleCount?: number } = {}
): Promise<Keyframe[]> {
  const targetX = options.targetX ?? clip.x
  const targetY = options.targetY ?? clip.y
  const sampleCount = Math.max(3, Math.min(24, options.sampleCount ?? 10))
  const tw = 160
  const th = Math.max(90, Math.round((project.height / Math.max(1, project.width)) * tw))

  const frames: LumaFrame[] = []
  const videoEl = clip.kind === 'video' && clip.src ? mediaCache.videos.get(clip.src) : undefined

  if (typeof document !== 'undefined' && videoEl && videoEl.readyState >= 2) {
    const canvas = document.createElement('canvas')
    canvas.width = tw
    canvas.height = th
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      for (let i = 0; i < sampleCount; i++) {
        const localT = (i / Math.max(1, sampleCount - 1)) * clip.duration
        await seekVideo(videoEl, computeSourceTime(clip, localT))
        ctx.clearRect(0, 0, tw, th)
        ctx.drawImage(videoEl, 0, 0, tw, th)
        const img = ctx.getImageData(0, 0, tw, th)
        frames.push({ time: localT, width: tw, height: th, luma: rgbaToLuma(img.data, tw, th) })
      }
    }
  }

  if (frames.length >= 2) {
    const tracked = trackPatchAcrossFrames(frames, targetX, targetY, options.boxSize ?? 16, 26)
    // Convert absolute patch position relative to initial anchor into clip x/y deltas
    const base = tracked[0]
    const shifted = tracked.map((pt) => ({
      time: pt.time,
      x: Math.max(-200, Math.min(200, Math.round(clip.x + (pt.x - base.x)))),
      y: Math.max(-200, Math.min(200, Math.round(clip.y + (pt.y - base.y)))),
    }))
    return trackPointsToKeyframes(clip.id, shifted)
  }

  // Fallback for static images / text / headless environments without video stream:
  // Generate smooth keyframe anchors at current position so user can fine-tune or animate
  const step = clip.duration / 4
  const fallbackPts = Array.from({ length: 5 }, (_, i) => ({
    time: Number((i * step).toFixed(3)),
    x: clip.x,
    y: clip.y,
  }))
  return trackPointsToKeyframes(clip.id, fallbackPts)
}
