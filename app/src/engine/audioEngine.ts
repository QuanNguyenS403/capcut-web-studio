import type { BeatMarker, Clip, Project } from '../types/editor'
import { resolveFastMediaSrc } from './db'

const AUDIO_CACHE_LIMIT = 8
const audioBufferCache = new Map<string, AudioBuffer>()

export function clearAudioBufferCache(): void {
  audioBufferCache.clear()
}

function getCachedAudioBuffer(key: string): AudioBuffer | null {
  const hit = audioBufferCache.get(key)
  if (!hit) return null
  audioBufferCache.delete(key)
  audioBufferCache.set(key, hit)
  return hit
}

function setCachedAudioBuffer(key: string, buf: AudioBuffer): void {
  if (!key) return
  if (audioBufferCache.has(key)) audioBufferCache.delete(key)
  audioBufferCache.set(key, buf)
  while (audioBufferCache.size > AUDIO_CACHE_LIMIT) {
    const oldest = audioBufferCache.keys().next().value
    if (!oldest) break
    audioBufferCache.delete(oldest)
  }
}

export function getEffectiveAudioRate(clip: Clip): number {
  const base = Math.max(0.25, Math.min(4, clip.speed.rate || 1))
  if (clip.audioEffect === 'chipmunk') return Math.min(4, base * 1.38)
  if (clip.audioEffect === 'deep') return Math.max(0.25, base * 0.76)
  return base
}

export function computeReversedAudioOffset(
  bufDuration: number,
  sourceStart: number,
  playDur: number,
  rate: number
): number {
  if (!Number.isFinite(bufDuration) || bufDuration <= 0) return 0
  const maxOffset = Math.max(0, bufDuration - 0.01)
  const raw = bufDuration - Math.max(0, sourceStart) - Math.max(0, playDur) * Math.max(0.1, rate)
  return Number(Math.max(0, Math.min(maxOffset, raw)).toFixed(4))
}

export function extractWaveformFromSamples(samples: Float32Array, buckets = 48): number[] {
  if (!samples || samples.length === 0) {
    return Array.from({ length: buckets }, () => 0.15)
  }
  const out: number[] = []
  const step = Math.max(1, Math.floor(samples.length / buckets))
  for (let b = 0; b < buckets; b++) {
    let peak = 0
    const start = b * step
    const end = Math.min(samples.length, start + step)
    for (let i = start; i < end; i++) {
      const v = Math.abs(samples[i])
      if (v > peak) peak = v
    }
    out.push(Number(Math.max(0.06, Math.min(1, peak)).toFixed(3)))
  }
  return out
}

export function computeBeatTimestampsFromPcm(
  samples: Float32Array,
  sampleRate: number,
  options: { minIntervalSec?: number; maxBeats?: number; sensitivity?: number } = {}
): number[] {
  if (!samples || samples.length === 0 || sampleRate <= 0) return []
  const minIntervalSec = options.minIntervalSec ?? 0.28
  const maxBeats = options.maxBeats ?? 64
  const sensitivity = options.sensitivity ?? 1.35

  const hopSamples = Math.max(64, Math.floor(sampleRate * 0.02))
  const winSamples = Math.max(hopSamples, Math.floor(sampleRate * 0.04))
  const numFrames = Math.floor((samples.length - winSamples) / hopSamples) + 1
  if (numFrames < 4) return []

  const rms = new Float32Array(numFrames)
  for (let f = 0; f < numFrames; f++) {
    const start = f * hopSamples
    let sum = 0
    for (let i = 0; i < winSamples; i++) {
      const s = samples[start + i]
      sum += s * s
    }
    rms[f] = Math.sqrt(sum / winSamples)
  }

  // Positive spectral/energy flux (half-wave rectified onset strength)
  const flux = new Float32Array(numFrames)
  for (let f = 1; f < numFrames; f++) {
    const diff = rms[f] - rms[f - 1]
    flux[f] = diff > 0 ? diff : 0
  }

  let globalMaxFlux = 0
  for (let f = 0; f < numFrames; f++) {
    if (flux[f] > globalMaxFlux) globalMaxFlux = flux[f]
  }
  if (globalMaxFlux < 1e-5) return []

  const winRadius = 12 // ~0.48s local window
  const peaks: number[] = []
  let lastBeatTime = -minIntervalSec

  for (let f = 1; f < numFrames - 1; f++) {
    const val = flux[f]
    if (val < flux[f - 1] || val < flux[f + 1]) continue
    if (val < globalMaxFlux * 0.14) continue

    const lo = Math.max(0, f - winRadius)
    const hi = Math.min(numFrames - 1, f + winRadius)
    const count = hi - lo + 1
    let mean = 0
    for (let k = lo; k <= hi; k++) mean += flux[k]
    mean /= count

    let variance = 0
    for (let k = lo; k <= hi; k++) {
      const d = flux[k] - mean
      variance += d * d
    }
    const std = Math.sqrt(variance / count)
    const threshold = mean + sensitivity * std

    if (val > threshold) {
      const timeSec = Number(((f * hopSamples) / sampleRate).toFixed(2))
      if (timeSec - lastBeatTime >= minIntervalSec) {
        peaks.push(timeSec)
        lastBeatTime = timeSec
        if (peaks.length >= maxBeats) break
      }
    }
  }

  return peaks
}

