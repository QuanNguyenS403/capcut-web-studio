export interface MediaProbeResult {
  duration: number | null
  verified: boolean
  width?: number
  height?: number
}

function readAscii(view: DataView, start: number, len: number): string {
  let out = ''
  const end = Math.min(view.byteLength, start + len)
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(view.getUint8(i))
  }
  return out
}

async function readBlobSlice(blob: Blob, start: number, end: number): Promise<Uint8Array> {
  const safeStart = Math.max(0, start)
  const safeEnd = Math.min(blob.size, end)
  if (safeEnd <= safeStart) return new Uint8Array(0)
  const slice = blob.slice(safeStart, safeEnd)
  if (typeof slice.arrayBuffer === 'function') {
    return new Uint8Array(await slice.arrayBuffer())
  }
  if (typeof FileReader !== 'undefined') {
    const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve((reader.result as ArrayBuffer) || new ArrayBuffer(0))
      reader.onerror = () => reject(reader.error || new Error('FileReader failed'))
      reader.readAsArrayBuffer(slice)
    })
    return new Uint8Array(buf)
  }
  return new Uint8Array(0)
}

function parseMvhdPayload(bytes: Uint8Array): { timescale: number; duration: number | null } | null {
  if (bytes.byteLength < 20) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const version = view.getUint8(0)
  if (version === 0 && bytes.byteLength >= 20) {
    const timescale = view.getUint32(12, false)
    const rawDur = view.getUint32(16, false)
    if (timescale === 0) return null
    if (rawDur === 0 || rawDur === 0xffffffff) return { timescale, duration: null }
    return { timescale, duration: Number((rawDur / timescale).toFixed(2)) }
  }
  if (version === 1 && bytes.byteLength >= 32) {
    const timescale = view.getUint32(20, false)
    const hi = view.getUint32(24, false)
    const lo = view.getUint32(28, false)
    if (timescale === 0) return null
    if (hi === 0xffffffff && lo === 0xffffffff) return { timescale, duration: null }
    const rawDur = hi * 4294967296 + lo
    if (rawDur <= 0 || !Number.isFinite(rawDur)) return { timescale, duration: null }
    return { timescale, duration: Number((rawDur / timescale).toFixed(2)) }
  }
  return null
}

function parseMehdPayload(bytes: Uint8Array, timescale: number): number | null {
  if (timescale <= 0 || bytes.byteLength < 8) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const version = view.getUint8(0)
  if (version === 0) {
    const raw = view.getUint32(4, false)
    if (raw > 0 && raw !== 0xffffffff) return Number((raw / timescale).toFixed(2))
  } else if (version === 1 && bytes.byteLength >= 12) {
    const hi = view.getUint32(4, false)
    const lo = view.getUint32(8, false)
    if (!(hi === 0xffffffff && lo === 0xffffffff)) {
      const raw = hi * 4294967296 + lo
      if (raw > 0 && Number.isFinite(raw)) return Number((raw / timescale).toFixed(2))
    }
  }
  return null
}

async function parseBoxHeader(blob: Blob, offset: number, limit: number) {
  if (offset + 8 > limit) return null
  const hdr = await readBlobSlice(blob, offset, Math.min(limit, offset + 16))
  if (hdr.byteLength < 8) return null
  const view = new DataView(hdr.buffer, hdr.byteOffset, hdr.byteLength)
  const size32 = view.getUint32(0, false)
  const type = readAscii(view, 4, 4)
  let headerSize = 8
  let size = size32
  if (size32 === 1) {
    if (hdr.byteLength < 16) return null
    const hi = view.getUint32(8, false)
    const lo = view.getUint32(12, false)
    size = hi * 4294967296 + lo
    headerSize = 16
  } else if (size32 === 0) {
    size = limit - offset
  }
  if (!Number.isFinite(size) || size < headerSize || offset + size > limit + 16) {
    return null
  }
  return { type, size: Math.min(size, limit - offset), headerSize }
}

/**
 * Parse MP4 / MOV / M4A duration from top-level `moov -> mvhd` (or `mvex -> mehd`)
 * by jumping across `mdat` with minimal `Blob.slice()` reads, even when `moov` is at EOF.
 */
