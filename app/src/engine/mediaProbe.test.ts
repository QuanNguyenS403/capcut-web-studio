import { describe, expect, it, vi } from 'vitest'
import {
  formatAssetDurationBadge,
  parseEbmlDuration,
  parseIsoBmffDuration,
  probeMediaMetadata,
} from './mediaProbe'
import { createBlankProject, syncMediaAssetMetadata } from './projectUtils'
import { createDefaultClip } from '../types/editor'
import { uploadMediaWithProgress } from './db'

function makeBox(type: string, payload: Uint8Array): ArrayBuffer {
  const total = 8 + payload.byteLength
  const ab = new ArrayBuffer(total)
  const buf = new Uint8Array(ab)
  const view = new DataView(ab)
  view.setUint32(0, total, false)
  for (let i = 0; i < 4; i++) buf[4 + i] = type.charCodeAt(i)
  buf.set(payload, 8)
  return ab
}

function buildSyntheticMp4(durationSeconds: number, timescale = 1000, moovAtEnd = true): Blob {
  const ftyp = makeBox('ftyp', new Uint8Array([0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 1, 0x69, 0x73, 0x6f, 0x6d]))
  const mdat = makeBox('mdat', new Uint8Array(2048))

  // mvhd v0: 20 bytes minimum (version/flags=4, ctime=4, mtime=4, timescale=4, duration=4)
  const mvhdPayload = new Uint8Array(100)
  const dv = new DataView(mvhdPayload.buffer)
  dv.setUint8(0, 0) // version 0
  dv.setUint32(12, timescale, false)
  dv.setUint32(16, Math.round(durationSeconds * timescale), false)
  const mvhd = makeBox('mvhd', mvhdPayload)
  const moov = makeBox('moov', new Uint8Array(mvhd))

  return moovAtEnd ? new Blob([ftyp, mdat, moov], { type: 'video/mp4' }) : new Blob([ftyp, moov, mdat], { type: 'video/mp4' })
}

function buildSyntheticWebm(durationMs: number): Blob {
  // EBML header + Segment + Info(TimecodeScale=1_000_000, Duration=float64)
  const infoBody = new Uint8Array(3 + 1 + 3 + 2 + 1 + 8)
  let p = 0
  // TimecodeScale 0x2AD7B1, size=3 (0x83), value=1_000_000 (0x0F4240)
  infoBody[p++] = 0x2a
  infoBody[p++] = 0xd7
  infoBody[p++] = 0xb1
  infoBody[p++] = 0x83
  infoBody[p++] = 0x0f
  infoBody[p++] = 0x42
  infoBody[p++] = 0x40
  // Duration 0x4489, size=8 (0x88), float64 big-endian
  infoBody[p++] = 0x44
  infoBody[p++] = 0x89
  infoBody[p++] = 0x88
  const dv = new DataView(infoBody.buffer)
  dv.setFloat64(p, durationMs, false)

  const header = new Uint8Array([
    0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 0x01,
    0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, // Segment unknown size
    0x15, 0x49, 0xa9, 0x66, 0x80 | infoBody.byteLength, // Info
  ])
  return new Blob([header.buffer as ArrayBuffer, infoBody.buffer as ArrayBuffer], { type: 'video/webm' })
}