export function detectSpeechSegmentsFromPcm(
  samples: Float32Array,
  sampleRate: number,
  baseOffsetSec = 0
): { start: number; end: number }[] {
  if (!samples || samples.length === 0 || sampleRate <= 0) return []
  const frameSamples = Math.max(128, Math.floor(sampleRate * 0.025))
  const numFrames = Math.floor(samples.length / frameSamples)
  if (numFrames === 0) return []

  const energies = new Float32Array(numFrames)
  let maxE = 0
  for (let f = 0; f < numFrames; f++) {
    let sum = 0
    const off = f * frameSamples
    for (let i = 0; i < frameSamples; i++) {
      const s = samples[off + i]
      sum += s * s
    }
    const e = Math.sqrt(sum / frameSamples)
    energies[f] = e
    if (e > maxE) maxE = e
  }
  if (maxE < 1e-4) return []

  const sorted = Array.from(energies).sort((a, b) => a - b)
  const noiseFloor = sorted[Math.floor(sorted.length * 0.2)] || 0
  const threshold = Math.max(maxE * 0.16, noiseFloor * 2.4)

  const frameDur = frameSamples / sampleRate
  const rawSegments: { start: number; end: number }[] = []
  let active = false
  let segStart = 0
  let silenceFrames = 0
  const hangoverFrames = 6 // ~150ms

  for (let f = 0; f < numFrames; f++) {
    const voiced = energies[f] >= threshold
    if (voiced) {
      if (!active) {
        active = true
        segStart = f * frameDur
      }
      silenceFrames = 0
    } else if (active) {
      silenceFrames++
      if (silenceFrames >= hangoverFrames) {
        const segEnd = (f - hangoverFrames + 1) * frameDur
        if (segEnd - segStart >= 0.22) {
          rawSegments.push({ start: segStart, end: segEnd })
        }
        active = false
        silenceFrames = 0
      }
    }
  }
  if (active) {
    const segEnd = numFrames * frameDur
    if (segEnd - segStart >= 0.22) {
      rawSegments.push({ start: segStart, end: segEnd })
    }
  }

  // Merge segments closer than 0.28s
  const merged: { start: number; end: number }[] = []
  for (const seg of rawSegments) {
    const prev = merged[merged.length - 1]
    if (prev && seg.start - prev.end < 0.28) {
      prev.end = seg.end
    } else {
      merged.push({ ...seg })
    }
  }

  return merged.map((s) => ({
    start: Number((baseOffsetSec + s.start).toFixed(2)),
    end: Number((baseOffsetSec + s.end).toFixed(2)),
  }))
}

