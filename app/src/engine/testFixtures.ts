import { createDefaultClip, DEFAULT_TEXT_STYLE, type MediaAsset, type Project } from '../types/editor'
import { createBlankProject, migrateProjectToV2 } from './projectUtils'
import { generateSfxUrl } from './sampleGenerator'

export function createGridSquareImageDataUrl(size = 1080): string {
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.fillStyle = '#1e293b'
        ctx.fillRect(0, 0, size, size)
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)'
        ctx.lineWidth = 3
        for (let x = 0; x <= size; x += size / 6) {
          ctx.beginPath()
          ctx.moveTo(x, 0)
          ctx.lineTo(x, size)
          ctx.stroke()
        }
        for (let y = 0; y <= size; y += size / 6) {
          ctx.beginPath()
          ctx.moveTo(0, y)
          ctx.lineTo(size, y)
          ctx.stroke()
        }
        ctx.fillStyle = '#f8fafc'
        ctx.font = 'bold 48px Inter, sans-serif'
        ctx.fillText('TL', 36, 72)
        ctx.fillText('TR', size - 108, 72)
        ctx.fillText('BL', 36, size - 40)
        ctx.fillText('BR', size - 108, size - 40)
        ctx.fillStyle = '#00E5FF'
        ctx.textAlign = 'center'
        ctx.fillText('F1 1080×1080', size / 2, size / 2)
        return canvas.toDataURL('image/png')
      }
    } catch {
      // fallback to svg in jsdom
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="#1e293b"/><rect x="4" y="4" width="${size - 8}" height="${size - 8}" fill="none" stroke="#38bdf8" stroke-width="6"/><text x="40" y="72" fill="#fff" font-size="48" font-family="sans-serif">TL</text><text x="${size - 100}" y="72" fill="#fff" font-size="48" font-family="sans-serif">TR</text><text x="${size / 2}" y="${size / 2}" text-anchor="middle" fill="#00E5FF" font-size="52" font-family="sans-serif">F1 1080x1080</text></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

export function createTransparentBadgeDataUrl(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160"><circle cx="80" cy="80" r="64" fill="rgba(0,196,204,0.85)" stroke="#ffffff" stroke-width="6"/><text x="160" y="92" fill="#ffffff" font-family="sans-serif" font-weight="800" font-size="32">PNG</text></svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

export function createTestFixtureF0(): Project {
  return createBlankProject('16:9', 'F0 · Dự án trống')
}

export function createTestFixtureF1(): Project {
  const base = createBlankProject('9:16', 'F1 · Khung dọc 9:16')
  const imgUrl = createGridSquareImageDataUrl(1080)
  const asset: MediaAsset = {
    id: 'f1-square-1080',
    name: 'F1_Grid_1080x1080.png',
    kind: 'image',
    src: imgUrl,
    duration: 5,
    width: 1080,
    height: 1080,
    thumbnail: imgUrl,
    origin: 'demo',
    status: 'ready',
    createdAt: new Date().toISOString(),
  }
  base.media = [asset]
  base.tracks[0].clips = [
    createDefaultClip({
      id: 'f1-clip-1',
      trackId: base.tracks[0].id,
      name: asset.name,
      kind: 'image',
      mediaId: asset.id,
      src: imgUrl,
      start: 0,
      duration: 5,
    }),
  ]
  return base
}

export function createTestFixtureF2(): Project {
  const base = createBlankProject('16:9', 'F2 · Hai clip 5s (30fps)')
  const frameSvg = (label: string, bg: string) =>
    `data:image/svg+xml;utf8,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="1920" height="1080" fill="${bg}"/><text x="960" y="540" text-anchor="middle" fill="#ffffff" font-size="120" font-family="monospace" font-weight="bold">${label}</text></svg>`
    )}`
  const urlA = frameSvg('CLIP A · 000-150', '#0f172a')
  const urlB = frameSvg('CLIP B · 150-300', '#1e1b4b')
  const beep = generateSfxUrl('sfx-bell')

  const assetA: MediaAsset = {
    id: 'f2-asset-a',
    name: 'F2_Clip_A_30fps.png',
    kind: 'image',
    src: urlA,
    duration: 5,
    width: 1920,
    height: 1080,
    thumbnail: urlA,
    origin: 'demo',
    status: 'ready',
    createdAt: new Date().toISOString(),
  }
  const assetB: MediaAsset = {
    id: 'f2-asset-b',
    name: 'F2_Clip_B_30fps.png',
    kind: 'image',
    src: urlB,
    duration: 5,
    width: 1920,
    height: 1080,
    thumbnail: urlB,
    origin: 'demo',
    status: 'ready',
    createdAt: new Date().toISOString(),
  }
  const beepAsset: MediaAsset = {
    id: 'f2-beep',
    name: 'F2_Beep_Sync.wav',
    kind: 'audio',
    src: beep.url,
    duration: beep.duration,
    waveform: beep.waveform,
    origin: 'demo',
    status: 'ready',
    createdAt: new Date().toISOString(),
  }

  base.media = [assetA, assetB, beepAsset]
  base.tracks = [
    {
      id: 'track-video-main',
      name: 'Video chính',
      type: 'video',
      muted: false,
      hidden: false,
      locked: false,
      clips: [
        createDefaultClip({
          id: 'f2-clip-a',
          trackId: 'track-video-main',
          name: 'Clip A (5s)',
          kind: 'image',
          mediaId: assetA.id,
          src: urlA,
          start: 0,
          duration: 5,
        }),
        createDefaultClip({
          id: 'f2-clip-b',
          trackId: 'track-video-main',
          name: 'Clip B (5s)',
          kind: 'image',
          mediaId: assetB.id,
          src: urlB,
          start: 5,
          duration: 5,
        }),
      ],
    },
    {
      id: 'track-audio-1',
      name: 'Âm thanh',
      type: 'audio',
      muted: false,
      hidden: false,
      locked: false,
      clips: [
        createDefaultClip({
          id: 'f2-beep-clip',
          trackId: 'track-audio-1',
          name: 'Beep đồng bộ',
          kind: 'audio',
          mediaId: beepAsset.id,
          src: beep.url,
          start: 2,
          duration: beep.duration,
          waveform: beep.waveform,
        }),
      ],
    },
  ]
  return base
}

export function createTestFixtureF3(): Project {
  const f2 = createTestFixtureF2()
  const overlayUrl = createTransparentBadgeDataUrl()
  const music = generateSfxUrl('sfx-lofi-beat')
  const overlayAsset: MediaAsset = {
    id: 'f3-overlay-png',
    name: 'Overlay_Transparent.svg',
    kind: 'image',
    src: overlayUrl,
    duration: 4,
    width: 320,
    height: 160,
    thumbnail: overlayUrl,
    origin: 'demo',
    status: 'ready',
    createdAt: new Date().toISOString(),
  }
  const musicAsset: MediaAsset = {
    id: 'f3-music',
    name: 'Nhạc nền 6s',
    kind: 'audio',
    src: music.url,
    duration: 6,
    waveform: music.waveform,
    origin: 'demo',
    status: 'ready',
    createdAt: new Date().toISOString(),
  }

  return {
    ...f2,
    name: 'F3 · Đa lớp tiếng Việt',
    media: [...f2.media, overlayAsset, musicAsset],
    markers: [
      { id: 'f3-mk-1', time: 1.5, label: 'Mốc 1.5s', color: '#00C4CC' },
      { id: 'f3-mk-2', time: 3.5, label: 'Mốc 3.5s', color: '#f43f5e' },
    ],
    tracks: [
      f2.tracks[0],
      {
        id: 'track-overlay-1',
        name: 'Lớp phủ',
        type: 'overlay',
        muted: false,
        hidden: false,
        locked: false,
        clips: [
          createDefaultClip({
            id: 'f3-overlay-clip',
            trackId: 'track-overlay-1',
            name: 'Ảnh trong suốt',
            kind: 'image',
            mediaId: overlayAsset.id,
            src: overlayUrl,
            start: 1,
            duration: 4,
            scale: 40,
            x: 35,
            y: -25,
          }),
        ],
      },
      {
        id: 'track-text-1',
        name: 'Văn bản',
        type: 'text',
        muted: false,
        hidden: false,
        locked: false,
        clips: [
          createDefaultClip({
            id: 'f3-text-clip',
            trackId: 'track-text-1',
            name: 'Cà phê sáng ở Hà Nội',
            kind: 'text',
            start: 0.5,
            duration: 4.5,
            y: -30,
            text: {
              ...DEFAULT_TEXT_STYLE,
              content: 'Cà phê sáng ở Hà Nội',
              fontSize: 64,
            },
          }),
        ],
      },
      {
        id: 'track-audio-1',
        name: 'Âm thanh',
        type: 'audio',
        muted: false,
        hidden: false,
        locked: false,
        clips: [
          createDefaultClip({
            id: 'f3-music-clip',
            trackId: 'track-audio-1',
            name: 'Nhạc nền 6s',
            kind: 'audio',
            mediaId: musicAsset.id,
            src: music.url,
            start: 0,
            duration: 6,
            waveform: music.waveform,
          }),
        ],
      },
    ],
  }
}

export const SAMPLE_CAPTIONS_F4 = {
  srt: `1\n00:00:00,500 --> 00:00:02,800\nXin chào buổi sáng ở Hà Nội\n\n2\n00:00:03,100 --> 00:00:05,400\nHôm nay trời mát và nhiều nắng`,
  vtt: `WEBVTT\n\n00:00:00.500 --> 00:00:02.800\nXin chào buổi sáng ở Hà Nội\n\n00:00:03.100 --> 00:00:05.400\nHôm nay trời mát và nhiều nắng`,
  ass: `[Script Info]\nTitle: F4 Test\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.50,0:00:02.80,Default,,0,0,0,,{\\b1}Xin chào{\\b0} buổi sáng ở Hà Nội\nDialogue: 0,0:00:03.10,0:00:05.40,Default,,0,0,0,,Hôm nay trời mát`,
  lrc: `[00:00.50]Xin chào buổi sáng ở Hà Nội\n[00:03.10]Hôm nay trời mát và nhiều nắng`,
  invalid: `NOT A SUBTITLE FILE\nRandom text without timestamps`,
}

export function createLegacyProjectFixtureF5(): Record<string, unknown> {
  return {
    id: 'legacy-f5-proj',
    name: 'F5 · Dự án định dạng cũ',
    aspectRatio: '16:9',
    width: 1920,
    height: 1080,
    fps: 30,
    customLegacyPluginData: { preserveMe: true, version: '0.9' },
    media: [
      {
        id: 'missing-media-1',
        name: 'clip_bi_mat_lien_ket.mp4',
        kind: 'video',
        src: '/api/media/nonexistent-file-404.mp4',
        duration: 4,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    tracks: [
      {
        id: 'tr-v',
        name: 'Main Video',
        type: 'video',
        muted: false,
        hidden: false,
        locked: false,
        clips: [
          {
            id: 'f5-clip-1',
            trackId: 'tr-v',
            name: 'Clip mất nguồn',
            kind: 'video',
            mediaId: 'missing-media-1',
            src: '/api/media/nonexistent-file-404.mp4',
            start: 0,
            duration: 4,
            transitionIn: { id: 'capcut.cross-dissolve', name: 'Cross Dissolve', duration: 0.7 },
          },
        ],
      },
      {
        id: 'tr-t',
        name: 'Text',
        type: 'text',
        muted: false,
        hidden: true,
        locked: true,
        clips: [
          {
            id: 'f5-text-1',
            trackId: 'tr-t',
            name: 'Chữ phông thiếu',
            kind: 'text',
            start: 0.5,
            duration: 3,
            text: {
              ...DEFAULT_TEXT_STYLE,
              content: 'Kiểm tra phông thiếu',
              fontFamily: 'NonExistentCustomFont, sans-serif',
            },
          },
        ],
      },
    ],
    markers: [{ id: 'mk-old', time: 2, label: 'Mốc cũ', color: '#00E5FF' }],
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

export function createMigratedFixtureF5(): Project {
  return migrateProjectToV2(createLegacyProjectFixtureF5()).project
}