export async function parseIsoBmffDuration(blob: Blob): Promise<number | null> {
  if (blob.size < 12) return null
  let offset = 0
  for (let iter = 0; iter < 512 && offset + 8 <= blob.size; iter++) {
    const box = await parseBoxHeader(blob, offset, blob.size)
    if (!box) return null
    if (iter === 0 && !['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot'].includes(box.type)) {
      return null
    }
    if (box.type === 'moov') {
      const moovEnd = offset + box.size
      let childOff = offset + box.headerSize
      let mvhdTimescale = 0
      let mvhdDuration: number | null = null
      let mehdDuration: number | null = null

      for (let cIter = 0; cIter < 256 && childOff + 8 <= moovEnd; cIter++) {
        const child = await parseBoxHeader(blob, childOff, moovEnd)
        if (!child) break
        if (child.type === 'mvhd') {
          const payload = await readBlobSlice(
            blob,
            childOff + child.headerSize,
            Math.min(moovEnd, childOff + child.headerSize + 40)
          )
          const parsed = parseMvhdPayload(payload)
          if (parsed) {
            mvhdTimescale = parsed.timescale
            mvhdDuration = parsed.duration
          }
        } else if (child.type === 'mvex') {
          const mvexEnd = childOff + child.size
          let mvOff = childOff + child.headerSize
          for (let mIter = 0; mIter < 64 && mvOff + 8 <= mvexEnd; mIter++) {
            const mvChild = await parseBoxHeader(blob, mvOff, mvexEnd)
            if (!mvChild) break
            if (mvChild.type === 'mehd' && mvhdTimescale > 0) {
              const payload = await readBlobSlice(
                blob,
                mvOff + mvChild.headerSize,
                Math.min(mvexEnd, mvOff + mvChild.headerSize + 16)
              )
              mehdDuration = parseMehdPayload(payload, mvhdTimescale)
            }
            mvOff += mvChild.size
          }
        }
        childOff += child.size
      }

      if (mvhdDuration && mvhdDuration > 0) return mvhdDuration
      if (mehdDuration && mehdDuration > 0) return mehdDuration
      return null
    }
    offset += box.size
  }
  return null
}

function readEbmlVint(bytes: Uint8Array, pos: number, keepLeadingBit: boolean): { value: number; length: number } | null {
  if (pos >= bytes.byteLength) return null
  const first = bytes[pos]
  if (first === 0) return null
  let mask = 0x80
  let length = 1
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1
    length++
  }
  if (length > 8 || pos + length > bytes.byteLength) return null
  let value = keepLeadingBit ? first : first & (mask - 1)
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[pos + i]
  }
  // Check unknown/indefinite EBML size (all payload bits 1)
  if (!keepLeadingBit) {
    const allOnes = Math.pow(2, 7 * length) - 1
    if (value === allOnes) return { value: -1, length }
  }
  return { value, length }
}

function parseEbmlInfoChunk(bytes: Uint8Array): number | null {
  // Search for Info element ID 0x1549A966 inside Segment or buffer
  for (let i = 0; i + 8 < bytes.byteLength; i++) {
    if (bytes[i] === 0x15 && bytes[i + 1] === 0x49 && bytes[i + 2] === 0xa9 && bytes[i + 3] === 0x66) {
      const infoSize = readEbmlVint(bytes, i + 4, false)
      if (!infoSize) continue
      const infoStart = i + 4 + infoSize.length
      const infoEnd = infoSize.value > 0
        ? Math.min(bytes.byteLength, infoStart + infoSize.value)
        : Math.min(bytes.byteLength, infoStart + 4096)

      let timecodeScale = 1_000_000
      let rawDuration: number | null = null
      let p = infoStart
      while (p < infoEnd) {
        const id = readEbmlVint(bytes, p, true)
        if (!id) break
        const sz = readEbmlVint(bytes, p + id.length, false)
        if (!sz || sz.value < 0) break
        const valStart = p + id.length + sz.length
        const valEnd = valStart + sz.value
        if (valEnd > infoEnd) break

        if (id.value === 0x2ad7b1 && sz.value >= 1 && sz.value <= 8) {
          let scale = 0
          for (let k = valStart; k < valEnd; k++) scale = scale * 256 + bytes[k]
          if (scale > 0) timecodeScale = scale
        } else if (id.value === 0x4489 && (sz.value === 4 || sz.value === 8)) {
          const dv = new DataView(bytes.buffer, bytes.byteOffset + valStart, sz.value)
          rawDuration = sz.value === 4 ? dv.getFloat32(0, false) : dv.getFloat64(0, false)
        }
        p = valEnd
      }
      if (rawDuration !== null && Number.isFinite(rawDuration) && rawDuration > 0) {
        const sec = (rawDuration * timecodeScale) / 1_000_000_000
        if (Number.isFinite(sec) && sec > 0) return Number(sec.toFixed(2))
      }
    }
  }
  return null
}

