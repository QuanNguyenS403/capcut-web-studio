import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSaveIdbCacheEntry, mockLoadIdbCacheEntry } = vi.hoisted(() => ({
  mockSaveIdbCacheEntry: vi.fn(async () => undefined),
  mockLoadIdbCacheEntry: vi.fn(async () => null),
}))

vi.mock('./db', async () => {
  const actual = await vi.importActual<typeof import('./db')>('./db')
  return {
    ...actual,
    saveIdbCacheEntry: mockSaveIdbCacheEntry,
    loadIdbCacheEntry: mockLoadIdbCacheEntry,
  }
})

import { createBlankProject } from './projectUtils'
import { createDefaultClip } from '../types/editor'
import { createMediaCache } from './compositor'
import { rgbaToLuma, type LumaFrame } from './tracker'
import {
  STABILIZE_MAX_SAMPLES,
  STABILIZE_OPEN_TIMEOUT_MS,
  STABILIZE_TARGET_FPS,
  analyzeClipStabilize,
  analyzeLumaFramesStabilize,
  clearStabilizeMemoryCache,
  computeStabilizeSampleCount,
  computeStabilizeSmoothRadius,
  estimatePairwiseMotion,
  getCachedStabilizeTrajectory,
  smoothRelativeMotionToTrajectory,
} from './stabilizer'

function makeTexturedFrame(w: number, h: number, shiftX: number, shiftY: number, time: number): LumaFrame {
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tx = Math.round(x - shiftX)
      const ty = Math.round(y - shiftY)
      const wave =
        Math.sin(tx * 0.23 + ty * 0.11) * 55 +
        Math.cos(tx * 0.09 - ty * 0.27) * 45 +
        ((Math.floor(tx / 7) + Math.floor(ty / 9)) % 2 === 0 ? 50 : -50)
      const val = Math.max(0, Math.min(255, Math.round(128 + wave)))
      const p = (y * w + x) * 4
      rgba[p] = val
      rgba[p + 1] = val
      rgba[p + 2] = val
      rgba[p + 3] = 255
    }
  }
  return { time, width: w, height: h, luma: rgbaToLuma(rgba, w, h) }
}

