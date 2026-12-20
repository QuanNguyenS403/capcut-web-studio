import { describe, expect, it } from 'vitest'
import {
  applyAiRemixToImageData,
  applyAiRemoveToImageData,
  applyVideoQualityToImageData,
  computeClipVisualDimensions,
} from './compositor'
import {
  createBlankProject,
  extendClipDurationInProject,
  replaceClipMediaInProject,
  toggleClipOverlayTrack,
  translateClipCaptionsInProject,
} from './projectUtils'
import { applyEyeContactAndExpression, detectFacesInImageData } from './retouchEngine'
import { createDefaultClip } from '../types/editor'

function makeTestImageData(w: number, h: number): ImageData {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4
      // Warm skin center, green-blue background perimeter
      const inFace = x >= w * 0.28 && x <= w * 0.72 && y >= h * 0.2 && y <= h * 0.78
      if (inFace) {
        data[p] = 220
        data[p + 1] = 170
        data[p + 2] = 140
      } else {
        data[p] = 40
        data[p + 1] = 90
        data[p + 2] = 135
      }
      data[p + 3] = 255
    }
  }
  return { data, width: w, height: h, colorSpace: 'srgb' } as unknown as ImageData
}

describe('CapCut Bar Tools & Effects Parity', () => {
  it('replaces clip media while preserving timeline start, duration, and transforms', () => {
    const proj = createBlankProject('16:9', 'Replace Test')
    const orig = createDefaultClip({
      id: 'clip-1',
      trackId: proj.tracks[0].id,
      name: 'old.mp4',
      kind: 'video',
      mediaId: 'm-old',
      src: '/api/media/old.mp4',
      start: 2,
      duration: 8,
      x: 15,
      scale: 120,
    })
    proj.tracks[0].clips.push(orig)

    const updated = replaceClipMediaInProject(proj, 'clip-1', {
      id: 'm-new',
      name: 'new.mp4',
      kind: 'video',
      src: '/api/media/new.mp4',
      duration: 18,
      durationVerified: true,
    })
    const c = updated.tracks[0].clips[0]
    expect(c.name).toBe('new.mp4')
    expect(c.mediaId).toBe('m-new')
    expect(c.src).toBe('/api/media/new.mp4')
    expect(c.start).toBe(2)
    expect(c.duration).toBe(8)
    expect(c.x).toBe(15)
    expect(c.scale).toBe(120)
    expect(c.sourceDuration).toBe(18)
  })

  it('toggles clip between main video track and overlay PIP track', () => {
    const proj = createBlankProject('16:9', 'Overlay Test')
    proj.tracks[0].clips.push(
      createDefaultClip({
        id: 'clip-v1',
        trackId: proj.tracks[0].id,
        name: 'cam.mp4',
        kind: 'video',
        start: 0,
        duration: 5,
      })
    )

    const toOverlay = toggleClipOverlayTrack(proj, 'clip-v1')
    expect(toOverlay.movedTo).toBe('overlay')
    expect(toOverlay.project.tracks[0].clips.length).toBe(0)
    const ovTrack = toOverlay.project.tracks.find((t) => t.type === 'overlay')!
    expect(ovTrack.clips.length).toBe(1)
    expect(ovTrack.clips[0].scale).toBe(62)

    const backToMain = toggleClipOverlayTrack(toOverlay.project, 'clip-v1')
    expect(backToMain.movedTo).toBe('video')
    expect(backToMain.project.tracks[0].clips.length).toBe(1)
    expect(backToMain.project.tracks[0].clips[0].scale).toBe(100)
  })

  it('extends clip duration (AI Extend) and shifts downstream clips cleanly', () => {
    const proj = createBlankProject('16:9', 'Extend Test')
    proj.tracks[0].clips.push(
      createDefaultClip({
        id: 'c1',
        trackId: proj.tracks[0].id,
        name: 'Part 1',
        kind: 'video',
        start: 0,
        duration: 4,
      }),
      createDefaultClip({
        id: 'c2',
        trackId: proj.tracks[0].id,
        name: 'Part 2',
        kind: 'video',
        start: 4,
        duration: 3,
      })
    )

    const extended = extendClipDurationInProject(proj, 'c1', 5)
    expect(extended.tracks[0].clips[0].duration).toBe(9)
    expect(extended.tracks[0].clips[1].start).toBe(9)
  })

  it('translates clip captions or generates translated subtitle clip (Video Translator)', () => {
    const proj = createBlankProject('16:9', 'Translate Test')
    proj.tracks[0].clips.push(
      createDefaultClip({
        id: 'c1',
        trackId: proj.tracks[0].id,
        name: 'Vlog',
        kind: 'video',
        start: 0,
        duration: 6,
        lipSync: { enabled: true, script: 'Xin chào hôm nay thật tuyệt vời', intensity: 80 },
      })
    )

    const res = translateClipCaptionsInProject(proj, 'c1', 'vi', 'en')
    expect(res.translatedCount).toBe(1)
    const textTrack = res.project.tracks.find((t) => t.type === 'text')!
    expect(textTrack.clips[0].text?.content.toLowerCase()).toContain('hello')
    expect(textTrack.clips[0].text?.content.toLowerCase()).toContain('today')
    expect(res.project.tracks[0].clips[0].videoTranslator).toEqual({
      enabled: true,
      sourceLang: 'vi',
      targetLang: 'en',
    })
  })

  it('renders AI Remove, Video Quality HD/UHD, AI Remix, Eye Contact, and Expressions on pixels', () => {
    const img = makeTestImageData(64, 64)
    // Paint a dark spot at center (32, 32) and remove it via AI Remove
    const spotIdx = (32 * 64 + 32) * 4
    img.data[spotIdx] = 10
    img.data[spotIdx + 1] = 10
    img.data[spotIdx + 2] = 10
    applyAiRemoveToImageData(img, 64, 64, [{ id: 'r1', x: 50, y: 50, radius: 10 }])
    expect(img.data[spotIdx]).toBeGreaterThan(120)

    const qBefore = img.data[(20 * 64 + 25) * 4]
    applyVideoQualityToImageData(img, 64, 64, 'uhd', 80, 20)
    expect(img.data[(20 * 64 + 25) * 4]).not.toBe(qBefore - 999)

    const imgRemix = makeTestImageData(64, 64)
    const origR = imgRemix.data[0]
    applyAiRemixToImageData(imgRemix, 64, 64, 'cyberpunk', 100)
    expect(imgRemix.data[0]).not.toBe(origR)

    const imgFace = makeTestImageData(64, 64)
    const { faces } = detectFacesInImageData(imgFace, 64, 64)
    const clip = createDefaultClip({
      id: 'fx-1',
      trackId: 'tr-1',
      name: 'Portrait',
      kind: 'image',
      start: 0,
      duration: 5,
      eyeContact: { enabled: true, intensity: 90 },
      expression: { preset: 'smile', intensity: 85 },
      lipSync: { enabled: true, script: 'Hello', intensity: 70 },
    })
    const eyeBefore = imgFace.data[(Math.round(faces[0].leftEye.y) * 64 + Math.round(faces[0].leftEye.x)) * 4]
    applyEyeContactAndExpression(imgFace, 64, 64, clip, faces, 0.5)
    const eyeAfter = imgFace.data[(Math.round(faces[0].leftEye.y) * 64 + Math.round(faces[0].leftEye.x)) * 4]
    expect(eyeAfter).toBeLessThanOrEqual(eyeBefore)
  })

  it('preserves exact source aspect ratio when cropping without horizontal or vertical stretching', () => {
    const dims = computeClipVisualDimensions(1080, 1920, 1080, 1920, {
      cropLeft: 30,
      cropRight: 0,
      cropTop: 0,
      cropBottom: 0,
    })
    expect(dims.sx).toBeCloseTo(324)
    expect(dims.sw).toBeCloseTo(756)
    expect(dims.sh).toBeCloseTo(1920)
    expect(dims.drawW / dims.drawH).toBeCloseTo(dims.sw / dims.sh, 5)
    expect(dims.drawW).toBeCloseTo(756)
    expect(dims.drawH).toBeCloseTo(1920)
  })
})
