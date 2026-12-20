import { describe, expect, it, vi } from 'vitest'
import { clearAudioBufferCache, decodeAudioFromSrc } from './audioEngine'
import { clearLocalMediaBlobAliases, registerLocalMediaBlobUrl, resolveFastMediaSrc } from './db'
import {
  ANIMATION_PRESETS,
  CONCAT_EFFECTS,
  CONCAT_TEXT_PRESETS,
  FILTER_PRESETS,
  SPEED_CURVE_PRESETS,
  STICKER_PRESETS,
  getFilterCss,
} from './catalog'
import {
  applyChromaKeyToImageData,
  buildCssFilter,
  computeSourceTime,
  createMediaCache,
  evaluateAnimationDelta,
  evaluateKeyframeProperty,
  evaluateSpeedAt,
  hitTestCanvasClip,
  renderProjectFrame,
} from './compositor'
import {
  addAdjustmentLayerClip,
  applyTransitionToJunction,
  compoundClipsInProject,
  computeStaggeredOverlayPosition,
  createBlankProject,
  createStarterProject,
  deleteClipFromProject,
  deleteLeftOfPlayhead,
  deleteRightOfPlayhead,
  detachAudioFromClip,
  duplicateClipInProject,
  exportProjectCaptions,
  findNonOverlappingTrack,
  findTrackJunctions,
  getProjectDuration,
  mergeAdjacentTextClips,
  migrateProjectToV2,
  parseCaptionsFile,
  parseSrtCaptions,
  relinkMediaAsset,
  removeJunctionTransition,
  splitClipAtTime,
  uncompoundClipInProject,
  updateJunctionTransition,
} from './projectUtils'
import {
  audioBufferToWavBlob,
  computeBeatTimestampsFromPcm,
  computeReversedAudioOffset,
  detectSpeechSegmentsFromPcm,
  getEffectiveAudioRate,
} from './audioEngine'
import { trackPatchAcrossFrames, trackPointsToKeyframes } from './tracker'
import { generateSfxUrl } from './sampleGenerator'
import {
  createLegacyProjectFixtureF5,
  createTestFixtureF0,
  createTestFixtureF1,
  createTestFixtureF2,
  createTestFixtureF3,
  SAMPLE_CAPTIONS_F4,
} from './testFixtures'
import { clipContainsTime, createDefaultClip, DEFAULT_ADJUSTMENTS } from '../types/editor'

describe('Concat Sanitized Catalog', () => {
  it('loads all 158 Concat effects/filters and 45 text presets', () => {
    expect(CONCAT_EFFECTS.length).toBeGreaterThanOrEqual(150)
    expect(CONCAT_TEXT_PRESETS.length).toBeGreaterThanOrEqual(40)
    expect(FILTER_PRESETS.length).toBeGreaterThan(10)
    expect(ANIMATION_PRESETS.length).toBeGreaterThan(15)
    expect(SPEED_CURVE_PRESETS.length).toBeGreaterThanOrEqual(7)
    expect(STICKER_PRESETS.length).toBeGreaterThanOrEqual(8)
  })

  it('produces valid CSS filter strings from Concat filter IDs', () => {
    expect(getFilterCss('concat.noir', 100)).toContain('grayscale')
    expect(getFilterCss('concat.vhs', 80)).toContain('sepia')
    expect(getFilterCss(undefined, 100)).toBe('')
  })
})