describe('Stabilizer Robustness & Long-Video Scaling', () => {
  beforeEach(() => {
    clearStabilizeMemoryCache()
    mockSaveIdbCacheEntry.mockClear()
    mockLoadIdbCacheEntry.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('uses 5000ms open timeout, 18fps target capped at 900 samples, and scales smooth radius by sampleFps', () => {
    expect(STABILIZE_OPEN_TIMEOUT_MS).toBe(5000)
    expect(STABILIZE_TARGET_FPS).toBe(18)
    expect(STABILIZE_MAX_SAMPLES).toBe(900)

    expect(computeStabilizeSampleCount(0.5)).toBe(9)
    expect(computeStabilizeSampleCount(5)).toBe(90)
    expect(computeStabilizeSampleCount(80)).toBe(900)
    expect(computeStabilizeSampleCount(600)).toBe(900)

    // 5s video (~18 fps) vs 10m video (900 / 600 = 1.5 fps)
    const rMin6 = computeStabilizeSmoothRadius('minimal', 6)
    const rRec6 = computeStabilizeSmoothRadius('recommended', 6)
    const rMax6 = computeStabilizeSmoothRadius('most_stable', 6)
    expect(rMin6).toBeCloseTo(3, 2)
    expect(rRec6).toBeCloseTo(6, 2)
    expect(rMax6).toBeCloseTo(11.1, 2)

    const rMinLong = computeStabilizeSmoothRadius('minimal', 1.5)
    const rRecLong = computeStabilizeSmoothRadius('recommended', 1.5)
    const rMaxLong = computeStabilizeSmoothRadius('most_stable', 1.5)
    expect(rMinLong).toBeGreaterThanOrEqual(2)
    expect(rMinLong).toBeLessThan(rRecLong)
    expect(rRecLong).toBeLessThan(rMaxLong)
    expect(rMaxLong).toBeLessThan(rMax6)
  })

  it('smooths 10-minute (600s, 900-sample) shake consistently without inverting or amplifying motion', () => {
    const w = 96
    const h = 54
    const n = 900
    const frames: LumaFrame[] = []
    const origX: number[] = []
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * 600
      // Slow constant pan (0.04 px/sample) + high-frequency hand jitter (±3 px)
      const panX = i * 0.04
      const jitterX = (i % 2 === 0 ? 1 : -1) * 3
      const jitterY = (i % 3 === 0 ? 2 : -1)
      origX.push((panX + jitterX) / w)
      frames.push(makeTexturedFrame(w, h, panX + jitterX, jitterY, t))
    }

    const minTraj = analyzeLumaFramesStabilize(frames, 'minimal', 'long-10m-min')
    const recTraj = analyzeLumaFramesStabilize(frames, 'recommended', 'long-10m-rec')
    const maxTraj = analyzeLumaFramesStabilize(frames, 'most_stable', 'long-10m-max')

    expect(recTraj.times.length).toBe(900)
    expect(recTraj.sourceStart).toBe(0)
    expect(recTraj.sourceEnd).toBe(600)
    expect(recTraj.cropScale).toBeGreaterThan(1.07)
    expect(recTraj.cropScale).toBeLessThanOrEqual(1.6)

    // Verify high-frequency jitter residual (second difference) strictly decreases (never amplifies shake!)
    const accelRms = (arr: number[]) => {
      let sum = 0
      for (let i = 1; i < arr.length - 1; i++) {
        const d2 = arr[i + 1] - 2 * arr[i] + arr[i - 1]
        sum += d2 * d2
      }
      return Math.sqrt(sum / Math.max(1, arr.length - 2))
    }
    const rawRms = accelRms(origX)
    const minResidual = origX.map((x, i) => x + minTraj.dx[i])
    const recResidual = origX.map((x, i) => x + recTraj.dx[i])
    const maxResidual = origX.map((x, i) => x + maxTraj.dx[i])

    expect(accelRms(minResidual)).toBeLessThan(rawRms * 0.5)
    expect(accelRms(recResidual)).toBeLessThan(rawRms * 0.3)
    expect(accelRms(maxResidual)).toBeLessThan(rawRms * 0.2)
  })

  it('never injects jitter on static/flickering footage, moving foreground subjects, smooth pans, or scene cuts', () => {
    const w = 128
    const h = 72
    const makeStaticFlicker = (gain: number, t: number): LumaFrame => {
      const luma = new Float32Array(w * h)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const tex = ((Math.floor(x / 6) + Math.floor(y / 6)) % 2 === 0 ? 185 : 55) + ((x * 5 + y * 3) % 18)
          luma[y * w + x] = Math.max(0, Math.min(255, tex + gain))
        }
      }
      return { time: t, width: w, height: h, luma }
    }

    // 1. Auto-exposure brightness flicker (+-14 luma) with zero camera motion
    const staticFrames = Array.from({ length: 12 }, (_, i) => makeStaticFlicker(i % 2 === 0 ? 14 : -14, i * 0.055))
    const staticTraj = analyzeLumaFramesStabilize(staticFrames, 'most_stable', 'static-flicker')
    expect(Math.max(...staticTraj.dx.map(Math.abs))).toBeLessThan(0.002)
    expect(Math.max(...staticTraj.dy.map(Math.abs))).toBeLessThan(0.002)
    expect(Math.max(...staticTraj.da.map(Math.abs))).toBeLessThan(0.002)

    // 2. Smooth constant pan has ~zero start/end boundary whip
    const panFrames = Array.from({ length: 24 }, (_, i) => makeTexturedFrame(w, h, i * 1.1, i * 0.4, i * 0.055))
    const panTraj = analyzeLumaFramesStabilize(panFrames, 'recommended', 'smooth-pan')
    expect(Math.abs(panTraj.dx[0])).toBeLessThan(0.005)
    expect(Math.abs(panTraj.dx[panTraj.dx.length - 1])).toBeLessThan(0.005)
    expect(Math.max(...panTraj.dx.map(Math.abs))).toBeLessThan(0.008)

    // 3. Moving foreground subject on static background is rejected by Huber-IRLS
    const makeBgWithForeground = (fgShiftX: number, fgShiftY: number, t: number): LumaFrame => {
      const f = makeTexturedFrame(w, h, 0, 0, t)
      const x0 = Math.round(w * 0.4 + fgShiftX)
      const y0 = Math.round(h * 0.35 + fgShiftY)
      for (let y = Math.max(0, y0); y < Math.min(h, y0 + 18); y++) {
        for (let x = Math.max(0, x0); x < Math.min(w, x0 + 22); x++) {
          f.luma[y * w + x] = ((x + y) % 4 < 2 ? 235 : 25)
        }
      }
      return f
    }
    const motion = estimatePairwiseMotion(makeBgWithForeground(0, 0, 0), makeBgWithForeground(7, 4, 0.05))
    expect(Math.abs(motion.dxPx)).toBeLessThan(0.6)
    expect(Math.abs(motion.dyPx)).toBeLessThan(0.6)
    expect(Math.abs(motion.daRad)).toBeLessThan(0.008)

    // 4. Scene cut blocks smoothing from bleeding across cuts
    const cutTraj = smoothRelativeMotionToTrajectory(
      {
        key: 'cut-guard',
        times: [0, 0.1, 0.2, 0.3, 0.4, 0.5],
        relX: [0, 0, 0, 0.09, 0, 0],
        relY: [0, 0, 0, 0, 0, 0],
        relA: [0, 0, 0, 0, 0, 0],
        confidence: [1, 1, 1, 0, 1, 1],
        aspect: 16 / 9,
        source: 'optical-flow',
      },
      'recommended',
      'cut-guard'
    )
    expect(cutTraj.dx[2]).toBe(0)
    expect(cutTraj.dx[3]).toBe(0)
  })

  it('ignores previously poisoned 2-frame all-zero IndexedDB fallback entries and heals on retry', async () => {
    const proj = createBlankProject('16:9', 'Heal Poisoned Cache')
    const clip = createDefaultClip({
      id: 'vid-poisoned',
      trackId: proj.tracks[0].id,
      name: 'Poisoned.mp4',
      kind: 'video',
      mediaId: 'med-poisoned',
      src: '',
      start: 0,
      duration: 5,
    })

    mockLoadIdbCacheEntry.mockResolvedValueOnce({
      key: 'media:med-poisoned::recommended',
      level: 'recommended',
      sourceStart: 0,
      sourceEnd: 5,
      cropScale: 1.07,
      times: [0, 5],
      dx: [0, 0],
      dy: [0, 0],
      da: [0, 0],
      ds: [1.07, 1.07],
      updatedAt: new Date().toISOString(),
    } as any)

    const cache = createMediaCache()
    await analyzeClipStabilize(clip, proj, cache, 'recommended')
    // Must not promote poisoned 2-frame zero entry into memory cache or re-save fallback
    expect(getCachedStabilizeTrajectory(clip, 'recommended')).toBeNull()
    expect(mockSaveIdbCacheEntry).not.toHaveBeenCalled()
  })

  it('aborts in-flight analyzeClipStabilize cleanly when AbortSignal triggers without caching partial frames', async () => {
    const proj = createBlankProject('16:9', 'Abort Test')
    const clip = createDefaultClip({
      id: 'vid-abort',
      trackId: proj.tracks[0].id,
      name: 'Abort.mp4',
      kind: 'video',
      mediaId: 'med-abort',
      src: '/api/media/abort.mp4',
      start: 0,
      duration: 4,
    })
    const cache = createMediaCache()
    const controller = new AbortController()
    controller.abort()

    await expect(
      analyzeClipStabilize(clip, proj, cache, 'recommended', undefined, { signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(mockSaveIdbCacheEntry).not.toHaveBeenCalled()
    expect(getCachedStabilizeTrajectory(clip, 'recommended')).toBeNull()
  })

  it('does NOT save all-zero fallback trajectory to IndexedDB or memory cache when frames.length < 2', async () => {
    const proj = createBlankProject('16:9', 'Fallback Guard')
    const clip = createDefaultClip({
      id: 'vid-unloaded',
      trackId: proj.tracks[0].id,
      name: 'Unloaded.mp4',
      kind: 'video',
      mediaId: 'med-unloaded',
      src: '', // cannot open video stream -> frames.length === 0
      start: 0,
      duration: 5,
    })

    const cache = createMediaCache()
    const progress: number[] = []
    const traj = await analyzeClipStabilize(clip, proj, cache, 'recommended', (p) => progress.push(p))

    expect(traj.dx.every((v) => v === 0)).toBe(true)
    expect(traj.dy.every((v) => v === 0)).toBe(true)
    expect(progress[progress.length - 1]).toBe(100)
    expect(mockSaveIdbCacheEntry).not.toHaveBeenCalled()
    expect(getCachedStabilizeTrajectory(clip, 'recommended')).toBeNull()
  })

  it('waits up to 5000ms for slow video load (>1800ms) and caches real trajectory once frames are read', async () => {
    vi.useFakeTimers()
    const proj = createBlankProject('16:9', 'Slow Load')
    const clip = createDefaultClip({
      id: 'vid-slow-1',
      trackId: proj.tracks[0].id,
      name: 'Slow.mp4',
      kind: 'video',
      mediaId: 'med-slow-1',
      src: '/api/media/slow.mp4',
      start: 0,
      duration: 4,
      sourceDuration: 4,
    })
    const cache = createMediaCache()

    const listeners = new Map<string, (() => void)[]>()
    const fakeVideo = {
      muted: true,
      playsInline: true,
      preload: 'auto',
      crossOrigin: '',
      readyState: 0,
      videoWidth: 0,
      videoHeight: 0,
      duration: 4,
      _currentTime: 0,
      set src(_v: string) {
        setTimeout(() => {
          fakeVideo.readyState = 3
          fakeVideo.videoWidth = 192
          fakeVideo.videoHeight = 108
          for (const fn of listeners.get('loadeddata') || []) fn()
        }, 2500)
      },
      get currentTime() {
        return fakeVideo._currentTime
      },
      set currentTime(val: number) {
        fakeVideo._currentTime = val
        queueMicrotask(() => {
          for (const fn of listeners.get('seeked') || []) fn()
        })
      },
      addEventListener: (ev: string, fn: () => void) => {
        const arr = listeners.get(ev) || []
        arr.push(fn)
        listeners.set(ev, arr)
      },
      removeEventListener: (ev: string, fn: () => void) => {
        const arr = listeners.get(ev) || []
        listeners.set(
          ev,
          arr.filter((f) => f !== fn)
        )
      },
      removeAttribute: vi.fn(),
      load: vi.fn(),
    }

    const fakeCanvas = {
      width: 96,
      height: 54,
      getContext: () => {
        let frameIndex = 0
        return {
          clearRect: vi.fn(),
          drawImage: vi.fn(),
          getImageData: () => {
            const shift = frameIndex % 2 === 0 ? 2 : -2
            frameIndex++
            const w = 96
            const h = 54
            const data = new Uint8ClampedArray(w * h * 4)
            for (let y = 0; y < h; y++) {
              for (let x = 0; x < w; x++) {
                const tx = x - shift
                const val = ((Math.floor(tx / 6) + Math.floor(y / 6)) % 2 === 0 ? 210 : 40) + ((tx * 5 + y * 3) % 20)
                const p = (y * w + x) * 4
                data[p] = val
                data[p + 1] = val
                data[p + 2] = val
                data[p + 3] = 255
              }
            }
            return { data, width: w, height: h }
          },
        }
      },
    }

    const origCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      if (tagName === 'video') return fakeVideo as unknown as HTMLVideoElement
      if (tagName === 'canvas') return fakeCanvas as unknown as HTMLCanvasElement
      return origCreateElement(tagName)
    }) as typeof document.createElement)

    const promise = analyzeClipStabilize(clip, proj, cache, 'recommended')
    await vi.advanceTimersByTimeAsync(2600)
    const traj = await promise

    expect(traj.times.length).toBe(72) // 4s * 18 fps
    expect(traj.dx.some((v) => Math.abs(v) > 0.001)).toBe(true)
    expect(mockSaveIdbCacheEntry).toHaveBeenCalledTimes(1)
    expect(getCachedStabilizeTrajectory(clip, 'recommended')).not.toBeNull()
  })
})