/**
 * Parse WebM / Matroska (EBML) duration from `Info -> TimecodeScale + Duration`.
 */
export async function parseEbmlDuration(blob: Blob): Promise<number | null> {
  if (blob.size < 16) return null
  const headSize = Math.min(blob.size, 512 * 1024)
  const head = await readBlobSlice(blob, 0, headSize)
  if (head.byteLength < 16) return null
  if (head[0] !== 0x1a || head[1] !== 0x45 || head[2] !== 0xdf || head[3] !== 0xa3) {
    return null
  }
  const fromHead = parseEbmlInfoChunk(head)
  if (fromHead && fromHead > 0) return fromHead

  if (blob.size > headSize) {
    const tailStart = Math.max(0, blob.size - 256 * 1024)
    const tail = await readBlobSlice(blob, tailStart, blob.size)
    const fromTail = parseEbmlInfoChunk(tail)
    if (fromTail && fromTail > 0) return fromTail
  }
  return null
}

/**
 * Parse WAV (RIFF/WAVE) duration directly from `fmt ` and `data` chunk sizes.
 */
export async function parseWavDuration(blob: Blob): Promise<number | null> {
  if (blob.size < 44) return null
  const bytes = await readBlobSlice(blob, 0, Math.min(blob.size, 64 * 1024))
  if (bytes.byteLength < 44) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WAVE') return null

  let byteRate = 0
  let dataSize = 0
  let offset = 12
  while (offset + 8 <= bytes.byteLength) {
    const id = readAscii(view, offset, 4)
    const sz = view.getUint32(offset + 4, true)
    if (id === 'fmt ' && offset + 8 + 12 <= bytes.byteLength) {
      byteRate = view.getUint32(offset + 8 + 8, true)
    } else if (id === 'data') {
      dataSize = sz || Math.max(0, blob.size - (offset + 8))
      break
    }
    offset += 8 + sz + (sz % 2)
  }
  if (byteRate > 0 && dataSize > 0) {
    const sec = dataSize / byteRate
    if (Number.isFinite(sec) && sec > 0) return Number(sec.toFixed(2))
  }
  return null
}

export async function probeContainerDuration(file: Blob): Promise<number | null> {
  try {
    if (file.size < 16) return null
    const magic = await readBlobSlice(file, 0, 12)
    if (magic.byteLength < 12) return null

    if (magic[0] === 0x1a && magic[1] === 0x45 && magic[2] === 0xdf && magic[3] === 0xa3) {
      return await parseEbmlDuration(file)
    }
    const view = new DataView(magic.buffer, magic.byteOffset, magic.byteLength)
    const fourcc0 = readAscii(view, 0, 4)
    const fourcc4 = readAscii(view, 4, 4)
    const fourcc8 = readAscii(view, 8, 4)
    if (fourcc0 === 'RIFF' && fourcc8 === 'WAVE') {
      return await parseWavDuration(file)
    }
    if (['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot'].includes(fourcc4)) {
      return await parseIsoBmffDuration(file)
    }
  } catch {
    // ignore container parse errors
  }
  return null
}

