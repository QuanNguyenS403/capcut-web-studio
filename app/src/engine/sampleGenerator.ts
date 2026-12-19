// Offline procedural audio & visual sample generators so users can test
// video, green-screen chroma key, SFX, and music tracks with zero external downloads.

function encodeWavDataUrl(samples: Float32Array, sampleRate = 22050): string {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeStr(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  let offset = 44
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
    offset += 2
  }
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return `data:audio/wav;base64,${btoa(binary)}`
}

export function generateSfxUrl(id: string): { url: string; waveform: number[]; duration: number } {
  let dur = 0.8
  if (id === 'sfx-impact') dur = 1.4
  else if (id === 'sfx-pop') dur = 0.35
  else if (id === 'sfx-shutter') dur = 0.3
  else if (id === 'sfx-riser') dur = 2.0
  else if (id === 'sfx-lofi-beat' || id === 'sfx-synth-wave') dur = 8.0

  const sr = dur >= 4 ? 11025 : 22050

  const len = Math.floor(sr * dur)
  const data = new Float32Array(len)

  for (let i = 0; i < len; i++) {
    const t = i / sr
    const p = i / len
    if (id === 'sfx-whoosh') {
      const env = Math.sin(Math.PI * p)
      const noise = (Math.random() * 2 - 1) * 0.45
      const sweep = Math.sin(2 * Math.PI * (120 + 600 * Math.sin(Math.PI * p)) * t) * 0.25
      data[i] = (noise + sweep) * env
    } else if (id === 'sfx-impact') {
      const env = Math.exp(-t * 3.8)
      const freq = 140 * Math.exp(-t * 4) + 38
      data[i] = Math.sin(2 * Math.PI * freq * t) * env * 0.9
    } else if (id === 'sfx-pop') {
      const env = Math.exp(-t * 18)
      const freq = 350 + 900 * t
      data[i] = Math.sin(2 * Math.PI * freq * t) * env * 0.8
    } else if (id === 'sfx-glitch') {
      const step = Math.floor(t * 42)
      const freq = 180 + ((step * 317) % 1400)
      data[i] = (Math.sin(2 * Math.PI * freq * t) > 0 ? 0.5 : -0.5) * (1 - p)
    } else if (id === 'sfx-bell') {
      const env = Math.exp(-t * 5)
      data[i] = (Math.sin(2 * Math.PI * 880 * t) + 0.5 * Math.sin(2 * Math.PI * 1320 * t)) * 0.45 * env
    } else if (id === 'sfx-riser') {
      const freq = 110 + 1100 * p * p
      data[i] = (Math.sin(2 * Math.PI * freq * t) * 0.5 + (Math.random() * 2 - 1) * 0.2) * p
    } else if (id === 'sfx-shutter') {
      const click1 = t < 0.03 ? (Math.random() * 2 - 1) * Math.exp(-t * 90) : 0
      const click2 = t > 0.08 && t < 0.14 ? (Math.random() * 2 - 1) * Math.exp(-(t - 0.08) * 80) : 0
      data[i] = (click1 + click2) * 0.9
    } else if (id === 'sfx-lofi-beat') {
      const beat = t % 0.5
      const kick = Math.sin(2 * Math.PI * (110 * Math.exp(-beat * 16) + 45) * beat) * Math.exp(-beat * 10) * 0.55
      const chord = (Math.sin(2 * Math.PI * 261.6 * t) + Math.sin(2 * Math.PI * 329.6 * t) + Math.sin(2 * Math.PI * 392 * t)) * 0.12
      const crackle = (Math.random() * 2 - 1) * 0.03
      data[i] = kick + chord + crackle
    } else {
      const arp = [220, 277.18, 329.63, 440][Math.floor(t * 4) % 4]
      const pulse = Math.sin(2 * Math.PI * arp * t) * 0.35 + Math.sin(2 * Math.PI * 110 * t) * 0.3
      data[i] = pulse * (0.6 + 0.4 * Math.sin(2 * Math.PI * 2 * t))
    }
  }

  const waveform: number[] = []
  const buckets = 48
  const step = Math.max(1, Math.floor(len / buckets))
  for (let b = 0; b < buckets; b++) {
    let peak = 0
    for (let j = 0; j < step; j++) {
      const v = Math.abs(data[b * step + j] || 0)
      if (v > peak) peak = v
    }
    waveform.push(Math.max(0.08, Math.min(1, peak)))
  }

  const url = typeof btoa === 'function'
    ? encodeWavDataUrl(data, sr)
    : 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
  return { url, waveform, duration: dur }
}