describe('Compositor Math & Effects', () => {
  it('interpolates keyframes across linear and eased curves with boundary clamping', () => {
    const kfs = [
      { id: 'k1', time: 1, property: 'scale' as const, value: 100, easing: 'linear' as const },
      { id: 'k2', time: 3, property: 'scale' as const, value: 200, easing: 'linear' as const },
    ]
    expect(evaluateKeyframeProperty(kfs, 'scale', 0, 50)).toBe(100)
    expect(evaluateKeyframeProperty(kfs, 'scale', 2, 50)).toBe(150)
    expect(evaluateKeyframeProperty(kfs, 'scale', 5, 50)).toBe(200)
    expect(evaluateKeyframeProperty(kfs, 'opacity', 2, 88)).toBe(88)
  })

  it('evaluates speed ramp curves and reverse source time', () => {
    const clip = createDefaultClip({
      id: 'c1',
      trackId: 't1',
      name: 'Clip',
      kind: 'video',
      start: 0,
      duration: 4,
      sourceStart: 1,
      speed: {
        rate: 1,
        curveId: 'montage',
        points: [
          { x: 0, y: 2 },
          { x: 0.5, y: 0.5 },
          { x: 1, y: 2 },
        ],
        reverse: false,
      },
    })
    expect(evaluateSpeedAt(clip, 0)).toBe(2)
    expect(evaluateSpeedAt(clip, 2)).toBe(0.5)
    expect(computeSourceTime(clip, 2)).toBe(2) // 1 + 2*0.5

    const rev = { ...clip, speed: { ...clip.speed, curveId: 'none', rate: 1, reverse: true } }
    expect(computeSourceTime(rev, 1)).toBe(4) // 1 + (4 - 1) * 1
  })

  it('evaluates entrance, exit, and loop animations', () => {
    const clip = createDefaultClip({
      id: 'c2',
      trackId: 't1',
      name: 'Anim',
      kind: 'image',
      start: 0,
      duration: 4,
      animation: { inId: 'fade-in', inDuration: 1, outId: 'fade-out', outDuration: 1, comboId: 'pulse' },
    })
    const atStart = evaluateAnimationDelta(clip, 0, 1920, 1080)
    expect(atStart.opacityMul).toBe(0)
    const atMid = evaluateAnimationDelta(clip, 2.1, 1920, 1080)
    expect(atMid.opacityMul).toBe(1)
    expect(atMid.scaleMul).not.toBe(1)
    const atEnd = evaluateAnimationDelta(clip, 4, 1920, 1080)
    expect(atEnd.opacityMul).toBe(0)
  })

  it('removes green pixels and preserves non-green pixels in Chroma Key', () => {
    const buf = new Uint8ClampedArray([
      0, 255, 0, 255, // pure green
      220, 40, 40, 255, // red subject
    ])
    const fakeImg = { data: buf, width: 2, height: 1 } as unknown as ImageData
    applyChromaKeyToImageData(fakeImg, '#00ff00', 40, 10, 20)
    expect(fakeImg.data[3]).toBe(0)
    expect(fakeImg.data[7]).toBe(255)
  })

  it('builds CSS adjustment filter strings', () => {
    const css = buildCssFilter({ ...DEFAULT_ADJUSTMENTS, brightness: 20, contrast: 15, blur: 4 }, 'concat.vhs', 100)
    expect(css).toContain('brightness(1.200)')
    expect(css).toContain('contrast(1.150)')
    expect(css).toContain('blur(1.0px)')
  })
})

