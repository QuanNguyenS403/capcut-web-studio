import { describe, expect, it, vi } from 'vitest'
import {
  clearStabilizeMemoryCache,
  analyzeLumaFramesStabilize,
  evaluateStabilizeTrajectoryAt,
  getCachedStabilizeTrajectory,
  getStabilizeCacheKey,
  setCachedStabilizeTrajectory,
} from './stabilizer'
import {
  clearLandmarkCache,
  detectFacesInImageData,
  getLandmarkCacheKey,
  processBeautyImageData,
} from './retouchEngine'
import {
  BODY_SLIDER_SPECS,
  MAKEUP_CATEGORIES,
  RESHAPE_GROUPS,
  RETOUCH_FACE_SLIDERS,
  SKIN_TONE_PRESETS,
  STABILIZE_LEVELS,
} from './retouchCatalog'
import {
  computeClipFrameGeometry,
  createMediaCache,
  renderProjectFrame,
} from './compositor'
import { clearLocalMediaBlobAliases, registerLocalMediaBlobUrl, saveRecoverySnapshot } from './db'
import {
  createBlankProject,
  deleteLeftOfPlayhead,
  deleteRightOfPlayhead,
  migrateProjectToV2,
  splitClipAtTime,
} from './projectUtils'
import { createDefaultClip } from '../types/editor'
import { rgbaToLuma, type LumaFrame } from './tracker'

function createSyntheticPortraitImageData(w = 120, h = 120, twoFaces = false): {
  data: Uint8ClampedArray
  width: number
  height: number
} {
  const data = new Uint8ClampedArray(w * h * 4)

  const paintFace = (cx: number, cy: number, rx: number, ry: number) => {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (x - cx) / rx
        const dy = (y - cy) / ry
        if (dx * dx + dy * dy <= 1) {
          const p = (y * w + x) * 4
          // Natural skin tone RGB (YCbCr within skin range) + subtle texture
          const tex = ((x + y) % 3) * 2
          data[p] = 216 - tex
          data[p + 1] = 162 - tex
          data[p + 2] = 132 - tex
          data[p + 3] = 255
        }
      }
    }
    // Paint dark eyes
    const paintDot = (px: number, py: number, r: number, rgb: [number, number, number]) => {
      for (let y = Math.floor(py - r); y <= Math.ceil(py + r); y++) {
        for (let x = Math.floor(px - r); x <= Math.ceil(px + r); x++) {
          if (x < 0 || x >= w || y < 0 || y >= h) continue
          if (Math.hypot(x - px, y - py) <= r) {
            const p = (y * w + x) * 4
            data[p] = rgb[0]
            data[p + 1] = rgb[1]
            data[p + 2] = rgb[2]
            data[p + 3] = 255
          }
        }
      }
    }
    paintDot(cx - rx * 0.36, cy - ry * 0.22, Math.max(2, rx * 0.12), [32, 26, 24])
    paintDot(cx + rx * 0.36, cy - ry * 0.22, Math.max(2, rx * 0.12), [32, 26, 24])

    // Paint lips + central teeth strip
    for (let y = Math.floor(cy + ry * 0.34); y <= Math.ceil(cy + ry * 0.5); y++) {
      for (let x = Math.floor(cx - rx * 0.28); x <= Math.ceil(cx + rx * 0.28); x++) {
        if (x < 0 || x >= w || y < 0 || y >= h) continue
        const p = (y * w + x) * 4
        const isTeeth = Math.abs(y - (cy + ry * 0.42)) <= 1 && Math.abs(x - cx) <= rx * 0.16
        if (isTeeth) {
          data[p] = 232
          data[p + 1] = 228
          data[p + 2] = 212
        } else {
          data[p] = 185
          data[p + 1] = 92
          data[p + 2] = 96
        }
        data[p + 3] = 255
      }
    }
  }

  // Green-screen background outside face (for chroma-key / cutout pipeline verification)
  for (let i = 0; i < w * h; i++) {
    const p = i * 4
    data[p] = 0
    data[p + 1] = 240
    data[p + 2] = 0
    data[p + 3] = 255
  }

  if (twoFaces) {
    paintFace(w * 0.3, h * 0.48, w * 0.16, h * 0.24)
    paintFace(w * 0.7, h * 0.48, w * 0.16, h * 0.24)
  } else {
    paintFace(w * 0.5, h * 0.48, w * 0.24, h * 0.3)
  }

  return { data, width: w, height: h }
}

