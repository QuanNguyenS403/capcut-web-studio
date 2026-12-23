import { createUploadSessions } from './uploads.mjs'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createStorageLayer } from './storage.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const DEFAULT_DATA_DIR = path.join(PROJECT_ROOT, 'data')
const DIST_DIR = path.join(PROJECT_ROOT, 'app', 'dist')

const WORKSPACE_ID_RX = /^[a-zA-Z0-9_-]{8,64}$/

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.m4v': 'video/mp4',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.opus': 'audio/ogg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
}

export function safeResolve(baseDir, untrustedPath) {
  const cleanName = path.basename(String(untrustedPath || '')).replace(/[^a-zA-Z0-9._-]/g, '_')
  if (!cleanName || cleanName === '.' || cleanName === '..') {
    throw new Error('Invalid file path')
  }
  const resolved = path.resolve(baseDir, cleanName)
  const rel = path.relative(path.resolve(baseDir), resolved)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Path traversal blocked')
  }
  return resolved
}

export function validateWorkspaceId(raw) {
  const s = String(raw || '').trim()
  if (!WORKSPACE_ID_RX.test(s)) {
    throw new Error('Invalid X-Workspace-Id (must match ^[a-zA-Z0-9_-]{8,64}$)')
  }
  return s
}

export function sanitizeTtsText(raw) {
  const cleaned = String(raw || '')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) {
    throw new Error('TTS text must not be empty')
  }
  return cleaned.slice(0, 500)
}

function synthesizeFallbackTtsWav(text, sampleRate = 16000) {
  const words = Math.max(1, text.split(/\s+/).length)
  const duration = Math.max(0.8, Math.min(18, words * 0.36))
  const totalSamples = Math.floor(sampleRate * duration)
  const samples = new Float32Array(totalSamples)

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate
    const wordIdx = Math.floor(t / 0.36)
    const localT = (t % 0.36) / 0.36
    const charCode = text.charCodeAt(wordIdx % text.length) || 65
    const baseFreq = 145 + (charCode % 11) * 14
    const env = localT < 0.82 ? Math.sin(Math.PI * (localT / 0.82)) : 0
    const f1 = Math.sin(2 * Math.PI * baseFreq * t) * 0.38
    const f2 = Math.sin(2 * Math.PI * (baseFreq * 2.1) * t) * 0.16
    const f3 = Math.sin(2 * Math.PI * (baseFreq * 3.4) * t) * 0.08
    samples[i] = (f1 + f2 + f3) * env
  }

  return encodePcm16Wav(samples, sampleRate)
}

function encodePcm16Wav(samples, sampleRate = 16000) {
  const buffer = Buffer.alloc(44 + samples.length * 2)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + samples.length * 2, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(samples.length * 2, 40)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    buffer.writeInt16LE(s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), 44 + i * 2)
  }
  return buffer
}

function inspectWavBuffer(buf) {
  try {
    if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF') {
      return { duration: 1.5, waveform: Array.from({ length: 48 }, () => 0.35) }
    }
    const channels = Math.max(1, buf.readUInt16LE(22))
    const sampleRate = Math.max(8000, buf.readUInt32LE(24))
    const bitsPerSample = Math.max(8, buf.readUInt16LE(34))
    const byteRate = Math.max(1, sampleRate * channels * (bitsPerSample / 8))

    // Find 'data' chunk
    let offset = 12
    let dataStart = 44
    let dataLen = Math.max(0, buf.length - 44)
    while (offset + 8 <= buf.length) {
      const id = buf.toString('ascii', offset, offset + 4)
      const sz = buf.readUInt32LE(offset + 4)
      if (id === 'data') {
        dataStart = offset + 8
        dataLen = Math.min(sz, buf.length - dataStart)
        break
      }
      offset += 8 + sz
    }

    const duration = Math.max(0.25, Number((dataLen / byteRate).toFixed(2)))
    const buckets = 48
    const waveform = []
    if (bitsPerSample === 16 && dataLen >= 2) {
      const totalSamples = Math.floor(dataLen / 2)
      const step = Math.max(1, Math.floor(totalSamples / buckets))
      for (let b = 0; b < buckets; b++) {
        let peak = 0
        for (let j = 0; j < step; j += channels) {
          const idx = dataStart + (b * step + j) * 2
          if (idx + 2 <= buf.length) {
            const amp = Math.abs(buf.readInt16LE(idx)) / 32768
            if (amp > peak) peak = amp
          }
        }
        waveform.push(Number(Math.max(0.08, Math.min(1, peak)).toFixed(3)))
      }
    } else {
      for (let b = 0; b < buckets; b++) waveform.push(0.35)
    }
    return { duration, waveform }
  } catch {
    return { duration: 1.5, waveform: Array.from({ length: 48 }, () => 0.35) }
  }
}

async function generateTtsWavFile(text, destPath, rate = 0) {
  const safeRate = Math.max(-5, Math.min(5, Math.round(Number(rate) || 0)))
  if (process.platform === 'win32') {
    const psScript = [
      'Add-Type -AssemblyName System.Speech;',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
      '$s.Rate = [int]$env:CAPCUT_TTS_RATE;',
      '$s.SetOutputToWaveFile($env:CAPCUT_TTS_OUT);',
      '$s.Speak($env:CAPCUT_TTS_TEXT);',
      '$s.Dispose();',
    ].join(' ')
    const ok = await new Promise((resolve) => {
      const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
        windowsHide: true,
        env: {
          ...process.env,
          CAPCUT_TTS_TEXT: text,
          CAPCUT_TTS_OUT: destPath,
          CAPCUT_TTS_RATE: String(safeRate),
        },
      })
      const timer = setTimeout(() => {
        try { proc.kill() } catch {}
        resolve(false)
      }, 10000)
      proc.on('error', () => {
        clearTimeout(timer)
        resolve(false)
      })
      proc.on('close', (code) => {
        clearTimeout(timer)
        resolve(code === 0 && fs.existsSync(destPath) && fs.statSync(destPath).size > 44)
      })
    })
    if (ok) return 'windows-sapi'
  } else {
    const wpm = Math.max(100, Math.min(260, 165 + safeRate * 18))
    for (const bin of ['espeak-ng', 'espeak']) {
      const ok = await new Promise((resolve) => {
        const proc = spawn(bin, ['-w', destPath, '-s', String(wpm), '--stdin'], { windowsHide: true })
        const timer = setTimeout(() => {
          try { proc.kill() } catch {}
          resolve(false)
        }, 8000)
        proc.on('error', () => {
          clearTimeout(timer)
          resolve(false)
        })
        proc.on('close', (code) => {
          clearTimeout(timer)
          resolve(code === 0 && fs.existsSync(destPath) && fs.statSync(destPath).size > 44)
        })
        proc.stdin.end(text)
      })
      if (ok) return bin
    }
  }

  const fallbackBuf = synthesizeFallbackTtsWav(text)
  fs.writeFileSync(destPath, fallbackBuf)
  return 'fallback-synth'
}