describe('Timeline Operations & SRT Captions', () => {
  it('splits clip cleanly and distributes keyframes across halves', () => {
    const proj = createStarterProject()
    const target = proj.tracks[0].clips[0]
    proj.tracks[0].clips[0] = {
      ...target,
      keyframes: [
        { id: 'k1', time: 0.5, property: 'scale', value: 110, easing: 'linear' },
        { id: 'k2', time: 4.0, property: 'scale', value: 150, easing: 'linear' },
      ],
    }
    const { project: afterSplit, rightClipId } = splitClipAtTime(proj, target.id, 2.5)
    expect(rightClipId).toBeTruthy()
    expect(afterSplit.tracks[0].clips.length).toBe(2)
    expect(afterSplit.tracks[0].clips[0].duration).toBe(2.5)
    expect(afterSplit.tracks[0].clips[1].start).toBe(2.5)
    expect(afterSplit.tracks[0].clips[1].keyframes[0].time).toBe(1.5)

    // Boundary check: splitting outside clip should be no-op
    const noop = splitClipAtTime(proj, target.id, 0.05)
    expect(noop.rightClipId).toBeUndefined()
  })

  it('duplicates and ripple-deletes clips accurately', () => {
    const proj = createStarterProject()
    const orig = proj.tracks[0].clips[0]
    const { project: withDup, newClipId } = duplicateClipInProject(proj, orig.id)
    expect(withDup.tracks[0].clips.length).toBe(2)
    expect(withDup.tracks[0].clips[1].start).toBe(orig.start + orig.duration)

    const afterRipple = deleteClipFromProject(withDup, orig.id, true)
    expect(afterRipple.tracks[0].clips.length).toBe(1)
    expect(afterRipple.tracks[0].clips[0].id).toBe(newClipId)
    expect(afterRipple.tracks[0].clips[0].start).toBe(0)
  })

  it('parses SRT subtitle cues into timeline text clips', () => {
    const srt = `1\n00:00:01,000 --> 00:00:03,500\nHello CapCut\n\n2\n00:00:04,000 --> 00:00:06,000\nSecond Line`
    const clips = parseSrtCaptions(srt, 'track-text-1')
    expect(clips.length).toBe(2)
    expect(clips[0].start).toBe(1)
    expect(clips[0].duration).toBe(2.5)
    expect(clips[0].text?.content).toBe('Hello CapCut')
    expect(clips[1].start).toBe(4)
  })

  it('generates persistent data-URI WAV audio (not ephemeral blob URLs) and computes voice FX rates', () => {
    const sfx = generateSfxUrl('sfx-pop')
    expect(sfx.url.startsWith('data:audio/wav;base64,')).toBe(true)
    expect(sfx.waveform.length).toBeGreaterThan(10)

    const chip = createDefaultClip({
      id: 'a1',
      trackId: 'tr-a',
      name: 'Voice',
      kind: 'audio',
      start: 0,
      duration: 2,
      audioEffect: 'chipmunk',
    })
    expect(getEffectiveAudioRate(chip)).toBeCloseTo(1.38, 2)

    const fakeAudioBuffer = {
      numberOfChannels: 2,
      sampleRate: 44100,
      length: 441,
      getChannelData: () => new Float32Array(441),
    } as unknown as AudioBuffer
    const wav = audioBufferToWavBlob(fakeAudioBuffer)
    expect(wav.type).toBe('audio/wav')
    expect(wav.size).toBe(44 + 441 * 2 * 2)
  })

  it('places overlapping text/sticker clips onto non-overlapping tracks and staggered canvas positions', () => {
    const proj = createStarterProject()
    // Starter project already has a text clip at 0.4..4.9 on track-text-1 at (0, -10)
    const pos1 = computeStaggeredOverlayPosition(proj, 'text', 1.0)
    expect(Math.abs(pos1.x - 0) + Math.abs(pos1.y - -10)).toBeGreaterThanOrEqual(16)

    const { project: proj2, trackId: textTrack2 } = findNonOverlappingTrack(proj, 'text', 1.0, 3.5)
    expect(textTrack2).not.toBe('track-text-1')
    expect(proj2.tracks.filter((t) => t.type === 'text').length).toBe(2)

    // Non-overlapping timestamp on text reuses track-text-1
    const { project: proj3, trackId: reuseTrack } = findNonOverlappingTrack(proj, 'text', 5.2, 2.0)
    expect(reuseTrack).toBe('track-text-1')
    expect(proj3.tracks.filter((t) => t.type === 'text').length).toBe(1)

    // First sticker at t=0.5 reuses empty track-sticker-1 and avoids existing title at (0, -10)
    const stkPos1 = computeStaggeredOverlayPosition(proj, 'sticker', 0.5)
    expect(Math.abs(stkPos1.x - 0) + Math.abs(stkPos1.y - -10)).toBeGreaterThanOrEqual(16)
    // At t=0 with duration 3.5s, overlaps starter title (0.4..4.9 at 0,-10) -> must stagger away!
    const posAtZero = computeStaggeredOverlayPosition(proj, 'text', 0, 3.5)
    expect(Math.abs(posAtZero.x - 0) + Math.abs(posAtZero.y - -10)).toBeGreaterThanOrEqual(16)

    // At t=6.0 when no text/sticker is active, sticker places at (0, 0)
    expect(computeStaggeredOverlayPosition(proj, 'sticker', 6.0, 3.0)).toEqual({ x: 0, y: 0 })
    const { trackId: stkTrack1 } = findNonOverlappingTrack(proj, 'sticker', 0.5, 3.0)
    expect(stkTrack1).toBe('track-sticker-1')
  })

  it('hit-tests rotated text clips accurately and returns null on empty canvas corners', () => {
    const proj = createStarterProject()
    proj.tracks[0].clips = [] // clear background video so corners are truly empty
    const title = proj.tracks.find((t) => t.type === 'text')!.clips[0]
    title.x = 20
    title.y = 0
    title.rotation = 45
    title.scale = 100

    const cache = createMediaCache()
    const cx = proj.width / 2 + (title.x / 100) * (proj.width / 2)
    const cy = proj.height / 2
    // Point along the rotated 45-degree axis of the wide title text (220px along local X)
    const rad = (45 * Math.PI) / 180
    const px = cx + Math.cos(rad) * 200
    const py = cy + Math.sin(rad) * 200
    const hit = hitTestCanvasClip(null, proj, 1.5, cache, px, py)
    expect(hit?.id).toBe(title.id)

    // Empty top-left corner must return null
    const miss = hitTestCanvasClip(null, proj, 1.5, cache, 10, 10)
    expect(miss).toBeNull()
  })

  it('applies mask clipping to text clips during renderProjectFrame', () => {
    const proj = createStarterProject()
    proj.tracks[0].clips = []
    const title = proj.tracks.find((t) => t.type === 'text')!.clips[0]
    title.mask = { ...title.mask, shape: 'circle', invert: true }

    const calls: string[] = []
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      rect: vi.fn(),
      ellipse: vi.fn(() => calls.push('ellipse')),
      clip: vi.fn((rule?: string) => calls.push(`clip:${rule || 'nonzero'}`)),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn(() => calls.push('fillText')),
      strokeText: vi.fn(),
      measureText: vi.fn(() => ({ width: 120 })),
    } as unknown as CanvasRenderingContext2D

    renderProjectFrame(mockCtx, proj, 1.5, createMediaCache(), null)
    expect(calls).toContain('ellipse')
    expect(calls).toContain('clip:evenodd')
    expect(calls).toContain('fillText')
  })

  it('applies mask clipping to sticker and color clips during renderProjectFrame', () => {
    const proj = createStarterProject()
    proj.tracks[0].clips = [
      createDefaultClip({
        id: 'clr-1',
        trackId: 'track-video-main',
        name: 'Color Matte',
        kind: 'color',
        color: '#00C4CC',
        start: 0,
        duration: 4,
        mask: { shape: 'circle', x: 0, y: 0, width: 50, height: 50, rotation: 0, feather: 0, invert: false },
      }),
    ]
    proj.tracks.find((t) => t.type === 'sticker')!.clips = [
      createDefaultClip({
        id: 'stk-mask-1',
        trackId: 'track-sticker-1',
        name: 'Masked Sticker',
        kind: 'sticker',
        src: 'data:image/svg+xml;utf8,%3Csvg%3E%3C/svg%3E',
        start: 0,
        duration: 4,
        mask: { shape: 'rect', x: 0, y: 0, width: 60, height: 60, rotation: 0, feather: 0, invert: true },
      }),
    ]

    const calls: string[] = []
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn(() => calls.push('roundRect')),
      rect: vi.fn(),
      ellipse: vi.fn(() => calls.push('ellipse')),
      clip: vi.fn((rule?: string) => calls.push(`clip:${rule || 'nonzero'}`)),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn(),
      strokeText: vi.fn(),
      measureText: vi.fn(() => ({ width: 120 })),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D

    renderProjectFrame(mockCtx, proj, 1.0, createMediaCache(), null)
    expect(calls).toContain('ellipse')
    expect(calls).toContain('clip:nonzero')
    expect(calls).toContain('roundRect')
    expect(calls).toContain('clip:evenodd')
  })

  it('applies Adjustment Layer color grading and filter to underlying visual layers', () => {
    const proj = createStarterProject()
    const { project: withAdj, clipId } = addAdjustmentLayerClip(proj, 0, 5)
    const adjTrack = withAdj.tracks.find((t) => t.type === 'adjustment')!
    const adjClip = adjTrack.clips.find((c) => c.id === clipId)!
    adjClip.filterId = 'concat.noir'
    adjClip.adjustments = { ...DEFAULT_ADJUSTMENTS, brightness: 25, vignette: 40 }

    const filtersObserved: string[] = []
    let currentFilter = 'none'
    const mockCtx = {
      set filter(v: string) {
        currentFilter = v
        filtersObserved.push(v)
      },
      get filter() {
        return currentFilter
      },
      save: vi.fn(),
      restore: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn(),
      strokeText: vi.fn(),
      measureText: vi.fn(() => ({ width: 120 })),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    } as unknown as CanvasRenderingContext2D

    renderProjectFrame(mockCtx, withAdj, 1.5, createMediaCache(), null)
    expect(filtersObserved.some((f) => f.includes('grayscale') && f.includes('brightness(1.250)'))).toBe(true)
  })
})