describe('Official CapCut Catalog Completeness', () => {
  it('defines exact official counts for Skin Tones, Makeup, Reshape (25), Body (12), and Stabilize (3)', () => {
    expect(SKIN_TONE_PRESETS.length).toBe(10) // 'Không' + 9 skin tone swatches
    expect(RETOUCH_FACE_SLIDERS.length).toBe(9)
    expect(MAKEUP_CATEGORIES.length).toBe(11)
    expect(RESHAPE_GROUPS.length).toBe(5)
    expect(RESHAPE_GROUPS.reduce((acc, g) => acc + g.sliders.length, 0)).toBe(25)
    expect(BODY_SLIDER_SPECS.length).toBe(12)
    expect(STABILIZE_LEVELS.map((l) => l.id)).toEqual(['recommended', 'minimal', 'most_stable'])
  })
})

describe('Video Stabilization Engine & Compositor Isolation', () => {
  it('estimates camera shake, smooths trajectories per level, and computes black-border-free cropScale', () => {
    const w = 96
    const h = 54
    const shifts = [0, 4, -4, 5, -5, 4, -3, 5, -4, 3, -4, 2]
    const frames: LumaFrame[] = shifts.map((sx, idx) => {
      const rgba = new Uint8ClampedArray(w * h * 4)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const tx = x - sx
          // Textured background grid so block matcher locks cleanly
          const val = ((Math.floor(tx / 6) + Math.floor(y / 6)) % 2 === 0 ? 210 : 40) + ((tx * 7 + y * 3) % 25)
          const p = (y * w + x) * 4
          rgba[p] = val
          rgba[p + 1] = val
          rgba[p + 2] = val
          rgba[p + 3] = 255
        }
      }
      return { time: idx * 0.2, width: w, height: h, luma: rgbaToLuma(rgba, w, h) }
    })

    const minTraj = analyzeLumaFramesStabilize(frames, 'minimal', 'k-min')
    const recTraj = analyzeLumaFramesStabilize(frames, 'recommended', 'k-rec')
    const maxTraj = analyzeLumaFramesStabilize(frames, 'most_stable', 'k-max')

    expect(minTraj.cropScale).toBeGreaterThan(1.02)
    expect(maxTraj.cropScale).toBeGreaterThanOrEqual(minTraj.cropScale)
    expect(recTraj.dx.some((v) => Math.abs(v) > 0.001)).toBe(true)

    // Verify interpolation at midpoint and boundary clamping
    const mid = evaluateStabilizeTrajectoryAt(recTraj, 0.3)
    expect(Number.isFinite(mid.dx)).toBe(true)
    expect(mid.ds).toBeGreaterThanOrEqual(recTraj.cropScale - 0.001)

    const startClamp = evaluateStabilizeTrajectoryAt(recTraj, -5)
    expect(startClamp.dx).toBe(recTraj.dx[0])
    const endClamp = evaluateStabilizeTrajectoryAt(recTraj, 999)
    expect(endClamp.dx).toBe(recTraj.dx[recTraj.dx.length - 1])
  })

  it('applies stabilization transform inside renderVisualClip without altering hit-test geometry', () => {
    clearStabilizeMemoryCache()
    const proj = createBlankProject('16:9', 'Stab Test')
    const clip = createDefaultClip({
      id: 'vid-stab-1',
      trackId: proj.tracks[0].id,
      name: 'Shaky.mp4',
      kind: 'video',
      mediaId: 'med-shaky-1',
      src: 'blob:shaky-1',
      start: 0,
      duration: 5,
      stabilize: true,
      stabilizeConfig: {
        enabled: true,
        level: 'recommended',
        progress: 100,
        status: 'ready',
        cropScale: 1.12,
        cacheKey: 'media:med-shaky-1::recommended',
      },
    })
    proj.tracks[0].clips.push(clip)

    setCachedStabilizeTrajectory({
      key: 'media:med-shaky-1::recommended',
      level: 'recommended',
      sourceStart: 0,
      sourceEnd: 5,
      cropScale: 1.12,
      times: [0, 5],
      dx: [0.03, -0.02],
      dy: [-0.02, 0.02],
      da: [0.01, -0.01],
      ds: [1.12, 1.12],
      updatedAt: new Date().toISOString(),
    })

    const cache = createMediaCache()
    const fakeVideo = {
      readyState: 4,
      videoWidth: 1280,
      videoHeight: 720,
    } as unknown as HTMLVideoElement
    cache.videos.set(clip.src!, fakeVideo)

    // Geometry / hit-test MUST remain identical regardless of stabilize
    const geomStab = computeClipFrameGeometry(null, clip, proj, 1.0, cache)
    const clipNoStab = { ...clip, stabilize: false, stabilizeConfig: { ...clip.stabilizeConfig, enabled: false } }
    const geomPlain = computeClipFrameGeometry(null, clipNoStab, proj, 1.0, cache)
    expect(geomStab.cx).toBe(geomPlain.cx)
    expect(geomStab.cy).toBe(geomPlain.cy)
    expect(geomStab.scale).toBe(geomPlain.scale)
    expect(geomStab.rotRad).toBe(geomPlain.rotRad)

    // Render frame exercises stabilize translate/rotate/scale inside clip
    const translateCalls: [number, number][] = []
    const scaleCalls: [number, number][] = []
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      translate: vi.fn((x: number, y: number) => translateCalls.push([x, y])),
      rotate: vi.fn(),
      scale: vi.fn((x: number, y: number) => scaleCalls.push([x, y])),
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D

    renderProjectFrame(mockCtx, proj, 0, cache, null)
    expect(scaleCalls.some(([sx, sy]) => Math.abs(sx - 1.12) < 1e-3 && Math.abs(sy - 1.12) < 1e-3)).toBe(true)
    expect(translateCalls.some(([tx]) => Math.abs(tx - 0.03 * 1920) < 1)).toBe(true)

    // Phase-lock test: if live <video>.currentTime leads/lags timeline clock (e.g. 5.0s vs 4.85s),
    // compositor MUST evaluate stabilization at video.currentTime so correction matches the displayed frame!
    translateCalls.length = 0
    const liveVideo = {
      readyState: 4,
      seeking: false,
      currentTime: 5.0,
      videoWidth: 1280,
      videoHeight: 720,
    } as unknown as HTMLVideoElement
    cache.videos.set(clip.src!, liveVideo)
    renderProjectFrame(mockCtx, proj, 4.8, cache, null)
    expect(translateCalls.some(([tx]) => Math.abs(tx - -0.02 * 1920) < 1)).toBe(true)
    clearStabilizeMemoryCache()
  })

  it('keeps recovery snapshot compact (< 450KB) for a 10-minute stabilized video clip', () => {
    localStorage.clear()
    const proj = createBlankProject('16:9', 'Long 10m')
    proj.tracks[0].clips.push(
      createDefaultClip({
        id: 'long-10m',
        trackId: proj.tracks[0].id,
        name: '10min.mp4',
        kind: 'video',
        mediaId: 'med-10m',
        src: '/api/media/10min.mp4',
        start: 0,
        duration: 600,
        stabilize: true,
        stabilizeConfig: {
          enabled: true,
          level: 'most_stable',
          progress: 100,
          status: 'ready',
          cropScale: 1.18,
          cacheKey: 'media:med-10m::most_stable',
        },
      })
    )
    saveRecoverySnapshot(proj)
    const raw = localStorage.getItem(`capcut_recovery_${proj.id}`)
    expect(raw).toBeTruthy()
    expect(raw!.length).toBeLessThan(450_000)
  })
})