export function convertCapCutDraftToProject(draftJson, title = 'Imported CapCut Draft') {
  const width = Number(draftJson?.canvas_config?.width) || 1920
  const height = Number(draftJson?.canvas_config?.height) || 1080
  const fps = Number(draftJson?.fps) || 30
  const materials = draftJson?.materials || {}
  const videoMap = new Map()
  for (const v of materials.videos || []) {
    if (v?.id) videoMap.set(v.id, v)
  }
  const audioMap = new Map()
  for (const a of materials.audios || []) {
    if (a?.id) audioMap.set(a.id, a)
  }
  const textMap = new Map()
  for (const t of materials.texts || []) {
    if (t?.id) {
      let plain = t.content || 'Text'
      try {
        const parsed = JSON.parse(plain)
        if (parsed?.text) plain = parsed.text
      } catch {
        // plain string
      }
      textMap.set(t.id, plain)
    }
  }

  const tracks = []
  const rawTracks = Array.isArray(draftJson?.tracks) ? draftJson.tracks : []
  rawTracks.forEach((tr, idx) => {
    const type = tr.type === 'audio' ? 'audio' : tr.type === 'text' ? 'text' : 'video'
    const clips = []
    for (const seg of tr.segments || []) {
      const startSec = ((seg?.target_timerange?.start ?? 0) / 1_000_000)
      const durSec = Math.max(0.2, ((seg?.target_timerange?.duration ?? 3_000_000) / 1_000_000))
      const srcStartSec = ((seg?.source_timerange?.start ?? 0) / 1_000_000)
      const matId = seg.material_id
      const textVal = textMap.get(matId)
      const videoVal = videoMap.get(matId)
      const audioVal = audioMap.get(matId)

      clips.push({
        id: seg.id || crypto.randomUUID(),
        name: textVal ? textVal.slice(0, 28) : (videoVal?.material_name || audioVal?.name || `Clip ${clips.length + 1}`),
        kind: type === 'audio' ? 'audio' : textVal ? 'text' : 'video',
        start: Number(startSec.toFixed(3)),
        duration: Number(durSec.toFixed(3)),
        sourceStart: Number(srcStartSec.toFixed(3)),
        speed: Number(seg.speed) || 1,
        volume: seg.volume !== undefined ? Math.round(Number(seg.volume) * 100) : 100,
        opacity: seg?.clip?.alpha !== undefined ? Math.round(Number(seg.clip.alpha) * 100) : 100,
        x: Number(seg?.clip?.transform?.x || 0) * 200,
        y: Number(seg?.clip?.transform?.y || 0) * -200,
        scale: Math.round((Number(seg?.clip?.scale?.x) || 1) * 100),
        rotation: Number(seg?.clip?.rotation || 0),
        textContent: textVal || undefined,
      })
    }
    tracks.push({
      id: tr.id || `track-${idx + 1}`,
      name: tr.type ? `${tr.type.toUpperCase()} ${idx + 1}` : `Track ${idx + 1}`,
      type,
      muted: false,
      hidden: false,
      locked: false,
      clips,
    })
  })

  return {
    id: crypto.randomUUID(),
    name: title,
    width,
    height,
    fps,
    aspectRatio: width === height ? '1:1' : width > height ? '16:9' : '9:16',
    tracks,
    importedFromCapCut: true,
    updatedAt: new Date().toISOString(),
  }
}