export async function decodeAudioFromSrc(
  src: string,
  options: { maxBytes?: number; timeoutMs?: number } = {}
): Promise<AudioBuffer | null> {
  if (!src) return null
  const fastSrc = resolveFastMediaSrc(src)
  const cached = getCachedAudioBuffer(fastSrc) ?? getCachedAudioBuffer(src)
  if (cached) return cached

  if (typeof window === 'undefined') return null
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return null

  const controller = typeof AbortController !== 'undefined' && options.timeoutMs ? new AbortController() : null
  const timer =
    controller && options.timeoutMs ? setTimeout(() => controller.abort(), options.timeoutMs) : null

  try {
    const resp = await fetch(fastSrc, controller ? { signal: controller.signal } : undefined)
    if (!resp.ok) return null
    const contentLen = Number(resp.headers?.get?.('content-length') || 0)
    if (options.maxBytes && contentLen > options.maxBytes) {
      return null
    }
    const arr = await resp.arrayBuffer()
    if (options.maxBytes && arr.byteLength > options.maxBytes) {
      return null
    }
    const ctx = new AudioCtx()
    try {
      const decoded = await ctx.decodeAudioData(arr)
      setCachedAudioBuffer(fastSrc, decoded)
      if (src !== fastSrc) setCachedAudioBuffer(src, decoded)
      return decoded
    } finally {
      ctx.close().catch(() => {})
    }
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export async function extractAudioWaveformPeaks(
  src: string,
  buckets = 48,
  options: { maxBytes?: number; timeoutMs?: number } = {}
): Promise<number[] | null> {
  const buf = await decodeAudioFromSrc(src, options)
  if (!buf) return null
  return extractWaveformFromSamples(buf.getChannelData(0), buckets)
}

function getSliceSamples(buf: AudioBuffer, clip: Clip): { samples: Float32Array; sampleRate: number } {
  const ch = buf.getChannelData(0)
  const sr = buf.sampleRate
  const startIdx = Math.max(0, Math.min(ch.length, Math.floor(clip.sourceStart * sr)))
  const spanSamples = Math.floor(clip.duration * getEffectiveAudioRate(clip) * sr)
  const endIdx = Math.max(startIdx, Math.min(ch.length, startIdx + spanSamples))
  return { samples: ch.subarray(startIdx, endIdx), sampleRate: sr }
}

export async function detectBeatsFromProjectAudio(
  project: Project,
  targetClip?: Clip | null
): Promise<BeatMarker[]> {
  const candidates: Clip[] = []
  if (targetClip?.src && (targetClip.kind === 'audio' || targetClip.kind === 'video')) {
    candidates.push(targetClip)
  } else {
    for (const tr of project.tracks) {
      if (tr.muted) continue
      for (const c of tr.clips) {
        if (!c.muted && c.src && (c.kind === 'audio' || c.kind === 'video')) {
          candidates.push(c)
        }
      }
    }
  }

  const allTimes: number[] = []
  for (const clip of candidates) {
    if (!clip.src) continue
    const buf = await decodeAudioFromSrc(clip.src)
    if (!buf) continue
    const { samples, sampleRate } = getSliceSamples(buf, clip)
    const rate = getEffectiveAudioRate(clip)
    const localBeats = computeBeatTimestampsFromPcm(samples, sampleRate, { minIntervalSec: 0.28, maxBeats: 48 })
    for (const lt of localBeats) {
      const timelineT = Number((clip.start + lt / rate).toFixed(2))
      if (timelineT <= clip.start + clip.duration + 0.02) {
        allTimes.push(timelineT)
      }
    }
  }

  const deduped: number[] = []
  for (const t of allTimes.sort((a, b) => a - b)) {
    if (deduped.length === 0 || t - deduped[deduped.length - 1] >= 0.22) {
      deduped.push(t)
    }
  }

  return deduped.map((time, i) => ({
    id: `beat-${Date.now()}-${i}`,
    time,
    label: `Beat ${i + 1}`,
    color: '#00E5FF',
  }))
}

export async function detectSpeechSegmentsFromProjectAudio(
  project: Project
): Promise<{ start: number; end: number }[]> {
  const segments: { start: number; end: number }[] = []
  for (const tr of project.tracks) {
    if (tr.muted) continue
    for (const clip of tr.clips) {
      if (clip.muted || !clip.src || (clip.kind !== 'audio' && clip.kind !== 'video')) continue
      const buf = await decodeAudioFromSrc(clip.src)
      if (!buf) continue
      const { samples, sampleRate } = getSliceSamples(buf, clip)
      const rate = getEffectiveAudioRate(clip)
      const raw = detectSpeechSegmentsFromPcm(samples, sampleRate, 0)
      for (const s of raw) {
        segments.push({
          start: Number((clip.start + s.start / rate).toFixed(2)),
          end: Number(Math.min(clip.start + clip.duration, clip.start + s.end / rate).toFixed(2)),
        })
      }
    }
  }
  return segments.sort((a, b) => a.start - b.start)
}

export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels)
  const sampleRate = buffer.sampleRate
  const length = buffer.length
  const byteLength = 44 + length * numChannels * 2
  const arrayBuf = new ArrayBuffer(byteLength)
  const view = new DataView(arrayBuf)

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }

  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + length * numChannels * 2, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * numChannels * 2, true)
  view.setUint16(32, numChannels * 2, true)
  view.setUint16(34, 16, true)
  writeStr(36, 'data')
  view.setUint32(40, length * numChannels * 2, true)

  const ch0 = buffer.getChannelData(0)
  const ch1 = numChannels > 1 ? buffer.getChannelData(1) : ch0

  let offset = 44
  for (let i = 0; i < length; i++) {
    const s0 = Math.max(-1, Math.min(1, ch0[i]))
    view.setInt16(offset, s0 < 0 ? s0 * 0x8000 : s0 * 0x7fff, true)
    offset += 2
    if (numChannels > 1) {
      const s1 = Math.max(-1, Math.min(1, ch1[i]))
      view.setInt16(offset, s1 < 0 ? s1 * 0x8000 : s1 * 0x7fff, true)
      offset += 2
    }
  }

  return new Blob([arrayBuf], { type: 'audio/wav' })
}