describe('Multi-layer Media Duration Probe & Clip Sync', () => {
  it('parses exact 10-minute (600s) MP4 duration even when moov atom is placed at EOF', async () => {
    const mp4 = buildSyntheticMp4(600.5, 1000, true)
    const dur = await parseIsoBmffDuration(mp4)
    expect(dur).toBe(600.5)
  })

  it('parses 64-bit mvhd v1 duration for very long/high-timescale MP4 files', async () => {
    const ftyp = makeBox('ftyp', new Uint8Array([0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 1]))
    const mvhdPayload = new Uint8Array(112)
    const dv = new DataView(mvhdPayload.buffer)
    dv.setUint8(0, 1) // version 1 (64-bit)
    dv.setUint32(20, 90000, false)
    const ticks = BigInt(600) * BigInt(90000)
    dv.setUint32(24, Number(ticks >> 32n), false)
    dv.setUint32(28, Number(ticks & 0xffffffffn), false)
    const moov = makeBox('moov', new Uint8Array(makeBox('mvhd', mvhdPayload)))
    const dur = await parseIsoBmffDuration(new Blob([ftyp, moov]))
    expect(dur).toBe(600)
  })

  it('parses WebM/MKV EBML duration accurately (612.34s)', async () => {
    const webm = buildSyntheticWebm(612_340)
    const dur = await parseEbmlDuration(webm)
    expect(dur).toBe(612.34)
  })

  it('resolves full 10-minute duration via container header when DOM <video> fails or errors', async () => {
    const origCreate = document.createElement.bind(document)
    const spy = vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreate(tagName)
      if (tagName === 'video') {
        queueMicrotask(() => {
          el.onerror?.(new Event('error') as unknown as Event)
        })
      }
      return el
    }) as typeof document.createElement)

    try {
      const mp4 = buildSyntheticMp4(600, 1000, true)
      const res = await probeMediaMetadata('video', 'blob:mock-10min', mp4, {
        timeoutMs: 1000,
        containerGraceMs: 200,
      })
      expect(res.verified).toBe(true)
      expect(res.duration).toBe(600)
    } finally {
      spy.mockRestore()
    }
  })

  it('resolves Infinity duration on WebM streams via 1e101 seek + durationchange workaround', async () => {
    const origCreate = document.createElement.bind(document)
    const spy = vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreate(tagName)
      if (tagName === 'video') {
        let currentDur = Infinity
        let curTime = 0
        Object.defineProperty(el, 'duration', {
          configurable: true,
          get: () => currentDur,
        })
        Object.defineProperty(el, 'currentTime', {
          configurable: true,
          get: () => curTime,
          set: (v: number) => {
            curTime = v
            if (v > 1e10) {
              currentDur = 605.25
              queueMicrotask(() => {
                el.ondurationchange?.(new Event('durationchange'))
              })
            }
          },
        })
        queueMicrotask(() => {
          el.onloadedmetadata?.(new Event('loadedmetadata'))
        })
      }
      return el
    }) as typeof document.createElement)

    try {
      const res = await probeMediaMetadata('video', 'blob:mock-inf', undefined, {
        timeoutMs: 2000,
        containerGraceMs: 2000,
      })
      expect(res.verified).toBe(true)
      expect(res.duration).toBe(605.25)
    } finally {
      spy.mockRestore()
    }
  })

  it('syncMediaAssetMetadata upgrades provisional 5s uploaded clips to 600s while preserving user-trimmed clips', () => {
    const proj = createBlankProject('16:9', 'Sync Test')
    proj.media = [
      {
        id: 'm1',
        name: 'long-10min.mp4',
        kind: 'video',
        src: 'blob:m1',
        duration: 5,
        durationVerified: false,
        origin: 'uploaded',
        status: 'ready',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'm2',
        name: 'trimmed-600s.mp4',
        kind: 'video',
        src: 'blob:m2',
        duration: 600,
        durationVerified: true,
        origin: 'uploaded',
        status: 'ready',
        createdAt: new Date().toISOString(),
      },
    ]
    proj.tracks[0].clips = [
      createDefaultClip({
        id: 'c-provisional',
        trackId: proj.tracks[0].id,
        name: 'long-10min.mp4',
        kind: 'video',
        mediaId: 'm1',
        src: 'blob:m1',
        start: 0,
        duration: 5,
        durationVerified: false,
      }),
      createDefaultClip({
        id: 'c-trimmed',
        trackId: proj.tracks[0].id,
        name: 'trimmed-600s.mp4',
        kind: 'video',
        mediaId: 'm2',
        src: 'blob:m2',
        start: 0,
        duration: 12,
        sourceDuration: 600,
        durationVerified: true,
      }),
    ]

    const synced1 = syncMediaAssetMetadata(proj, 'm1', {
      oldSrc: 'blob:m1',
      newSrc: '/api/media/long-10min.mp4',
      duration: 600,
      durationVerified: true,
      width: 1920,
      height: 1080,
    })
    expect(synced1.media[0].duration).toBe(600)
    expect(synced1.media[0].durationVerified).toBe(true)
    expect(synced1.tracks[0].clips[0].src).toBe('/api/media/long-10min.mp4')
    expect(synced1.tracks[0].clips[0].duration).toBe(600)
    expect(synced1.tracks[0].clips[0].sourceDuration).toBe(600)
    expect(synced1.tracks[0].clips[0].durationVerified).toBe(true)

    const synced2 = syncMediaAssetMetadata(synced1, 'm2', {
      oldSrc: 'blob:m2',
      newSrc: '/api/media/trimmed-600s.mp4',
      duration: 600,
      durationVerified: true,
    })
    expect(synced2.tracks[0].clips[1].duration).toBe(12)
    expect(synced2.tracks[0].clips[1].src).toBe('/api/media/trimmed-600s.mp4')
  })

  it('formats short and long asset durations cleanly', () => {
    expect(formatAssetDurationBadge(5)).toBe('5.0s')
    expect(formatAssetDurationBadge(600)).toBe('10:00')
    expect(formatAssetDurationBadge(3665)).toBe('1:01:05')
  })

  it('uploads chunked media concurrently and forwards X-Media-Verified metadata headers', async () => {
    const OrigXHR = globalThis.XMLHttpRequest
    let inFlight = 0
    let maxInFlight = 0
    const seenHeaders: Array<Record<string, string>> = []

    class MockXHR {
      headers: Record<string, string> = {}
      timeout = 0
      status = 200
      responseText = ''
      upload: { onprogress?: (ev: { lengthComputable: boolean; loaded: number; total: number }) => void } = {}
      onload?: () => void
      onerror?: () => void
      ontimeout?: () => void
      onabort?: () => void
      open() {}
      setRequestHeader(k: string, v: string) {
        this.headers[k] = v
      }
      abort() {
        this.onabort?.()
      }
      send(body: Blob) {
        inFlight++
        if (inFlight > maxInFlight) maxInFlight = inFlight
        seenHeaders.push({ ...this.headers })
        const chunkIdx = Number(this.headers['X-Chunk-Index'] ?? '0')
        const totalChunks = Number(this.headers['X-Total-Chunks'] ?? '1')
        setTimeout(() => {
          this.upload.onprogress?.({ lengthComputable: true, loaded: body.size, total: body.size })
          inFlight--
          const isLastCompleted = seenHeaders.length === totalChunks && inFlight === 0
          this.responseText = JSON.stringify(
            isLastCompleted
              ? { complete: true, media: { url: '/api/media/fast.mp4', duration: 600, width: 1080, height: 1920 } }
              : { complete: false, receivedChunk: chunkIdx, totalChunks }
          )
          this.onload?.()
        }, chunkIdx === 0 ? 20 : 5)
      }
    }

    globalThis.XMLHttpRequest = MockXHR as unknown as typeof XMLHttpRequest
    try {
      const payload = new Uint8Array(256 * 1024)
      const file = new File([payload], 'parallel-fast.mp4', { type: 'video/mp4' })
      const res = await uploadMediaWithProgress(file, {
        chunkSizeBytes: 64 * 1024,
        concurrency: 3,
        localUrl: 'blob:parallel-fast',
        verifiedMeta: { duration: 600, width: 1080, height: 1920, hasAudio: true },
      })
      expect(res.storedLocally).toBe(true)
      expect(res.url).toBe('/api/media/fast.mp4')
      expect(res.mediaMeta?.duration).toBe(600)
      expect(maxInFlight).toBe(3)
      expect(seenHeaders[0]['X-Media-Verified']).toBe('1')
      expect(seenHeaders[0]['X-Media-Duration']).toBe('600')
      expect(seenHeaders[0]['X-Media-Width']).toBe('1080')
      expect(seenHeaders[0]['X-Media-Height']).toBe('1920')
    } finally {
      globalThis.XMLHttpRequest = OrigXHR
    }
  })
})