export function createCapCutServer(options = {}) {
  const dataDir = path.resolve(options.dataDir || process.env.DATA_DIR || DEFAULT_DATA_DIR)
  const mediaDir = path.join(dataDir, 'media')
  const exportsDir = path.join(dataDir, 'exports')
  const workspacesRoot = path.join(dataDir, 'workspaces')
  const dbFile = path.join(dataDir, 'capcut.db.json')
  const storage = createStorageLayer(options)

  const allowedOrigin = options.allowedOrigin ?? process.env.ALLOWED_ORIGIN ?? '*'
  const maxUploadMb = Number(options.maxUploadMb ?? process.env.MAX_UPLOAD_MB ?? 2048) || 2048
  const maxUploadBytes = maxUploadMb * 1024 * 1024
  const uploads = createUploadSessions(maxUploadBytes, maxUploadMb)
  const maxConcurrentExports = Math.max(1, Number(options.maxConcurrentExports ?? process.env.MAX_CONCURRENT_EXPORTS ?? 2) || 2)
  const rawMaxQueued = options.maxQueuedExports ?? process.env.MAX_QUEUED_EXPORTS
  const maxQueuedExports = rawMaxQueued === undefined || rawMaxQueued === '' ? 4 : Math.max(0, Number.isFinite(Number(rawMaxQueued)) ? Number(rawMaxQueued) : 4)
  const rawFfmpegThreads = options.ffmpegThreads ?? process.env.FFMPEG_THREADS
  const ffmpegThreads = Math.max(
    1,
    Math.min(
      8,
      rawFfmpegThreads !== undefined && rawFfmpegThreads !== '' && Number.isFinite(Number(rawFfmpegThreads))
        ? Math.round(Number(rawFfmpegThreads))
        : maxConcurrentExports <= 1
          ? 2
          : 4
    )
  )
  const allowedPresets = new Set(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium'])
  const rawPreset = String(
    options.ffmpegPreset ?? process.env.FFMPEG_PRESET ?? (maxConcurrentExports <= 1 ? 'veryfast' : 'fast')
  ).trim().toLowerCase()
  const ffmpegPreset = allowedPresets.has(rawPreset) ? rawPreset : 'veryfast'
  const exportTimeoutMs = Math.max(1000, Number(options.exportTimeoutMs ?? process.env.EXPORT_TIMEOUT_MS ?? 180_000) || 180_000)
  const rawExportTtl = options.exportTtlHours ?? process.env.EXPORT_TTL_HOURS
  const parsedExportTtl =
    rawExportTtl === undefined ||
    rawExportTtl === '' ||
    ['0', 'inf', 'infinity', 'infinite', 'unlimited', 'none', 'never', '-1'].includes(
      String(rawExportTtl).trim().toLowerCase()
    )
      ? 0
      : Number(rawExportTtl)
  const exportTtlHours = Number.isFinite(parsedExportTtl) && parsedExportTtl > 0 ? parsedExportTtl : 0

  fs.mkdirSync(dataDir, { recursive: true })
  fs.mkdirSync(mediaDir, { recursive: true })
  fs.mkdirSync(exportsDir, { recursive: true })
  fs.mkdirSync(workspacesRoot, { recursive: true })

  function getWorkspacePaths(workspaceId) {
    if (!workspaceId) {
      return { id: null, rootDir: dataDir, mediaDir, exportsDir, dbFile }
    }
    const cleanId = validateWorkspaceId(workspaceId)
    const rootDir = path.resolve(workspacesRoot, cleanId)
    const rel = path.relative(workspacesRoot, rootDir)
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('Invalid workspace path')
    }
    const wsMediaDir = path.join(rootDir, 'media')
    const wsExportsDir = path.join(rootDir, 'exports')
    const wsDbFile = path.join(rootDir, 'capcut.db.json')
    fs.mkdirSync(rootDir, { recursive: true })
    fs.mkdirSync(wsMediaDir, { recursive: true })
    fs.mkdirSync(wsExportsDir, { recursive: true })
    return { id: cleanId, rootDir, mediaDir: wsMediaDir, exportsDir: wsExportsDir, dbFile: wsDbFile }
  }

  function cleanupExpiredExports(ttlHours = exportTtlHours) {
    if (!Number.isFinite(ttlHours) || ttlHours <= 0) return { removed: 0 }
    const cutoff = Date.now() - ttlHours * 3600 * 1000
    let removed = 0

    const sweepDir = (dir, dbPath, wsObj) => {
      if (!fs.existsSync(dir)) return
      const removedNames = new Set()
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name)
        try {
          const st = fs.statSync(full)
          if (st.isFile() && st.mtimeMs < cutoff) {
            fs.unlinkSync(full)
            removedNames.add(name)
            removed++
          }
        } catch {
          // ignore race
        }
      }
      if (removedNames.size > 0) {
        if (fs.existsSync(dbPath)) {
          const db = storage.readJsonDb(dbPath)
          db.exports = (db.exports || []).filter((e) => !removedNames.has(e.filename))
          storage.writeJsonDb(db, dbPath)
        }
        if (storage.usePostgres) {
          void storage.removeExportsMeta(wsObj, removedNames).catch(() => {})
        }
      }
    }

    sweepDir(exportsDir, dbFile, { id: null, dbFile })
    if (fs.existsSync(workspacesRoot)) {
      for (const entry of fs.readdirSync(workspacesRoot)) {
        const wsExports = path.join(workspacesRoot, entry, 'exports')
        const wsDb = path.join(workspacesRoot, entry, 'capcut.db.json')
        sweepDir(wsExports, wsDb, { id: entry, dbFile: wsDb })
      }
    }
    return { removed }
  }

  cleanupExpiredExports()
  const ttlTimer = exportTtlHours > 0
    ? setInterval(() => cleanupExpiredExports(), 60 * 60 * 1000)
    : null
  if (ttlTimer?.unref) ttlTimer.unref()

  let activeExports = 0
  const exportWaiters = []

  function hasExportCapacity() {
    return activeExports < maxConcurrentExports || exportWaiters.length < maxQueuedExports
  }

  async function acquireExportSlot() {
    if (activeExports < maxConcurrentExports) {
      activeExports++
      return
    }
    if (exportWaiters.length >= maxQueuedExports) {
      const err = new Error('Export server busy: concurrent render queue is full')
      err.statusCode = 503
      throw err
    }
    await new Promise((resolve) => exportWaiters.push(resolve))
    activeExports++
  }

  function releaseExportSlot() {
    activeExports = Math.max(0, activeExports - 1)
    const next = exportWaiters.shift()
    if (next) next()
  }

  function probeMediaWithFfprobe(filePath, mimeType = '') {
    if (!filePath || mimeType.startsWith('image/') || !fs.existsSync(filePath)) {
      return Promise.resolve(null)
    }
    try {
      if (fs.statSync(filePath).size < 32) return Promise.resolve(null)
    } catch {
      return Promise.resolve(null)
    }
    return new Promise((resolve) => {
      const proc = spawn(
        'ffprobe',
        [
          '-v', 'error',
          '-show_entries', 'format=duration:stream=codec_type,width,height,duration',
          '-of', 'json',
          filePath,
        ],
        { windowsHide: true }
      )
      let stdout = ''
      const timer = setTimeout(() => {
        try { proc.kill('SIGKILL') } catch {}
        resolve(null)
      }, 10_000)
      proc.stdout.on('data', (d) => { stdout += d.toString() })
      proc.on('error', () => {
        clearTimeout(timer)
        resolve(null)
      })
      proc.on('close', (code) => {
        clearTimeout(timer)
        if (code !== 0 || !stdout.trim()) {
          resolve(null)
          return
        }
        try {
          const parsed = JSON.parse(stdout)
          const streams = Array.isArray(parsed?.streams) ? parsed.streams : []
          const formatDur = Number(parsed?.format?.duration)
          let bestDur = Number.isFinite(formatDur) && formatDur > 0 ? formatDur : 0
          for (const s of streams) {
            const sd = Number(s?.duration)
            if (Number.isFinite(sd) && sd > bestDur) bestDur = sd
          }
          const videoStream = streams.find((s) => s?.codec_type === 'video' && Number(s?.width) > 0 && Number(s?.height) > 0)
          const hasAudio = streams.some((s) => s?.codec_type === 'audio')
          const meta = {}
          if (bestDur > 0) meta.duration = Number(bestDur.toFixed(2))
          if (videoStream) {
            meta.width = Number(videoStream.width)
            meta.height = Number(videoStream.height)
          }
          if (streams.length > 0) meta.hasAudio = hasAudio
          resolve(Object.keys(meta).length > 0 ? meta : null)
        } catch {
          resolve(null)
        }
      })
    })
  }

  let cachedVidstabSupport = null
  function checkVidstabSupport() {
    if (cachedVidstabSupport !== null) return Promise.resolve(cachedVidstabSupport)
    return new Promise((resolve) => {
      const proc = spawn('ffmpeg', ['-hide_banner', '-filters'], { windowsHide: true })
      let out = ''
      proc.stdout.on('data', (d) => { out += d.toString() })
      proc.on('error', () => {
        cachedVidstabSupport = false
        resolve(false)
      })
      proc.on('close', (code) => {
        const ok = code === 0 && out.includes('vidstabdetect') && out.includes('vidstabtransform')
        cachedVidstabSupport = ok
        resolve(ok)
      })
    })
  }

  function runProcess(bin, args, opts = {}) {
    const timeoutMs = opts.timeoutMs || 60_000
    return new Promise((resolve, reject) => {
      const p = spawn(bin, args, { windowsHide: true, cwd: opts.cwd })
      let stdout = ''
      let stderr = ''
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        try { p.kill('SIGKILL') } catch {}
      }, timeoutMs)
      p.stdout.on('data', (d) => { stdout += d.toString() })
      p.stderr.on('data', (d) => {
        if (stderr.length < 256 * 1024) stderr += d.toString()
      })
      p.on('error', (err) => {
        clearTimeout(timer)
        reject(err)
      })
      p.on('close', (code) => {
        clearTimeout(timer)
        if (timedOut) reject(new Error(`${bin} timed out after ${timeoutMs}ms`))
        else if (code === 0) resolve({ stdout, stderr })
        else reject(new Error(`${bin} exited ${code}: ${stderr.slice(-400)}`))
      })
    })
  }

  const stabilizeMemoryCache = new Map()

  async function analyzeVideoMotionWithVidstab(ws, safeName, videoPath) {
    const cacheKey = `${ws.id}:${safeName}`
    if (stabilizeMemoryCache.has(cacheKey)) {
      return stabilizeMemoryCache.get(cacheKey)
    }
    const cacheFile = safeResolve(ws.mediaDir, `.stab-${safeName}.json`)
    if (fs.existsSync(cacheFile)) {
      try {
        const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'))
        if (cached && Array.isArray(cached.times) && cached.times.length >= 2) {
          stabilizeMemoryCache.set(cacheKey, cached)
          return cached
        }
      } catch {}
    }

    const ffprobeMeta = await new Promise((resolve) => {
      const proc = spawn(
        'ffprobe',
        ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate,r_frame_rate,duration:format=duration', '-of', 'json', videoPath],
        { windowsHide: true }
      )
      let out = ''
      const timer = setTimeout(() => { try { proc.kill() } catch {}; resolve(null) }, 8000)
      proc.stdout.on('data', (d) => { out += d.toString() })
      proc.on('error', () => { clearTimeout(timer); resolve(null) })
      proc.on('close', (code) => {
        clearTimeout(timer)
        if (code !== 0) return resolve(null)
        try {
          const parsed = JSON.parse(out)
          const st = parsed?.streams?.[0] || {}
          const w = Number(st.width) || 640
          const h = Number(st.height) || 360
          const parseRate = (raw) => {
            const parts = String(raw || '').split('/')
            if (parts.length === 2) {
              const num = Number(parts[0])
              const den = Number(parts[1])
              if (num > 0 && den > 0) return num / den
            }
            const n = Number(raw)
            return Number.isFinite(n) && n > 0 ? n : 0
          }
          const fps = parseRate(st.avg_frame_rate) || parseRate(st.r_frame_rate) || 30
          const dur = Number(st.duration) || Number(parsed?.format?.duration) || 0
          resolve({ w, h, fps: Math.max(5, Math.min(120, fps)), dur })
        } catch {
          resolve(null)
        }
      })
    })

    const srcW = ffprobeMeta?.w || 640
    const srcH = ffprobeMeta?.h || 360
    const safeFps = ffprobeMeta?.fps || 30
    const analysisW = Math.max(160, Math.min(480, srcW - (srcW % 2)))
    const rawH = Math.round((analysisW * srcH) / Math.max(1, srcW))
    const analysisH = Math.max(90, rawH - (rawH % 2))

    const jobId = crypto.randomBytes(5).toString('hex')
    const jobDir = safeResolve(ws.exportsDir, `.vstab-job-${jobId}`)
    fs.mkdirSync(jobDir, { recursive: true })
    try {
      const trfPath = path.join(jobDir, 'trf.trf')
      const pass1 = await runProcess(
        'ffmpeg',
        [
          '-y',
          '-i', videoPath,
          '-vf', `showinfo,scale=${analysisW}:${analysisH},vidstabdetect=shakiness=8:accuracy=15:mincontrast=0.12:result=trf.trf`,
          '-an',
          '-f', 'null',
          '-',
        ],
        { cwd: jobDir, timeoutMs: 45_000 }
      )

      if (!fs.existsSync(trfPath)) {
        throw new Error('vidstabdetect did not emit transforms file')
      }

      const ptsTimes = []
      const ptsRx = /pts_time:\s*([0-9.+-]+)/g
      let m
      while ((m = ptsRx.exec(pass1.stderr)) !== null) {
        const val = Number(m[1])
        if (Number.isFinite(val)) ptsTimes.push(val)
      }

      const trfText = fs.readFileSync(trfPath, 'utf8')
      const fieldCounts = []
      const frameRx = /^Frame\s+\d+\s+\(List\s+(\d+)/gm
      while ((m = frameRx.exec(trfText)) !== null) {
        fieldCounts.push(Number(m[1]) || 0)
      }
      const frameCount = Math.max(fieldCounts.length, ptsTimes.length)
      if (frameCount < 2) {
        throw new Error('Too few frames detected for video stabilization')
      }

      await runProcess(
        'ffmpeg',
        [
          '-y',
          '-f', 'lavfi',
          '-i', `color=c=black:s=${analysisW}x${analysisH}:r=${safeFps.toFixed(3)}`,
          '-frames:v', String(frameCount),
          '-vf', 'vidstabtransform=input=trf.trf:smoothing=10:optzoom=0:debug=true',
          '-an',
          '-f', 'null',
          '-',
        ],
        { cwd: jobDir, timeoutMs: 25_000 }
      )

      const gmPath = path.join(jobDir, 'global_motions.trf')
      if (!fs.existsSync(gmPath)) {
        throw new Error('vidstabtransform did not emit global_motions.trf')
      }

      const gmLines = fs
        .readFileSync(gmPath, 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'))

      const times = []
      const relX = []
      const relY = []
      const relA = []
      const confidence = []
      const count = Math.min(frameCount, gmLines.length)

      for (let i = 0; i < count; i++) {
        const parts = gmLines[i].split(/\s+/).map(Number)
        const gx = Number.isFinite(parts[1]) ? parts[1] : 0
        const gy = Number.isFinite(parts[2]) ? parts[2] : 0
        const ga = Number.isFinite(parts[3]) ? parts[3] : 0
        const t = ptsTimes[i] !== undefined ? Number(ptsTimes[i].toFixed(4)) : Number((i / safeFps).toFixed(4))
        times.push(t)
        relX.push(i === 0 ? 0 : Number((-gx / analysisW).toFixed(6)))
        relY.push(i === 0 ? 0 : Number((-gy / analysisH).toFixed(6)))
        relA.push(i === 0 ? 0 : Number(ga.toFixed(6)))
        const fields = fieldCounts[i] ?? 0
        confidence.push(i === 0 ? 1 : fields >= 4 ? 1 : fields > 0 ? 0.45 : 0)
      }

      const result = {
        width: srcW,
        height: srcH,
        aspect: Number((srcW / Math.max(1, srcH)).toFixed(4)),
        fps: Number(safeFps.toFixed(2)),
        times,
        relX,
        relY,
        relA,
        confidence,
        source: 'ffmpeg-vidstab',
      }
      stabilizeMemoryCache.set(cacheKey, result)
      try {
        fs.writeFileSync(cacheFile, JSON.stringify(result), 'utf8')
      } catch {}
      return result
    } finally {
      try {
        fs.rmSync(jobDir, { recursive: true, force: true })
      } catch {}
    }
  }

  function checkFfmpeg() {
    return new Promise((resolve) => {
      const proc = spawn('ffmpeg', ['-version'], { windowsHide: true })
      let out = ''
      proc.stdout.on('data', (d) => { out += d.toString() })
      proc.on('error', () => resolve({ available: false, version: null }))
      proc.on('close', (code) => {
        if (code === 0) {
          const firstLine = out.split(/\r?\n/)[0] || 'ffmpeg'
          resolve({ available: true, version: firstLine })
        } else {
          resolve({ available: false, version: null })
        }
      })
    })
  }

  function readJsonBody(req, maxBytes = 10 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
      const chunks = []
      let size = 0
      req.on('data', (chunk) => {
        size += chunk.length
        if (size > maxBytes) {
          const err = new Error('Payload too large')
          err.statusCode = 413
          reject(err)
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => {
        try {
          const raw = Buffer.concat(chunks).toString('utf8')
          resolve(raw ? JSON.parse(raw) : {})
        } catch {
          const err = new Error('Invalid JSON body')
          err.statusCode = 400
          reject(err)
        }
      })
      req.on('error', reject)
    })
  }

  function readBinaryBody(req, maxBytes = maxUploadBytes) {
    return new Promise((resolve, reject) => {
      const chunks = []
      let size = 0
      req.on('data', (chunk) => {
        size += chunk.length
        if (size > maxBytes) {
          const err = new Error(`File too large (max ${maxUploadMb}MB)`)
          err.statusCode = 413
          reject(err)
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => resolve(Buffer.concat(chunks)))
      req.on('error', reject)
    })
  }

  function safeUnlink(filePath) {
    try {
      if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath)
    } catch {
      // ignore cleanup errors
    }
  }

  function streamBodyToFile(req, destPath, maxBytes = maxUploadBytes) {
    return new Promise((resolve, reject) => {
      let size = 0
      let settled = false
      const ws = fs.createWriteStream(destPath)

      const fail = (err) => {
        if (settled) return
        settled = true
        try { ws.destroy() } catch {}
        safeUnlink(destPath)
        reject(err)
      }

      ws.on('error', fail)
      req.on('aborted', () => fail(new Error('Upload aborted')))
      req.on('error', fail)

      req.on('data', (chunk) => {
        if (settled) return
        size += chunk.length
        if (size > maxBytes) {
          const err = new Error(`File too large (max ${maxUploadMb}MB)`)
          err.statusCode = 413
          fail(err)
          req.resume()
          return
        }
        if (!ws.write(chunk)) {
          req.pause()
        }
      })

      ws.on('drain', () => {
        if (!settled) req.resume()
      })

      req.on('end', () => {
        if (settled) return
        ws.end(() => {
          if (settled) return
          settled = true
          resolve({ size })
        })
      })
    })
  }

  function readFilename(req, fallback) {
    const raw = String(req.headers['x-filename'] || fallback)
    const name = req.headers['x-filename-encoding'] === 'uri' ? safeDecodeComponent(raw) : raw
    return name.replace(/[\x00-\x1f\x7f]/g, '_').slice(0, 512)
  }

  function makeStoredMediaTarget(ws, rawName) {
    const id = crypto.randomBytes(6).toString('hex')
    const suffix = path.extname(rawName)
    const ext = /^\.[a-zA-Z0-9]{1,12}$/.test(suffix) ? suffix : '.bin'
    const base = path.basename(rawName, ext).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 40)
    const storedName = `${id}-${base}${ext}`
    const dest = safeResolve(ws.mediaDir, storedName)
    const stagePath = storage.useS3 ? safeResolve(ws.mediaDir, `.stage-${storedName}`) : dest
    return { id, storedName, dest, stagePath }
  }

  async function persistMediaEntry(ws, { id, rawName, storedName, mimeType, size, duration, width, height, hasAudio }) {
    const wsSuffix = ws.id ? `?ws=${encodeURIComponent(ws.id)}` : ''
    const entry = {
      id,
      originalName: rawName,
      storedName,
      mimeType,
      size,
      ...(typeof duration === 'number' && duration > 0 ? { duration } : {}),
      ...(typeof width === 'number' && width > 0 ? { width } : {}),
      ...(typeof height === 'number' && height > 0 ? { height } : {}),
      ...(typeof hasAudio === 'boolean' ? { hasAudio } : {}),
      url: `/api/media/${encodeURIComponent(storedName)}${wsSuffix}`,
      createdAt: new Date().toISOString(),
    }
    await storage.addMedia(ws, entry)
    return entry
  }

  async function publishMedia(req, ws, { id, rawName, storedName, stagePath, mimeType, size }) {
    try {
      const probe = resolveClientProvidedProbe(req, mimeType) || (await probeMediaWithFfprobe(stagePath, mimeType))
      await storage.putObjectFromFile(ws, 'media', storedName, stagePath, mimeType, safeResolve)
      try {
        return await persistMediaEntry(ws, { id, rawName, storedName, mimeType, size, ...probe })
      } catch (err) {
        await storage.deleteObject(ws, 'media', storedName, safeResolve).catch(() => {})
        throw err
      }
    } finally {
      if (storage.useS3) safeUnlink(stagePath)
    }
  }

  function securityHeaders(extra = {}) {
    return {
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Access-Control-Allow-Origin': allowedOrigin,
      ...extra,
    }
  }

  function sendJson(res, status, data) {
    const body = JSON.stringify(data)
    res.writeHead(status, securityHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Methods': 'GET,HEAD,POST,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,X-Workspace-Id,X-Filename,X-Filename-Encoding,X-Mime-Type,X-Upload-Id,X-Chunk-Index,X-Total-Chunks,X-Media-Verified,X-Media-Duration,X-Media-Width,X-Media-Height,X-Export-Format,X-Export-Fps,X-Export-Width,X-Export-Height,X-Export-Quality,X-Audio-File,X-Input-Type',
    }))
    res.end(body)
  }

  function serveFileWithRange(req, res, filePath, contentType, cacheControl = 'no-store') {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      sendJson(res, 404, { error: 'File not found' })
      return
    }
    const stat = fs.statSync(filePath)
    const total = stat.size
    const range = req.headers.range
    if (range) {
      const match = /bytes=(\d+)-(\d*)/.exec(range)
      if (!match) {
        res.writeHead(416, securityHeaders({ 'Content-Range': `bytes */${total}` }))
        res.end()
        return
      }
      const start = parseInt(match[1], 10)
      const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1
      if (start >= total || start > end) {
        res.writeHead(416, securityHeaders({ 'Content-Range': `bytes */${total}` }))
        res.end()
        return
      }
      res.writeHead(206, securityHeaders({
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
      }))
      const stream = fs.createReadStream(filePath, { start, end })
      res.on('close', () => stream.destroy())
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500, securityHeaders())
        res.end()
      })
      stream.pipe(res)
    } else {
      res.writeHead(200, securityHeaders({
        'Content-Length': total,
        'Accept-Ranges': 'bytes',
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
      }))
      const stream = fs.createReadStream(filePath)
      res.on('close', () => stream.destroy())
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500, securityHeaders())
        res.end()
      })
      stream.pipe(res)
    }
  }

  function safeDecodeComponent(raw) {
    try {
      return decodeURIComponent(raw)
    } catch {
      const err = new Error('Malformed URL encoding')
      err.statusCode = 400
      throw err
    }
  }

  function resolveRequestWorkspace(req, url, allowQueryParam = false) {
    const headerWs = req.headers['x-workspace-id'] ? String(req.headers['x-workspace-id']).trim() : ''
    const queryWs = url.searchParams.get('ws') ? String(url.searchParams.get('ws')).trim() : ''

    if (headerWs && queryWs && headerWs !== queryWs) {
      const err = new Error('Workspace mismatch')
      err.statusCode = 403
      throw err
    }

    if (headerWs) {
      try {
        return getWorkspacePaths(headerWs)
      } catch (e) {
        e.statusCode = 400
        throw e
      }
    }

    if (allowQueryParam && queryWs) {
      try {
        return getWorkspacePaths(queryWs)
      } catch (e) {
        e.statusCode = 400
        throw e
      }
    }

    return getWorkspacePaths(null)
  }

  function extractRouteFilename(pathname, prefix) {
    const raw = safeDecodeComponent(pathname.slice(prefix.length))
    const clean = path.basename(String(raw || '')).replace(/[^a-zA-Z0-9._-]/g, '_')
    if (!clean || clean === '.' || clean === '..') {
      const err = new Error('Invalid file path')
      err.statusCode = 400
      throw err
    }
    return clean
  }

  function resolveClientProvidedProbe(req, mimeType) {
    if (String(req.headers['x-media-verified'] || '').trim() !== '1') return null
    const dur = Number.parseFloat(String(req.headers['x-media-duration'] || ''))
    if (!Number.isFinite(dur) || dur <= 0 || dur > 86400) return null
    const width = Number.parseInt(String(req.headers['x-media-width'] || ''), 10)
    const height = Number.parseInt(String(req.headers['x-media-height'] || ''), 10)
    const isAudio = String(mimeType || '').startsWith('audio/')
    return {
      duration: Number(dur.toFixed(2)),
      width: Number.isFinite(width) && width > 0 ? width : undefined,
      height: Number.isFinite(height) && height > 0 ? height : undefined,
      hasAudio: isAudio ? true : undefined,
      hasVideo: !isAudio && Number.isFinite(width) && width > 0 ? true : undefined,
    }
  }

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, securityHeaders({
        'Access-Control-Allow-Methods': 'GET,HEAD,POST,PUT,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,X-Workspace-Id,X-Filename,X-Filename-Encoding,X-Mime-Type,X-Upload-Id,X-Chunk-Index,X-Total-Chunks,X-Media-Verified,X-Media-Duration,X-Media-Width,X-Media-Height,X-Export-Format,X-Export-Fps,X-Export-Width,X-Export-Height,X-Export-Quality,X-Audio-File,X-Input-Type',
      }))
      res.end()
      return
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const pathname = url.pathname

    try {
      if (pathname === '/api/health' && req.method === 'GET') {
        const ffmpeg = await checkFfmpeg()
        sendJson(res, 200, {
          ok: true,
          sandboxed: true,
          offlineMode: true,
          proUnlocked: true,
          dataDir,
          ffmpegAvailable: ffmpeg.available,
          ffmpegVersion: ffmpeg.version,
          ffmpegThreads,
          ffmpegPreset,
          maxUploadMb,
          maxConcurrentExports,
          activeExports,
          queuedExports: exportWaiters.length,
          storage: storage.getStatus(),
        })
        return
      }

      if (pathname === '/api/projects' && req.method === 'GET') {
        const ws = resolveRequestWorkspace(req, url)
        const projects = await storage.listProjects(ws)
        sendJson(res, 200, { projects, workspaceId: ws.id })
        return
      }

      if (pathname === '/api/projects' && req.method === 'POST') {
        const ws = resolveRequestWorkspace(req, url)
        const body = await readJsonBody(req)
        if (!body || typeof body !== 'object') {
          sendJson(res, 400, { error: 'Invalid project payload' })
          return
        }
        const rawId = body.id
        if (rawId !== undefined && (typeof rawId !== 'string' || !rawId.trim() || rawId.length > 128 || rawId === '__proto__' || rawId === 'constructor')) {
          sendJson(res, 400, { error: 'Invalid project id' })
          return
        }
        const id = rawId ? rawId.trim() : crypto.randomUUID()
        const project = { ...body, id, updatedAt: new Date().toISOString() }
        if (project.revision != null && (!Number.isSafeInteger(project.revision) || project.revision < 1)) {
          sendJson(res, 400, { error: 'Invalid project revision' })
          return
        }
        if (!(await storage.upsertProject(ws, project))) {
          const current = await storage.getProject(ws, id)
          sendJson(res, 409, { error: 'Stale project revision', revision: current?.revision })
          return
        }
        sendJson(res, 200, { project })
        return
      }

      if (pathname.startsWith('/api/projects/') && req.method === 'GET') {
        const ws = resolveRequestWorkspace(req, url)
        const id = safeDecodeComponent(pathname.slice('/api/projects/'.length))
        const project = await storage.getProject(ws, id)
        if (!project) {
          sendJson(res, 404, { error: 'Project not found' })
          return
        }
        sendJson(res, 200, { project })
        return
      }

      if (pathname.startsWith('/api/projects/') && req.method === 'DELETE') {
        const ws = resolveRequestWorkspace(req, url)
        const id = safeDecodeComponent(pathname.slice('/api/projects/'.length))
        await storage.deleteProject(ws, id)
        sendJson(res, 200, { deleted: true })
        return
      }

      if (pathname === '/api/import/capcut-draft' && req.method === 'POST') {
        const ws = resolveRequestWorkspace(req, url)
        const body = await readJsonBody(req)
        const project = convertCapCutDraftToProject(body.draft || body, body.name || 'Imported CapCut Draft')
        await storage.upsertProject(ws, project)
        sendJson(res, 200, { project })
        return
      }

      if (pathname === '/api/tts' && req.method === 'POST') {
        const ws = resolveRequestWorkspace(req, url)
        const body = await readJsonBody(req, 64 * 1024)
        let cleanText
        try {
          cleanText = sanitizeTtsText(body?.text)
        } catch (e) {
          sendJson(res, 400, { error: e.message })
          return
        }
        const id = crypto.randomBytes(6).toString('hex')
        const storedName = `tts-${id}.wav`
        const dest = safeResolve(ws.mediaDir, storedName)
        const stagePath = storage.useS3 ? safeResolve(ws.mediaDir, `.stage-${storedName}`) : dest
        const engine = await generateTtsWavFile(cleanText, stagePath, body?.rate)
        const wavBuf = fs.readFileSync(stagePath)
        const { duration, waveform } = inspectWavBuffer(wavBuf)
        try {
          await storage.putObjectFromFile(ws, 'media', storedName, stagePath, 'audio/wav', safeResolve)
        } finally {
          if (storage.useS3) safeUnlink(stagePath)
        }
        const wsSuffix = ws.id ? `?ws=${encodeURIComponent(ws.id)}` : ''
        const entry = {
          id,
          originalName: `TTS: ${cleanText.slice(0, 28)}.wav`,
          storedName,
          mimeType: 'audio/wav',
          size: wavBuf.length,
          url: `/api/media/${encodeURIComponent(storedName)}${wsSuffix}`,
          createdAt: new Date().toISOString(),
        }
        await storage.addMedia(ws, entry)
        sendJson(res, 200, {
          media: entry,
          url: entry.url,
          duration,
          waveform,
          engine,
        })
        return
      }

      if (pathname === '/api/media' && req.method === 'GET') {
        const ws = resolveRequestWorkspace(req, url)
        const media = await storage.listMedia(ws)
        sendJson(res, 200, { media })
        return
      }

      if (pathname === '/api/media' && req.method === 'POST') {
        const ws = resolveRequestWorkspace(req, url)
        const rawName = readFilename(req, 'media.bin')
        const mimeType = String(req.headers['x-mime-type'] || 'application/octet-stream')
        const { id, storedName, stagePath } = makeStoredMediaTarget(ws, rawName)
        const { size } = await streamBodyToFile(req, stagePath)
        if (size === 0) {
          safeUnlink(stagePath)
          sendJson(res, 400, { error: 'Uploaded media file is empty' })
          return
        }
        const entry = await publishMedia(req, ws, { id, rawName, storedName, stagePath, mimeType, size })
        sendJson(res, 200, { media: entry })
        return
      }

      if (pathname === '/api/media/chunk' && req.method === 'POST') {
        const ws = resolveRequestWorkspace(req, url)
        const uploadId = String(req.headers['x-upload-id'] || '').trim()
        if (!/^[a-zA-Z0-9_-]{6,64}$/.test(uploadId)) {
          sendJson(res, 400, { error: 'Invalid X-Upload-Id header' })
          return
        }
        const chunkIndex = Number.parseInt(String(req.headers['x-chunk-index'] ?? '-1'), 10)
        const totalChunks = Number.parseInt(String(req.headers['x-total-chunks'] ?? '0'), 10)
        if (!Number.isInteger(chunkIndex) || !Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 1024 || chunkIndex < 0 || chunkIndex >= totalChunks) {
          sendJson(res, 400, { error: 'Invalid chunk index or total chunks' })
          return
        }
        const rawName = readFilename(req, 'media.bin')
        const mimeType = String(req.headers['x-mime-type'] || 'application/octet-stream')
        const temp = safeResolve(ws.mediaDir, `.tmp-${uploadId}-${crypto.randomUUID()}.writing`)
        try {
          const { size } = await streamBodyToFile(req, temp)
          if (!size) {
            sendJson(res, 400, { error: 'Uploaded chunk is empty' })
            return
          }
          const result = await uploads.accept(
            { ws, uploadId, index: chunkIndex, count: totalChunks, rawName, mimeType, temp, size },
            async (assemble, totalSize) => {
              const { id, storedName, stagePath } = makeStoredMediaTarget(ws, rawName)
              try {
                await assemble(stagePath)
                const media = await publishMedia(req, ws, { id, rawName, storedName, stagePath, mimeType, size: totalSize })
                return { complete: true, media }
              } catch (err) {
                safeUnlink(stagePath)
                throw err
              }
            }
          )
          sendJson(res, 200, result)
        } finally {
          safeUnlink(temp)
        }
        return
      }

      if (pathname.startsWith('/api/media/') && (req.method === 'GET' || req.method === 'HEAD')) {
        const ws = resolveRequestWorkspace(req, url, true)
        const safeName = extractRouteFilename(pathname, '/api/media/')
        const ext = path.extname(safeName).toLowerCase()
        await storage.serveObjectWithRange({
          req,
          res,
          ws,
          kind: 'media',
          filename: safeName,
          contentType: MIME_TYPES[ext] || 'application/octet-stream',
          cacheControl: 'private, max-age=3600',
          resolveSafe: safeResolve,
          securityHeaders,
          sendJson,
        })
        return
      }

      if (pathname === '/api/stabilize/analyze' && req.method === 'POST') {
        const ws = resolveRequestWorkspace(req, url)
        const body = await readJsonBody(req)
        const rawSrc = String(body?.src || '').trim()
        const cleanPath = rawSrc.split('?')[0]
        if (!cleanPath.startsWith('/api/media/')) {
          sendJson(res, 400, { error: 'Expected /api/media/<filename> source URL' })
          return
        }
        const safeName = extractRouteFilename(cleanPath, '/api/media/')
        const vidstabOk = await checkVidstabSupport()
        if (!vidstabOk) {
          sendJson(res, 501, { supported: false, error: 'FFmpeg vidstab filter unavailable' })
          return
        }
        const matPath = safeResolve(ws.exportsDir, `.vstab-src-${crypto.randomBytes(4).toString('hex')}-${safeName}`)
        const { filePath, temporary } = await storage.materializeObjectToFile(ws, 'media', safeName, matPath, safeResolve)
        try {
          if (!fs.existsSync(filePath)) {
            sendJson(res, 404, { error: 'Media file not found' })
            return
          }
          const motion = await analyzeVideoMotionWithVidstab(ws, safeName, filePath)
          sendJson(res, 200, { supported: true, motion })
        } finally {
          if (temporary) safeUnlink(filePath)
        }
        return
      }

      if (pathname.startsWith('/api/media/') && req.method === 'DELETE') {
        const ws = resolveRequestWorkspace(req, url)
        const safeName = extractRouteFilename(pathname, '/api/media/')
        await storage.deleteObject(ws, 'media', safeName, safeResolve)
        await storage.deleteMediaMeta(ws, safeName)
        sendJson(res, 200, { deleted: true })
        return
      }

      if (pathname === '/api/exports' && req.method === 'GET') {
        const ws = resolveRequestWorkspace(req, url)
        const exportsList = await storage.listExports(ws)
        sendJson(res, 200, { exports: exportsList })
        return
      }

      if (pathname.startsWith('/api/exports/') && (req.method === 'GET' || req.method === 'HEAD')) {
        const ws = resolveRequestWorkspace(req, url, true)
        const safeName = extractRouteFilename(pathname, '/api/exports/')
        const ext = path.extname(safeName).toLowerCase()
        await storage.serveObjectWithRange({
          req,
          res,
          ws,
          kind: 'exports',
          filename: safeName,
          contentType: MIME_TYPES[ext] || 'application/octet-stream',
          cacheControl: 'private, max-age=300',
          resolveSafe: safeResolve,
          securityHeaders,
          sendJson,
        })
        return
      }

      if (pathname === '/api/export/upload-audio' && req.method === 'POST') {
        const ws = resolveRequestWorkspace(req, url)
        const id = crypto.randomBytes(6).toString('hex')
        const audioName = `tmp-audio-${id}.wav`
        const audioPath = safeResolve(ws.exportsDir, audioName)
        const { size } = await streamBodyToFile(req, audioPath)
        if (size === 0) {
          safeUnlink(audioPath)
          sendJson(res, 400, { error: 'Uploaded audio file is empty' })
          return
        }
        sendJson(res, 200, { audioFile: audioName })
        return
      }

      if (pathname === '/api/export/render' && req.method === 'POST') {
        const ws = resolveRequestWorkspace(req, url)
        if (!hasExportCapacity()) {
          sendJson(res, 503, { error: 'Export server busy: concurrent render queue is full' })
          return
        }
        const format = String(req.headers['x-export-format'] || 'mp4').toLowerCase()
        const fps = Math.min(60, Math.max(15, parseInt(String(req.headers['x-export-fps'] || '30'), 10) || 30))
        // A vertical 4K frame has the same pixel budget as a horizontal one.
        const requestedWidth = Number(req.headers['x-export-width'] || 1920)
        const requestedHeight = Number(req.headers['x-export-height'] || 1080)
        if (![requestedWidth, requestedHeight].every(n => Number.isSafeInteger(n) && n > 0)) {
          sendJson(res, 400, { error: 'Invalid export dimensions' })
          return
        }
        const scale = Math.min(1, 3840 / Math.max(requestedWidth, requestedHeight), 2160 / Math.min(requestedWidth, requestedHeight))
        const even = (edge) => Math.max(2, 2 * Math.round(edge * scale / 2))
        const width = even(requestedWidth)
        const height = even(requestedHeight)
        const quality = String(req.headers['x-export-quality'] || 'high')
        const rawName = readFilename(req, 'capcut-export').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100)
        const inputType = String(req.headers['x-input-type'] || 'video/webm').toLowerCase()
        const audioHeader = req.headers['x-audio-file'] ? String(req.headers['x-audio-file']) : ''
        if (audioHeader && (!/^tmp-audio-[a-f0-9]{12}\.wav$/.test(audioHeader) || !fs.existsSync(safeResolve(ws.exportsDir, audioHeader)))) {
          sendJson(res, 409, { error: 'Missing audio track. Please upload the audio again.' })
          return
        }
        const audioFile = audioHeader ? safeResolve(ws.exportsDir, audioHeader) : null

        const id = crypto.randomBytes(5).toString('hex')
        const inputExt = inputType.includes('wav') ? 'wav' : 'webm'
        const inputFile = safeResolve(ws.exportsDir, `${id}-src.${inputExt}`)
        const { size } = await streamBodyToFile(req, inputFile)
        if (size === 0) {
          safeUnlink(inputFile)
          sendJson(res, 400, { error: 'Export source payload is empty' })
          return
        }

        const outExt = ['mp4', 'mov', 'webm', 'gif', 'mp3', 'wav'].includes(format) ? format : 'mp4'
        const outName = `${path.basename(rawName, path.extname(rawName))}-${id}.${outExt}`
        const outputFile = safeResolve(ws.exportsDir, outName)

        const ffmpegInfo = await checkFfmpeg()
        const hasSeparateAudio = Boolean(audioFile)

        let acquired = false
        try {
          await acquireExportSlot()
          acquired = true
          if (hasSeparateAudio && !ffmpegInfo.available) throw new Error('FFmpeg is required to mux audio')
          if (!ffmpegInfo.available && (outExt === 'webm' || outExt === 'wav')) {
            fs.renameSync(inputFile, outputFile)
          } else if (inputExt === 'wav' && outExt === 'wav') {
            fs.renameSync(inputFile, outputFile)
          } else if (!ffmpegInfo.available) {
            throw new Error('FFmpeg is required to transcode this format')
          } else {
            const crf = quality === 'lossless' ? '14' : quality === 'high' ? '18' : quality === 'low' ? '28' : '22'
            const args = ['-y', '-i', inputFile]
            if (hasSeparateAudio && outExt !== 'gif' && outExt !== 'mp3' && outExt !== 'wav') {
              args.push('-i', audioFile)
            }

            if (outExt === 'mp3') {
              args.push('-vn', '-c:a', 'libmp3lame', '-b:a', '320k', outputFile)
            } else if (outExt === 'wav') {
              args.push('-vn', '-c:a', 'pcm_s16le', outputFile)
            } else if (outExt === 'gif') {
              args.push('-vf', `fps=${Math.min(fps, 24)},scale=${Math.min(width, 960)}:-1:flags=lanczos`, outputFile)
            } else if (outExt === 'webm') {
              if (hasSeparateAudio) {
                args.push('-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'libopus', '-shortest', outputFile)
              } else {
                args.push('-c:v', 'copy', '-an', outputFile)
              }
            } else {
              if (hasSeparateAudio) {
                args.push('-map', '0:v:0', '-map', '1:a:0')
              }
              args.push(
                '-threads', String(ffmpegThreads),
                '-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps}`,
                '-c:v', 'libx264',
                '-preset', ffmpegPreset,
                '-crf', crf,
                '-pix_fmt', 'yuv420p',
                ...(hasSeparateAudio ? ['-c:a', 'aac', '-b:a', '192k', '-shortest'] : ['-an']),
                '-movflags', '+faststart',
                outputFile
              )
            }

            await new Promise((resolve, reject) => {
              const p = spawn('ffmpeg', args, { windowsHide: true })
              let stderr = ''
              let timedOut = false
              const timer = setTimeout(() => {
                timedOut = true
                try { p.kill('SIGKILL') } catch {}
              }, exportTimeoutMs)
              p.stderr.on('data', (d) => { stderr += d.toString() })
              p.on('error', (err) => {
                clearTimeout(timer)
                reject(err)
              })
              p.on('close', (code) => {
                clearTimeout(timer)
                if (timedOut) reject(new Error(`FFmpeg render timed out after ${exportTimeoutMs}ms`))
                else if (code === 0) resolve()
                else reject(new Error(`FFmpeg exited ${code}: ${stderr.slice(-400)}`))
              })
            })
          }
        } catch (err) {
          safeUnlink(outputFile)
          throw err
        } finally {
          if (acquired) releaseExportSlot()
          safeUnlink(inputFile)
          safeUnlink(audioFile)
        }

        const stat = fs.statSync(outputFile)
        const outContentType = MIME_TYPES[`.${outExt}`] || 'application/octet-stream'
        try {
          await storage.putObjectFromFile(ws, 'exports', outName, outputFile, outContentType, safeResolve)
        } finally {
          if (storage.useS3) safeUnlink(outputFile)
        }
        const wsSuffix = ws.id ? `?ws=${encodeURIComponent(ws.id)}` : ''
        const record = {
          id,
          filename: outName,
          format: outExt,
          width,
          height,
          fps,
          size: stat.size,
          url: `/api/exports/${encodeURIComponent(outName)}${wsSuffix}`,
          createdAt: new Date().toISOString(),
        }
        await storage.addExport(ws, record)
        sendJson(res, 200, { export: record })
        return
      }

      // Serve built static frontend if dist/ exists
      if (fs.existsSync(DIST_DIR)) {
        const cleanUrl = pathname === '/' ? '/index.html' : pathname
        const candidate = path.resolve(DIST_DIR, '.' + cleanUrl)
        const rel = path.relative(path.resolve(DIST_DIR), candidate)
        if (!rel.startsWith('..') && !path.isAbsolute(rel) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          const ext = path.extname(candidate).toLowerCase()
          const cacheControl = pathname.startsWith('/assets/')
            ? 'public, max-age=31536000, immutable'
            : 'no-cache'
          serveFileWithRange(req, res, candidate, MIME_TYPES[ext] || 'application/octet-stream', cacheControl)
          return
        }
        const indexFallback = path.join(DIST_DIR, 'index.html')
        if (fs.existsSync(indexFallback)) {
          serveFileWithRange(req, res, indexFallback, 'text/html; charset=utf-8', 'no-cache')
          return
        }
      }

      sendJson(res, 404, { error: 'Not found' })
    } catch (err) {
      const status = err?.statusCode || 500
      sendJson(res, status, { error: err instanceof Error ? err.message : 'Internal error' })
    }
  })

  server.on('close', () => {
    if (ttlTimer) clearInterval(ttlTimer)
    uploads.close()
    void storage.close()
  })

  return {
    server,
    dataDir,
    mediaDir,
    exportsDir,
    dbFile,
    workspacesRoot,
    cleanupExpiredExports,
    storage,
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1'
  const port = Number(process.env.PORT || process.env.CAPCUT_PORT) || 4177
  const { server, dataDir } = createCapCutServer()

  const shutdown = (signal) => {
    console.log(`Received ${signal}, shutting down CapCut server gracefully...`)
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 5000).unref()
  }
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))

  server.listen(port, host, () => {
    console.log(`CapCut Web Studio Server listening at http://${host}:${port}`)
    console.log(`Workspace & Media Storage strictly inside: ${dataDir}`)
  })
}