function reverseAudioBuffer(ctx: BaseAudioContext, buf: AudioBuffer): AudioBuffer {
  const out = ctx.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate)
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.getChannelData(c)
    const dst = out.getChannelData(c)
    for (let i = 0, j = src.length - 1; i < src.length; i++, j--) {
      dst[i] = src[j]
    }
  }
  return out
}

export async function renderTimelineAudioWav(
  project: Project,
  duration: number
): Promise<{ wavBlob: Blob | null; hasAudio: boolean }> {
  const OfflineCtx =
    typeof window !== 'undefined'
      ? (window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext)
      : undefined

  if (!OfflineCtx || duration <= 0) {
    return { wavBlob: null, hasAudio: false }
  }

  const collectAudible = (clip: Clip, parentStart = 0, parentVolumeMul = 1) => {
    if (clip.muted || clip.volume <= 0) return
    if (clip.compoundChildren && clip.compoundChildren.length > 0) {
      const volMul = parentVolumeMul * Math.max(0, Math.min(2, clip.volume / 100))
      for (const child of clip.compoundChildren) {
        collectAudible(child, parentStart + clip.start, volMul)
      }
      return
    }
    if (!clip.src) return
    if (clip.kind === 'audio' || clip.kind === 'video') {
      audibleClips.push({
        ...clip,
        start: parentStart + clip.start,
        volume: Math.round(clip.volume * parentVolumeMul),
      })
    }
  }

  const audibleClips: Clip[] = []
  for (const track of project.tracks) {
    if (track.muted) continue
    for (const clip of track.clips) {
      if (clip.kind === 'video' && track.hidden && !clip.compoundChildren?.length) continue
      collectAudible(clip)
    }
  }

  if (audibleClips.length === 0) {
    return { wavBlob: null, hasAudio: false }
  }

  const sampleRate = 44100
  const totalFrames = Math.max(1, Math.ceil(duration * sampleRate))
  const offline = new OfflineCtx(2, totalFrames, sampleRate)
  const decodedCache = new Map<string, AudioBuffer | null>()

  let scheduledCount = 0

  for (const clip of audibleClips) {
    if (!clip.src) continue
    let decoded = decodedCache.get(clip.src)
    if (decoded === undefined) {
      try {
        const resp = await fetch(resolveFastMediaSrc(clip.src))
        if (!resp.ok) throw new Error('Media unavailable')
        const arr = await resp.arrayBuffer()
        decoded = await offline.decodeAudioData(arr)
      } catch {
        decoded = null
      }
      decodedCache.set(clip.src, decoded)
    }
    if (!decoded) {
      if (clip.kind === 'audio') throw new Error(`Không đọc được âm thanh của “${clip.name}”. Hãy kiểm tra tệp gốc.`)
      continue
    }

    const buf = clip.speed.reverse ? reverseAudioBuffer(offline, decoded) : decoded
    const srcNode = offline.createBufferSource()
    srcNode.buffer = buf
    const rate = getEffectiveAudioRate(clip)
    srcNode.playbackRate.value = rate

    let tail: AudioNode = srcNode

    if (clip.noiseReduction) {
      const hp = offline.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = 95
      const lp = offline.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 7800
      tail.connect(hp)
      hp.connect(lp)
      tail = lp
    }

    if (clip.voiceIsolation) {
      const bp = offline.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 1400
      bp.Q.value = 0.75
      tail.connect(bp)
      tail = bp
    }

    if ((clip.enhanceVoice ?? 0) > 0) {
      const amt = Math.max(0, Math.min(1, (clip.enhanceVoice ?? 0) / 100))
      const hp = offline.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = 85
      const presence = offline.createBiquadFilter()
      presence.type = 'peaking'
      presence.frequency.value = 2600
      presence.Q.value = 1.1
      presence.gain.value = 2 + amt * 5.5
      tail.connect(hp)
      hp.connect(presence)
      tail = presence
    }

    if (clip.audioEffect === 'telephone') {
      const bp = offline.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 1100
      bp.Q.value = 2.6
      tail.connect(bp)
      tail = bp
    } else if (clip.audioEffect === 'radio') {
      const bp = offline.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 1550
      bp.Q.value = 1.8
      tail.connect(bp)
      tail = bp
    } else if (clip.audioEffect === 'lofi') {
      const lp = offline.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 1800
      tail.connect(lp)
      tail = lp
    } else if (clip.audioEffect === 'echo' || clip.audioEffect === 'robot') {
      const delay = offline.createDelay(1.0)
      delay.delayTime.value = clip.audioEffect === 'robot' ? 0.015 : 0.22
      const fb = offline.createGain()
      fb.gain.value = clip.audioEffect === 'robot' ? 0.65 : 0.36
      const mix = offline.createGain()
      mix.gain.value = 1.0
      tail.connect(mix)
      tail.connect(delay)
      delay.connect(fb)
      fb.connect(delay)
      delay.connect(mix)
      tail = mix
    }

    const gainNode = offline.createGain()
    const baseGain = Math.max(0, Math.min(2, clip.volume / 100))
    const startAt = Math.max(0, clip.start)
    const clipEnd = Math.min(duration, clip.start + clip.duration)
    const playDur = Math.max(0.05, clipEnd - startAt)

    if (clip.fadeIn > 0) {
      const fi = Math.min(clip.fadeIn, playDur * 0.5)
      gainNode.gain.setValueAtTime(0.0001, startAt)
      gainNode.gain.linearRampToValueAtTime(baseGain, startAt + fi)
    } else {
      gainNode.gain.setValueAtTime(baseGain, startAt)
    }

    if (clip.fadeOut > 0) {
      const fo = Math.min(clip.fadeOut, playDur * 0.5)
      const fadeStart = Math.max(startAt, clipEnd - fo)
      gainNode.gain.setValueAtTime(baseGain, fadeStart)
      gainNode.gain.linearRampToValueAtTime(0.0001, clipEnd)
    }

    tail.connect(gainNode)
    gainNode.connect(offline.destination)

    const offset = clip.speed.reverse
      ? computeReversedAudioOffset(buf.duration, clip.sourceStart, playDur, rate)
      : Math.max(0, Math.min(buf.duration - 0.01, clip.sourceStart))
    srcNode.start(startAt, offset, playDur * rate)
    scheduledCount++
  }

  if (scheduledCount === 0) {
    return { wavBlob: null, hasAudio: false }
  }

  const rendered = await offline.startRendering()
  return { wavBlob: audioBufferToWavBlob(rendered), hasAudio: true }
}