describe('Upgraded Audio, Tracking, Detach & Compound Engines', () => {
  it('detaches audio from a video clip into an Audio track and mutes the video clip', () => {
    const proj = createStarterProject()
    const vidClip = createDefaultClip({
      id: 'vid-with-sound',
      trackId: 'track-video-main',
      name: 'Vlog.mp4',
      kind: 'video',
      src: '/api/media/vlog.mp4',
      start: 6,
      duration: 4,
      sourceStart: 1.5,
      volume: 120,
    })
    proj.tracks[0].clips.push(vidClip)

    const { project: detached, audioClipId } = detachAudioFromClip(proj, vidClip.id)
    expect(audioClipId).toBeTruthy()
    const updatedVid = detached.tracks[0].clips.find((c) => c.id === vidClip.id)!
    expect(updatedVid.muted).toBe(true)

    const audioClip = detached.tracks
      .filter((t) => t.type === 'audio')
      .flatMap((t) => t.clips)
      .find((c) => c.id === audioClipId)!
    expect(audioClip.kind).toBe('audio')
    expect(audioClip.start).toBe(6)
    expect(audioClip.duration).toBe(4)
    expect(audioClip.sourceStart).toBe(1.5)
    expect(audioClip.volume).toBe(120)
  })

  it('computes mirrored reverse audio sourceStart offset accurately', () => {
    // 10s buffer, trimmed sourceStart=2, playing 3s at 1x -> forward [2..5], reversed offset = 10 - 2 - 3 = 5
    expect(computeReversedAudioOffset(10, 2, 3, 1)).toBe(5)
    // At 2x speed playing 2s (consumes 4s of source): 10 - 1 - 4 = 5
    expect(computeReversedAudioOffset(10, 1, 2, 2)).toBe(5)
    // Clamps safely to >= 0
    expect(computeReversedAudioOffset(4, 3, 3, 1)).toBe(0)
  })

  it('detects real rhythmic beats and speech segments from PCM samples', () => {
    const sr = 8000
    const dur = 3.0
    const samples = new Float32Array(sr * dur)
    // Create sharp beat impulses at 0.5s, 1.0s, 1.5s, 2.0s, 2.5s
    for (const beatSec of [0.5, 1.0, 1.5, 2.0, 2.5]) {
      const idx = Math.floor(beatSec * sr)
      for (let k = 0; k < 400 && idx + k < samples.length; k++) {
        samples[idx + k] = Math.sin(2 * Math.PI * 100 * (k / sr)) * Math.exp(-k / 120)
      }
    }
    const beats = computeBeatTimestampsFromPcm(samples, sr, { minIntervalSec: 0.3 })
    expect(beats.length).toBeGreaterThanOrEqual(4)
    expect(beats.some((b) => Math.abs(b - 0.5) < 0.08)).toBe(true)
    expect(beats.some((b) => Math.abs(b - 1.5) < 0.08)).toBe(true)

    // Speech VAD: two voiced bursts [0.3..0.8] and [1.6..2.2]
    const speech = new Float32Array(sr * dur)
    for (let i = Math.floor(0.3 * sr); i < Math.floor(0.8 * sr); i++) speech[i] = 0.4 * Math.sin(i * 0.2)
    for (let i = Math.floor(1.6 * sr); i < Math.floor(2.2 * sr); i++) speech[i] = 0.4 * Math.sin(i * 0.2)
    const segs = detectSpeechSegmentsFromPcm(speech, sr)
    expect(segs.length).toBe(2)
    expect(segs[0].start).toBeCloseTo(0.3, 1)
    expect(segs[1].start).toBeCloseTo(1.6, 1)
  })

  it('tracks a moving block-matched patch across frames and emits x/y keyframes', () => {
    const w = 64
    const h = 48
    const makeFrame = (time: number, cx: number, cy: number) => {
      const luma = new Float32Array(w * h)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dist = Math.hypot(x - cx, y - cy)
          // High-contrast patterned target circle
          luma[y * w + x] = dist <= 6 ? ((x + y) % 2 === 0 ? 240 : 120) : 20
        }
      }
      return { time, width: w, height: h, luma }
    }

    const frames = [
      makeFrame(0, 20, 24),
      makeFrame(0.5, 28, 24),
      makeFrame(1.0, 36, 20),
    ]
    const initXNorm = ((20 / (w - 1)) * 2 - 1) * 100
    const initYNorm = ((24 / (h - 1)) * 2 - 1) * 100
    const pts = trackPatchAcrossFrames(frames, initXNorm, initYNorm, 12, 16)
    expect(pts.length).toBe(3)
    expect(pts[1].x).toBeGreaterThan(pts[0].x)
    expect(pts[2].x).toBeGreaterThan(pts[1].x)
    expect(pts[2].y).toBeLessThan(pts[1].y)

    const kfs = trackPointsToKeyframes('clip-trk', pts)
    expect(kfs.length).toBe(6)
    expect(kfs.filter((k) => k.property === 'x').length).toBe(3)
    expect(kfs.filter((k) => k.property === 'y').length).toBe(3)
  })

  it('compounds multiple clips and uncompounds them back to original tracks', () => {
    const proj = createStarterProject()
    const bgId = 'clip-demo-bg'
    const titleId = 'clip-demo-title'
    const { project: grouped, compoundClipId } = compoundClipsInProject(proj, [bgId, titleId])
    expect(compoundClipId).toBeTruthy()
    const compClip = grouped.tracks.flatMap((t) => t.clips).find((c) => c.id === compoundClipId)!
    expect(compClip.compoundChildren?.length).toBe(2)
    expect(grouped.tracks.flatMap((t) => t.clips).some((c) => c.id === bgId)).toBe(false)

    const { project: ungrouped, restoredIds } = uncompoundClipInProject(grouped, compoundClipId!)
    expect(restoredIds).toContain(bgId)
    expect(restoredIds).toContain(titleId)
    expect(ungrouped.tracks.flatMap((t) => t.clips).some((c) => c.id === bgId)).toBe(true)
    expect(ungrouped.tracks.flatMap((t) => t.clips).some((c) => c.id === titleId)).toBe(true)
  })

  it('exports and imports SRT and VTT captions cleanly', () => {
    const proj = createStarterProject()
    const srtOut = exportProjectCaptions(proj, 'srt')
    const vttOut = exportProjectCaptions(proj, 'vtt')
    expect(srtOut).toContain('00:00:00,400 --> 00:00:04,900')
    expect(vttOut.startsWith('WEBVTT')).toBe(true)
    expect(vttOut).toContain('00:00:00.400 --> 00:00:04.900')

    const parsedVtt = parseSrtCaptions(vttOut, 'track-text-1')
    expect(parsedVtt.length).toBe(1)
    expect(parsedVtt[0].start).toBeCloseTo(0.4, 2)
  })

  it('renders compound clip children at exact staggered offsets without early-shift bug and supports trim left/right', () => {
    const proj = createStarterProject()
    const earlyClip = createDefaultClip({
      id: 'early-txt',
      trackId: 'track-text-1',
      name: 'Early',
      kind: 'text',
      start: 0,
      duration: 1.5,
      text: { ...createStarterProject().tracks[3].clips[0].text!, content: 'EARLY_MSG' },
    })
    const delayedClip = createDefaultClip({
      id: 'delayed-txt',
      trackId: 'track-text-1',
      name: 'Delayed',
      kind: 'text',
      start: 2.0,
      duration: 2.0,
      text: { ...createStarterProject().tracks[3].clips[0].text!, content: 'DELAYED_MSG' },
    })
    proj.tracks[0].clips = []
    proj.tracks.find((t) => t.type === 'text')!.clips = [earlyClip, delayedClip]

    const { project: grouped, compoundClipId } = compoundClipsInProject(proj, ['early-txt', 'delayed-txt'])
    expect(compoundClipId).toBeTruthy()

    const drawnTexts: string[] = []
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn((txt: string) => drawnTexts.push(txt)),
      strokeText: vi.fn(),
      measureText: vi.fn(() => ({ width: 120 })),
    } as unknown as CanvasRenderingContext2D

    // At t=1.0s: EARLY_MSG is active (0..1.5), DELAYED_MSG (2.0..4.0) MUST NOT render yet
    renderProjectFrame(mockCtx, grouped, 1.0, createMediaCache(), null)
    expect(drawnTexts).toContain('EARLY_MSG')
    expect(drawnTexts).not.toContain('DELAYED_MSG')

    // At t=3.0s: DELAYED_MSG (2.0..4.0) MUST render, EARLY_MSG must NOT
    drawnTexts.length = 0
    renderProjectFrame(mockCtx, grouped, 3.0, createMediaCache(), null)
    expect(drawnTexts).toContain('DELAYED_MSG')
    expect(drawnTexts).not.toContain('EARLY_MSG')

    // Trim left & right helpers
    const baseProj = createStarterProject()
    const target = baseProj.tracks[0].clips[0] // 0..6
    const afterLeft = deleteLeftOfPlayhead(baseProj, target.id, 1.5)
    expect(afterLeft.tracks[0].clips[0].start).toBe(1.5)
    expect(afterLeft.tracks[0].clips[0].duration).toBe(4.5)
    const afterRight = deleteRightOfPlayhead(afterLeft, target.id, 4.0)
    expect(afterRight.tracks[0].clips[0].duration).toBe(2.5)
  })
})