async function probeDomMediaElement(
  kind: 'video' | 'audio',
  src: string,
  timeoutMs: number
): Promise<{ duration: number | null; width?: number; height?: number }> {
  if (typeof document === 'undefined' || !src) {
    return { duration: null }
  }
  return new Promise((resolve) => {
    const el = document.createElement(kind)
    let done = false
    let infinitySeekStarted = false
    let infinityTimer: ReturnType<typeof setTimeout> | null = null

    const getDims = () => {
      if (el instanceof HTMLVideoElement || 'videoWidth' in el) {
        const v = el as HTMLVideoElement
        return {
          width: v.videoWidth > 0 ? v.videoWidth : undefined,
          height: v.videoHeight > 0 ? v.videoHeight : undefined,
        }
      }
      return {}
    }

    const finish = (duration: number | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (infinityTimer) clearTimeout(infinityTimer)
      const dims = getDims()
      try {
        el.onloadedmetadata = null
        el.ondurationchange = null
        el.ontimeupdate = null
        el.onseeked = null
        el.onerror = null
        el.removeAttribute('src')
        el.load?.()
      } catch {
        // ignore cleanup in mocked DOM
      }
      resolve({ duration, ...dims })
    }

    const tryFinishFinite = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        finish(Number(el.duration.toFixed(2)))
        return true
      }
      return false
    }

    const timer = setTimeout(() => finish(null), timeoutMs)

    el.preload = 'metadata'
    if (el instanceof HTMLVideoElement) {
      el.muted = true
      el.playsInline = true
    }

    const handleDurationUpdate = () => {
      if (tryFinishFinite()) return
      if (el.duration === Infinity && !infinitySeekStarted) {
        infinitySeekStarted = true
        infinityTimer = setTimeout(() => finish(null), 3500)
        try {
          // Standard Chromium/WebKit workaround when WebM/MKV omits EBML Duration
          el.currentTime = 1e101
        } catch {
          finish(null)
        }
      }
    }

    el.onloadedmetadata = handleDurationUpdate
    el.ondurationchange = handleDurationUpdate
    el.ontimeupdate = () => {
      tryFinishFinite()
    }
    el.onseeked = () => {
      tryFinishFinite()
    }
    el.onerror = () => finish(null)
    el.src = src
  })
}

/**
 * Multi-layer media duration probe:
 * 1) Browser <video>/<audio> metadata + Infinity seek workaround (15s budget)
 * 2) Binary container header parser (MP4 mvhd/mehd, WebM/MKV EBML, WAV) directly via File.slice()
 * Never silently returns a fake 5s duration as "verified".
 */
export async function probeMediaMetadata(
  kind: 'video' | 'audio',
  src: string,
  file?: Blob,
  options: { timeoutMs?: number; containerGraceMs?: number } = {}
): Promise<MediaProbeResult> {
  const timeoutMs = options.timeoutMs ?? 15000
  const containerGraceMs = options.containerGraceMs ?? 120

  const containerPromise = file ? probeContainerDuration(file) : Promise.resolve<number | null>(null)
  const domPromise = probeDomMediaElement(kind, src, timeoutMs)

  // Fast-path: if DOM probe finishes before containerGraceMs with a valid duration, use it (it also gives dimensions).
  // Otherwise, if DOM errors/hangs/returns null and container header succeeded, don't block the user.
  const domOrGrace = await Promise.race([
    domPromise.then((res) => ({ kind: 'dom' as const, res })),
    new Promise<{ kind: 'grace' }>((resolve) => setTimeout(() => resolve({ kind: 'grace' }), containerGraceMs)),
  ])

  if (domOrGrace.kind === 'dom') {
    const domRes = domOrGrace.res
    if (domRes.duration && domRes.duration > 0) {
      return {
        duration: domRes.duration,
        verified: true,
        width: domRes.width,
        height: domRes.height,
      }
    }
    const containerDur = await containerPromise
    if (containerDur && containerDur > 0) {
      return {
        duration: containerDur,
        verified: true,
        width: domRes.width,
        height: domRes.height,
      }
    }
    return {
      duration: null,
      verified: false,
      width: domRes.width,
      height: domRes.height,
    }
  }

  // Grace period elapsed: check if container parser already knows exact duration
  const containerDur = await containerPromise
  if (containerDur && containerDur > 0) {
    return { duration: containerDur, verified: true }
  }

  // Container didn't resolve it (e.g. non-MP4/WebM or unindexed); wait for full DOM probe timeout
  const finalDom = await domPromise
  if (finalDom.duration && finalDom.duration > 0) {
    return {
      duration: finalDom.duration,
      verified: true,
      width: finalDom.width,
      height: finalDom.height,
    }
  }

  return {
    duration: null,
    verified: false,
    width: finalDom.width,
    height: finalDom.height,
  }
}

export function formatAssetDurationBadge(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0.0s'
  if (seconds < 60) return `${seconds.toFixed(1)}s`
  const total = Math.round(seconds)
  const hrs = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}