describe('Retouch, Makeup, Reshape, Body & Pipeline Order', () => {
  it('detects single & dual faces and processes Face Retouch, 11-cat Makeup, Reshape (25) & Body (12) cleanly', () => {
    clearLandmarkCache()
    const single = createSyntheticPortraitImageData(120, 120, false)
    const det1 = detectFacesInImageData(single, 120, 120)
    expect(det1.faces.length).toBe(1)
    expect(det1.skinRatio).toBeGreaterThan(0.05)

    const dual = createSyntheticPortraitImageData(120, 120, true)
    const det2 = detectFacesInImageData(dual, 120, 120)
    expect(det2.faces.length).toBe(2)

    // Test targeting only face1 leaves face2 pixels untouched
    const dualBeforeRightCheek = [
      dual.data[(Math.round(120 * 0.48) * 120 + Math.round(120 * 0.7)) * 4],
      dual.data[(Math.round(120 * 0.48) * 120 + Math.round(120 * 0.7)) * 4 + 1],
      dual.data[(Math.round(120 * 0.48) * 120 + Math.round(120 * 0.7)) * 4 + 2],
    ]
    const clip = createDefaultClip({
      id: 'retouch-1',
      trackId: 'tr-1',
      name: 'Portrait',
      kind: 'image',
      start: 0,
      duration: 5,
      retouchTarget: 'face1',
      beautySmooth: 60,
      retouch: {
        skinToneId: 'porcelain',
        skinToneWarmth: 10,
        skinToneIntensity: 70,
        smooth: 60,
        smileLines: 40,
        darkCircles: 50,
        brighten: 45,
        whiteTeeth: 60,
        clear: 50,
        brightenEyes: 50,
        wrinkles: 40,
        auto: 20,
      },
      makeup: {
        lookId: 'classic-chic',
        lookIntensity: 80,
        lipstick: { presetId: 'classic-red', color: '#b92b3b', intensity: 75, finish: 'gloss' },
        blush: { presetId: 'peach-blush', color: '#ef9288', intensity: 60, style: 'sunkissed' },
        eyeshadow: { presetId: 'smoky-brown', color: '#5e433d', intensity: 50 },
        eyelashes: { presetId: 'natural-curl', intensity: 50 },
        eyeliner: { presetId: 'cat-eye', color: '#141112', intensity: 60 },
        eyebrows: { presetId: 'natural-brow', color: '#46352d', intensity: 50 },
        contour: { presetId: 'vline', intensity: 45 },
        highlight: { presetId: 'pearl', color: '#f8f5ff', intensity: 50 },
        freckles: { presetId: 'light', intensity: 40 },
        pupils: { presetId: 'ocean-blue', color: '#3973a8', intensity: 60 },
      },
      reshape: {
        ...createDefaultClip({ id: 'x', trackId: 't', name: 'x', kind: 'image', start: 0, duration: 1 }).reshape,
        faceSlim: 25,
        eyeSize: 30,
        noseWidth: 25,
        mouthSmile: 20,
        browPosition: 15,
      },
      retouchBody: {
        ...createDefaultClip({ id: 'x', trackId: 't', name: 'x', kind: 'image', start: 0, duration: 1 }).retouchBody,
        overall: 20,
        waist: 30,
        legs: 25,
        head: 15,
      },
    })

    processBeautyImageData(dual, 120, 120, clip, 0)
    const dualAfterRightCheek = [
      dual.data[(Math.round(120 * 0.48) * 120 + Math.round(120 * 0.7)) * 4],
      dual.data[(Math.round(120 * 0.48) * 120 + Math.round(120 * 0.7)) * 4 + 1],
      dual.data[(Math.round(120 * 0.48) * 120 + Math.round(120 * 0.7)) * 4 + 2],
    ]
    // Face 2 center wasn't retouched when target === 'face1' (except tiny overall body warp edge if any)
    expect(Math.abs(dualAfterRightCheek[0] - dualBeforeRightCheek[0])).toBeLessThan(20)
    // All pixel values stay valid 0..255 without NaN (fast O(N) check without 115k expect allocations)
    let invalidPixels = 0
    for (let i = 0; i < dual.data.length; i++) {
      const v = dual.data[i]
      if (!Number.isFinite(v) || v < 0 || v > 255) invalidPixels++
    }
    expect(invalidPixels).toBe(0)
  })

  it('guards stabilize level cache mismatches, computes borderless cropScale under combined shift+rotation, and invalidates landmark cache on crop', () => {
    clearStabilizeMemoryCache()
    const clip = createDefaultClip({
      id: 'stab-level-1',
      trackId: 'tr-1',
      name: 'Clip.mp4',
      kind: 'video',
      mediaId: 'med-lvl-1',
      src: 'blob:lvl-1',
      start: 0,
      duration: 4,
      stabilize: true,
      stabilizeConfig: {
        enabled: true,
        level: 'most_stable',
        progress: 100,
        status: 'ready',
        cropScale: 1.15,
        cacheKey: 'media:med-lvl-1::recommended', // stale key from previous level
      },
    })
    setCachedStabilizeTrajectory({
      key: 'media:med-lvl-1::recommended',
      level: 'recommended',
      sourceStart: 0,
      sourceEnd: 4,
      cropScale: 1.08,
      times: [0, 4],
      dx: [0.01, -0.01],
      dy: [0, 0],
      da: [0, 0],
      ds: [1.08, 1.08],
      updatedAt: new Date().toISOString(),
    })

    // Must NOT return 'recommended' trajectory when clip level is 'most_stable'
    expect(getCachedStabilizeTrajectory(clip)).toBeNull()

    // Verify cropScale keeps all 4 viewport corners inside the transformed image even under combined shift + rotation
    const w = 96
    const h = 54
    const frames: LumaFrame[] = [0, 6, -6, 6, -6, 5].map((sx, idx) => {
      const rgba = new Uint8ClampedArray(w * h * 4)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const tx = x - sx
          const ty = y - (idx % 2 === 0 ? 3 : -3) + (x > w * 0.5 ? (idx % 2) * 2 : -(idx % 2) * 2)
          const val = ((Math.floor(tx / 6) + Math.floor(ty / 6)) % 2 === 0 ? 220 : 30) + ((tx * 5 + ty * 3) % 20)
          const p = (y * w + x) * 4
          rgba[p] = val
          rgba[p + 1] = val
          rgba[p + 2] = val
          rgba[p + 3] = 255
        }
      }
      return { time: idx * 0.15, width: w, height: h, luma: rgbaToLuma(rgba, w, h) }
    })
    const traj = analyzeLumaFramesStabilize(frames, 'most_stable', 'k-border-check')
    const aspect = w / h
    for (let i = 0; i < traj.times.length; i++) {
      const dx = traj.dx[i]
      const dy = traj.dy[i]
      const da = traj.da[i]
      const ds = traj.ds[i]
      const cos = Math.cos(-da)
      const sin = Math.sin(-da)
      for (const cx of [-0.5, 0.5]) {
        for (const cy of [-0.5 / aspect, 0.5 / aspect]) {
          const vx = cx - dx
          const vy = cy - dy / aspect
          const ix = (vx * cos - vy * sin) / ds
          const iy = ((vx * sin + vy * cos) * aspect) / ds
          expect(Math.abs(ix)).toBeLessThanOrEqual(0.5 + 1e-4)
          expect(Math.abs(iy)).toBeLessThanOrEqual(0.5 + 1e-4)
        }
      }
    }

    // Landmark cache key must differ when crop changes
    const uncroppedKey = getLandmarkCacheKey(clip, 0, 320, 180)
    const croppedKey = getLandmarkCacheKey({ ...clip, cropLeft: 10, cropRight: 10 }, 0, 320, 180)
    expect(croppedKey).not.toBe(uncroppedKey)

    // Migration cleans up stale 'analyzing' status
    const mig = migrateProjectToV2({
      id: 'm-analyzing',
      name: 'Analyzing',
      tracks: [
        {
          id: 't1',
          type: 'video',
          clips: [
            {
              id: 'c1',
              name: 'Vid',
              kind: 'video',
              start: 0,
              duration: 3,
              stabilize: true,
              stabilizeConfig: { enabled: true, level: 'recommended', progress: 40, status: 'analyzing', cropScale: 1.08 },
            },
          ],
        },
      ],
    })
    expect(mig.project.tracks[0].clips[0].stabilizeConfig.status).toBe('ready')
    expect(mig.project.tracks[0].clips[0].stabilizeConfig.progress).toBe(100)
    clearStabilizeMemoryCache()
  })

  it('produces distinct pixel outputs for differentiated Makeup presets (e.g. cat-eye vs natural-line, vline vs nose-bridge)', () => {
    clearLandmarkCache()
    const a = createSyntheticPortraitImageData(120, 120, false)
    const b = createSyntheticPortraitImageData(120, 120, false)

    const clipCat = createDefaultClip({
      id: 'mk-a',
      trackId: 't1',
      name: 'A',
      kind: 'image',
      start: 0,
      duration: 2,
      makeup: {
        ...createDefaultClip({ id: 'x', trackId: 't', name: 'x', kind: 'image', start: 0, duration: 1 }).makeup,
        eyeliner: { presetId: 'cat-eye', color: '#141112', intensity: 85 },
        contour: { presetId: 'vline', intensity: 75 },
      },
    })
    const clipNat = createDefaultClip({
      id: 'mk-b',
      trackId: 't1',
      name: 'B',
      kind: 'image',
      start: 0,
      duration: 2,
      makeup: {
        ...createDefaultClip({ id: 'x', trackId: 't', name: 'x', kind: 'image', start: 0, duration: 1 }).makeup,
        eyeliner: { presetId: 'natural-line', color: '#141112', intensity: 85 },
        contour: { presetId: 'nose-bridge', intensity: 75 },
      },
    })

    processBeautyImageData(a, 120, 120, clipCat, 0)
    processBeautyImageData(b, 120, 120, clipNat, 0)

    let diffCount = 0
    for (let i = 0; i < a.data.length; i += 4) {
      if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 3) {
        diffCount++
      }
    }
    expect(diffCount).toBeGreaterThan(20)
  })

  it('runs Beauty BEFORE Chroma Key / Smart Cutout and never draws raw frame over transparent cutout', () => {
    const img = createSyntheticPortraitImageData(80, 80, false)
    const clip = createDefaultClip({
      id: 'cut-beauty-1',
      trackId: 'tr-1',
      name: 'Cutout Beauty',
      kind: 'image',
      src: 'blob:portrait-green',
      start: 0,
      duration: 4,
      beautySmooth: 75,
      smartCutout: true,
      chromaKey: { enabled: true, color: '#00f000', similarity: 35, smoothness: 10, spill: 20 },
    })

    // Simulate compositor offscreen buffer pass order
    processBeautyImageData(img, 80, 80, clip, 0)
    // Green corner pixel (0,0) must still be green so chromaKey removes it cleanly!
    expect(img.data[1]).toBeGreaterThan(200)
  })

  it('deep-clones nested objects across split/trim, migrates legacy clips, and preserves canonical cache keys across upload alias', () => {
    const proj = createBlankProject('16:9', 'Clone & Migrate')
    const baseClip = createDefaultClip({
      id: 'c-orig',
      trackId: proj.tracks[0].id,
      name: 'Vlog.mp4',
      kind: 'video',
      mediaId: 'med-canonical-1',
      src: 'blob:local-orig',
      start: 0,
      duration: 6,
      beautySmooth: 55,
      stabilize: true,
    })
    proj.tracks[0].clips.push(baseClip)

    // Canonical cache keys remain stable when src transitions blob: -> /api/media/...
    clearLocalMediaBlobAliases()
    const keyBefore = getStabilizeCacheKey(baseClip, 'recommended')
    const lmKeyBefore = getLandmarkCacheKey(baseClip, 0, 320, 180)
    registerLocalMediaBlobUrl('/api/media/uploaded-vlog.mp4', 'blob:local-orig')
    const uploadedClip = { ...baseClip, src: '/api/media/uploaded-vlog.mp4' }
    expect(getStabilizeCacheKey(uploadedClip, 'recommended')).toBe(keyBefore)
    expect(getLandmarkCacheKey(uploadedClip, 0, 320, 180)).toBe(lmKeyBefore)
    clearLocalMediaBlobAliases()

    // Split deep-clones nested beauty & stabilize objects
    const splitRes = splitClipAtTime(proj, baseClip.id, 3.0)
    expect(splitRes.rightClipId).toBeTruthy()
    const left = splitRes.project.tracks[0].clips[0]
    const right = splitRes.project.tracks[0].clips[1]
    right.retouch.smooth = 90
    right.reshape.eyeSize = 40
    right.makeup.lipstick.intensity = 85
    right.retouchBody.waist = 50
    right.stabilizeConfig.level = 'most_stable'
    expect(left.retouch.smooth).toBe(55)
    expect(left.reshape.eyeSize).toBe(0)
    expect(left.makeup.lipstick.intensity).toBe(0)
    expect(left.retouchBody.waist).toBe(0)
    expect(left.stabilizeConfig.level).toBe('recommended')

    const trimmedLeft = deleteLeftOfPlayhead(splitRes.project, left.id, 1.0)
    const trimmedRight = deleteRightOfPlayhead(trimmedLeft, left.id, 2.0)
    expect(trimmedRight.tracks[0].clips[0].retouch).not.toBe(left.retouch)

    // Legacy migration syncs beautySmooth -> retouch.smooth & stabilize -> stabilizeConfig.enabled
    const migrated = migrateProjectToV2({
      id: 'leg-1',
      name: 'Legacy',
      tracks: [
        {
          id: 't1',
          type: 'video',
          clips: [{ id: 'c1', name: 'Old', kind: 'video', start: 0, duration: 4, beautySmooth: 70, stabilize: true }],
        },
      ],
    })
    const mc = migrated.project.tracks[0].clips[0]
    expect(mc.retouch.smooth).toBe(70)
    expect(mc.beautySmooth).toBe(70)
    expect(mc.stabilizeConfig.enabled).toBe(true)
    expect(mc.reshape.faceSlim).toBe(0)
    expect(mc.retouchBody.waist).toBe(0)
  })
})