describe('CapCut Web Plan Fixtures (F0–F5), Migration, Junction Transitions & Relink', () => {
  it('F0 blank project starts completely empty with zero demo media/clips/markers', () => {
    const f0 = createTestFixtureF0()
    expect(f0.schemaVersion).toBe(2)
    expect(f0.media.length).toBe(0)
    expect(f0.markers.length).toBe(0)
    expect(f0.tracks.flatMap((t) => t.clips).length).toBe(0)
    expect(getProjectDuration(f0)).toBe(0)
    expect(createBlankProject('9:16').width).toBe(1080)
  })

  it('F1 and F3 fixtures construct exact dimensions, Vietnamese text, and markers', () => {
    const f1 = createTestFixtureF1()
    expect(f1.width).toBe(1080)
    expect(f1.height).toBe(1920)
    expect(getProjectDuration(f1)).toBe(5)

    const f3 = createTestFixtureF3()
    expect(f3.markers.map((m) => m.time)).toEqual([1.5, 3.5])
    expect(f3.tracks.flatMap((t) => t.clips).some((c) => c.text?.content === 'Cà phê sáng ở Hà Nội')).toBe(true)
  })

  it('F2 junction transitions bind A|B without duplicating, update on split, and clean up on delete', () => {
    const f2 = createTestFixtureF2()
    const junctions = findTrackJunctions(f2)
    expect(junctions.length).toBe(1)
    expect(junctions[0].boundaryTime).toBe(5)

    const res1 = applyTransitionToJunction(f2, junctions[0].trackId, 'f2-clip-a', 'f2-clip-b', 'capcut.cross-dissolve', 'Cross Dissolve', 0.6)
    expect(res1.project.transitions?.length).toBe(1)

    // Applying again on the same junction replaces instead of stacking duplicates
    const res2 = applyTransitionToJunction(res1.project, junctions[0].trackId, 'f2-clip-a', 'f2-clip-b', 'capcut.flash-white', 'White Flash', 0.8)
    expect(res2.project.transitions?.length).toBe(1)
    expect(res2.project.transitions?.[0].transitionId).toBe('capcut.flash-white')

    // Updating duration and removing works cleanly
    const updated = updateJunctionTransition(res2.project, res2.transition!.id, { duration: 1.0 })
    expect(updated.transitions?.[0].duration).toBe(1.0)

    // Splitting A shifts leftClipId to the new right half of A
    const splitRes = splitClipAtTime(updated, 'f2-clip-a', 2.0)
    expect(splitRes.rightClipId).toBeTruthy()
    expect(splitRes.project.transitions?.[0].leftClipId).toBe(splitRes.rightClipId)

    // Deleting B cleans up the junction transition
    const afterDel = deleteClipFromProject(splitRes.project, 'f2-clip-b')
    expect(afterDel.transitions?.length).toBe(0)

    const removed = removeJunctionTransition(updated, res2.transition!.id)
    expect(removed.transitions?.length).toBe(0)
  })

  it('uses half-open [start, end) semantics so adjacent clips do not overlap at boundary', () => {
    expect(clipContainsTime(0, 5, 0)).toBe(true)
    expect(clipContainsTime(0, 5, 4.999)).toBe(true)
    expect(clipContainsTime(0, 5, 5)).toBe(false)
    expect(clipContainsTime(5, 5, 5)).toBe(true)
  })

  it('F4 parses SRT, VTT, ASS, LRC with Vietnamese UTF-8 and merges adjacent captions', () => {
    const srtRes = parseCaptionsFile(SAMPLE_CAPTIONS_F4.srt, 'test.srt', 'tr-t')
    expect(srtRes.format).toBe('srt')
    expect(srtRes.clips.length).toBe(2)
    expect(srtRes.clips[0].text?.content).toContain('Hà Nội')

    const vttRes = parseCaptionsFile(SAMPLE_CAPTIONS_F4.vtt, 'test.vtt', 'tr-t')
    expect(vttRes.format).toBe('vtt')
    expect(vttRes.clips.length).toBe(2)

    const assRes = parseCaptionsFile(SAMPLE_CAPTIONS_F4.ass, 'test.ass', 'tr-t')
    expect(assRes.format).toBe('ass')
    expect(assRes.clips.length).toBe(2)
    expect(assRes.warnings.length).toBeGreaterThan(0)

    const lrcRes = parseCaptionsFile(SAMPLE_CAPTIONS_F4.lrc, 'song.lrc', 'tr-t')
    expect(lrcRes.format).toBe('lrc')
    expect(lrcRes.clips.length).toBe(2)

    const badRes = parseCaptionsFile(SAMPLE_CAPTIONS_F4.invalid, 'bad.srt', 'tr-t')
    expect(badRes.clips.length).toBe(0)

    const proj = createBlankProject()
    proj.tracks.push({ id: 'tr-t', name: 'Text', type: 'text', muted: false, hidden: false, locked: false, clips: srtRes.clips })
    const merged = mergeAdjacentTextClips(proj, srtRes.clips[0].id, srtRes.clips[1].id)
    expect(merged.tracks[1].clips.length).toBe(1)
    expect(merged.tracks[1].clips[0].text?.content).toContain('Xin chào buổi sáng')
    expect(merged.tracks[1].clips[0].text?.content).toContain('nhiều nắng')
  })

  it('F5 migrates legacy project idempotently, preserves unknown fields, and relinks missing media', () => {
    const rawF5 = createLegacyProjectFixtureF5()
    const mig1 = migrateProjectToV2(rawF5)
    expect(mig1.migrated).toBe(true)
    expect(mig1.project.schemaVersion).toBe(2)
    expect(mig1.project.unknownFields?.customLegacyPluginData).toEqual({ preserveMe: true, version: '0.9' })
    expect(mig1.warnings.length).toBeGreaterThan(0)

    // Idempotent second pass
    const mig2 = migrateProjectToV2(mig1.project)
    expect(mig2.migrated).toBe(false)
    expect(mig2.project.tracks.length).toBe(mig1.project.tracks.length)

    // Relink preserves clip timing & legacy transitionIn
    const relinked = relinkMediaAsset(mig1.project, 'missing-media-1', '/api/media/recovered.mp4', 'recovered.mp4', 8)
    expect(relinked.media[0].src).toBe('/api/media/recovered.mp4')
    expect(relinked.tracks[0].clips[0].src).toBe('/api/media/recovered.mp4')
    expect(relinked.tracks[0].clips[0].duration).toBe(4)
    expect(relinked.tracks[0].clips[0].transitionIn?.id).toBe('capcut.cross-dissolve')
  })

  it('resolves local blob aliases before remote URLs and caches decoded AudioBuffer across calls', async () => {
    clearLocalMediaBlobAliases()
    clearAudioBufferCache()

    registerLocalMediaBlobUrl('/api/media/demo-video.mp4', 'blob:fast-local-video')
    expect(resolveFastMediaSrc('/api/media/demo-video.mp4')).toBe('blob:fast-local-video')
    expect(resolveFastMediaSrc('/api/media/uncached.mp4')).toBe('/api/media/uncached.mp4')

    const fakeBuffer = { duration: 2, sampleRate: 44100, getChannelData: () => new Float32Array(100) } as unknown as AudioBuffer
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: { get: () => '128' },
      arrayBuffer: async () => new ArrayBuffer(128),
    }))
    class FakeAudioCtx {
      decodeAudioData = vi.fn(async () => fakeBuffer)
      close = vi.fn(async () => {})
    }

    vi.stubGlobal('fetch', fetchMock)
    const prevAudioCtx = window.AudioContext
    ;(window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioCtx
    try {
      const first = await decodeAudioFromSrc('/api/media/demo-video.mp4')
      const second = await decodeAudioFromSrc('blob:fast-local-video')
      expect(first).toBe(fakeBuffer)
      expect(second).toBe(fakeBuffer)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(fetchMock).toHaveBeenCalledWith('blob:fast-local-video', undefined)
    } finally {
      ;(window as unknown as { AudioContext: unknown }).AudioContext = prevAudioCtx
      vi.unstubAllGlobals()
      clearLocalMediaBlobAliases()
      clearAudioBufferCache()
    }
  })
})