export function generateSpeechCadenceWav(text: string): { url: string; waveform: number[]; duration: number } {
  const words = Math.max(1, text.trim().split(/\s+/).filter(Boolean).length)
  const dur = Math.max(0.9, Math.min(16, words * 0.36))
  const sr = 11025
  const len = Math.floor(sr * dur)
  const data = new Float32Array(len)
  const clean = text.trim() || 'CapCut'

  for (let i = 0; i < len; i++) {
    const t = i / sr
    const wordIdx = Math.floor(t / 0.36)
    const localT = (t % 0.36) / 0.36
    const code = clean.charCodeAt(wordIdx % clean.length) || 65
    const f0 = 150 + (code % 10) * 14
    const env = localT < 0.8 ? Math.sin(Math.PI * (localT / 0.8)) : 0
    data[i] = (Math.sin(2 * Math.PI * f0 * t) * 0.38 + Math.sin(2 * Math.PI * f0 * 2.1 * t) * 0.16) * env
  }

  const waveform: number[] = []
  const buckets = 48
  const step = Math.max(1, Math.floor(len / buckets))
  for (let b = 0; b < buckets; b++) {
    let peak = 0
    for (let j = 0; j < step; j++) {
      const v = Math.abs(data[b * step + j] || 0)
      if (v > peak) peak = v
    }
    waveform.push(Math.max(0.08, Math.min(1, peak)))
  }

  const url = typeof btoa === 'function'
    ? encodeWavDataUrl(data, sr)
    : 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
  return { url, waveform, duration: Number(dur.toFixed(2)) }
}

export type ProceduralVideoTheme = 'cyber-grid' | 'sunset-aurora' | 'green-screen' | 'countdown'

export function generateProceduralVideoImage(theme: ProceduralVideoTheme, width = 1280, height = 720): string {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    const bg = theme === 'green-screen' ? '#00ff00' : theme === 'sunset-aurora' ? '#ec4899' : '#1e1b4b'
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${bg}"/></svg>`
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
  }

  if (theme === 'green-screen') {
    ctx.fillStyle = '#00ff00'
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = '#111827'
    ctx.beginPath()
    ctx.arc(width / 2, height * 0.42, 120, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#f8fafc'
    ctx.beginPath()
    ctx.roundRect(width / 2 - 180, height * 0.62, 360, 95, 24)
    ctx.fill()
    ctx.fillStyle = '#0f172a'
    ctx.font = 'bold 42px Inter, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('CHROMA KEY', width / 2, height * 0.62 + 62)
  } else if (theme === 'cyber-grid') {
    const grad = ctx.createLinearGradient(0, 0, width, height)
    grad.addColorStop(0, '#090d1f')
    grad.addColorStop(0.5, '#1e1b4b')
    grad.addColorStop(1, '#3b0764')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)'
    ctx.lineWidth = 2
    for (let x = 0; x < width; x += 64) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke()
    }
    for (let y = 0; y < height; y += 64) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke()
    }
    ctx.fillStyle = '#22d3ee'
    ctx.font = '900 72px Inter, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('CYBER STUDIO 4K', width / 2, height / 2)
  } else if (theme === 'sunset-aurora') {
    const grad = ctx.createLinearGradient(0, 0, width, height)
    grad.addColorStop(0, '#f97316')
    grad.addColorStop(0.45, '#ec4899')
    grad.addColorStop(1, '#4f46e5')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = 'rgba(255,255,255,0.18)'
    ctx.beginPath()
    ctx.arc(width * 0.5, height * 0.45, 190, 0, Math.PI * 2)
    ctx.fill()
  } else {
    ctx.fillStyle = '#0f172a'
    ctx.fillRect(0, 0, width, height)
    ctx.strokeStyle = '#38bdf8'
    ctx.lineWidth = 8
    ctx.beginPath()
    ctx.arc(width / 2, height / 2, 160, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.font = '900 110px Inter, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('03', width / 2, height / 2)
  }
  return canvas.toDataURL('image/png')
}
