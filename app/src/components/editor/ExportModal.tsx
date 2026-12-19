import React, { useEffect, useState } from 'react'
import { CheckCircle2, Crown, Download, Film, Loader2, X } from 'lucide-react'
import { renderTimelineAudioWav } from '../../engine/audioEngine'
import { computeSourceTime, renderProjectFrame, type MediaElementCache } from '../../engine/compositor'
import { apiFetch } from '../../engine/db'
import type { Project } from '../../types/editor'

interface ExportModalProps {
  open: boolean
  project: Project
  duration: number
  mediaCache: MediaElementCache
  ffmpegAvailable: boolean
  onClose: () => void
}

async function seekVideoTo(video: HTMLVideoElement, targetTime: number): Promise<void> {
  const clamped = Math.max(0, Math.min(Number.isFinite(video.duration) && video.duration > 0 ? video.duration : targetTime, targetTime))
  if (Math.abs(video.currentTime - clamped) < 0.015 && video.readyState >= 2) return
  await new Promise<void>((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      video.removeEventListener('seeked', finish)
      resolve()
    }
    video.addEventListener('seeked', finish, { once: true })
    setTimeout(finish, 140)
    try {
      video.currentTime = clamped
    } catch {
      finish()
    }
  })
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  project,
  duration,
  mediaCache,
  ffmpegAvailable,
  onClose,
}) => {
  const [filename, setFilename] = useState(project.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'capcut_export')
  const [format, setFormat] = useState<'mp4' | 'webm' | 'mov' | 'gif' | 'mp3' | 'wav'>('mp4')
  const [resolution, setResolution] = useState<'720p' | '1080p' | '2k' | '4k'>('1080p')
  const [fps, setFps] = useState<24 | 30 | 60>(30)
  const [quality, setQuality] = useState<'low' | 'recommended' | 'high' | 'lossless'>('high')
  const [exporting, setExporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null)
  const [downloadName, setDownloadName] = useState<string>('')
  const [exportNote, setExportNote] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setFilename(project.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'capcut_export')
      setDownloadUrl(null)
      setDownloadName('')
      setExportNote(null)
      setExportError(null)
      setProgress(0)
    }
  }, [open, project.id, project.name])

  if (!open) return null

  const getTargetDimensions = () => {
    const shortEdge = resolution === '720p' ? 720 : resolution === '1080p' ? 1080 : resolution === '2k' ? 1440 : 2160
    const ratio = project.width / Math.max(1, project.height)
    let w: number
    let h: number
    if (project.width >= project.height) {
      h = shortEdge
      w = Math.round(h * ratio)
    } else {
      w = shortEdge
      h = Math.round(w / ratio)
    }
    return {
      width: w % 2 === 0 ? w : w + 1,
      height: h % 2 === 0 ? h : h + 1,
    }
  }

  const targetDims = getTargetDimensions()

  const handleStartExport = async () => {
    setExporting(true)
    setProgress(5)
    setDownloadUrl(null)
    setExportNote(null)
    setExportError(null)

    try {
      const { width, height } = targetDims
      const exportProj: Project = { ...project, width, height, fps }

      // 1. Offline multi-track audio mix (WebAudio OfflineAudioContext -> 44.1kHz stereo WAV)
      const { wavBlob, hasAudio } = await renderTimelineAudioWav(exportProj, duration)
      setProgress(12)

      // Fast-path: Audio-only export (MP3 / WAV)
      if (format === 'mp3' || format === 'wav') {
        if (!wavBlob || !hasAudio) {
          setExportError('No unmuted audio clips or video soundtracks found on the timeline.')
          setExporting(false)
          return
        }
        setProgress(60)
        let serverReason = ''
        try {
          const res = await apiFetch('/api/export/render', {
            method: 'POST',
            headers: {
              'X-Filename': filename,
              'X-Export-Format': format,
              'X-Input-Type': 'audio/wav',
              'X-Export-Quality': quality,
            },
            body: wavBlob,
          })
          if (res.ok) {
            const data = await res.json()
            setDownloadUrl(data.export.url)
            setDownloadName(data.export.filename || `${filename}.${format}`)
            setExportNote(`Audio mixed & saved inside D:\\Capcut\\data\\exports\\${data.export.filename}`)
            setProgress(100)
            setExporting(false)
            return
          }
          const errJson = await res.json().catch(() => null)
          serverReason = errJson?.error ? ` (${errJson.error})` : ` (HTTP ${res.status})`
        } catch {
          // Offline browser fallback
        }
        setDownloadUrl(URL.createObjectURL(wavBlob))
        setDownloadName(`${filename}.wav`)
        setExportNote(`Audio mixed locally in browser as WAV${serverReason}`)
        setProgress(100)
        setExporting(false)
        return
      }

      // 2. Upload mixed audio track to sandbox server for FFmpeg muxing
      let audioFileHeader = ''
      if (wavBlob && hasAudio) {
        try {
          const audioRes = await apiFetch('/api/export/upload-audio', {
            method: 'POST',
            body: wavBlob,
          })
          if (audioRes.ok) {
            const audioJson = await audioRes.json()
            audioFileHeader = audioJson.audioFile || ''
          }
        } catch {
          // ignore if running without Node server
        }
      }

      // 3. Render video frames to offscreen canvas & record stream
      const off = document.createElement('canvas')
      off.width = width
      off.height = height
      const ctx = off.getContext('2d')!
      const stream = off.captureStream(fps)

      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm'
      const recorder = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: quality === 'lossless' ? 18_000_000 : quality === 'high' ? 10_000_000 : 5_000_000,
      })

      const chunks: Blob[] = []
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data)
      }
      const doneBlobPromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }))
      })

      // Pause live video elements before deterministic frame stepping
      mediaCache.videos.forEach((v) => {
        if (!v.paused) v.pause()
      })

      recorder.start(200)
      const totalFrames = Math.max(1, Math.round(duration * fps))
      const stepMs = 1000 / fps
      const startWall = performance.now()

      for (let f = 0; f <= totalFrames; f++) {
        const t = Math.min(duration, f / fps)
        // Seek any active video clips to exact source timestamp before drawing
        for (const tr of exportProj.tracks) {
          if (tr.hidden || tr.type === 'audio') continue
          for (const clip of tr.clips) {
            if (clip.kind === 'video' && clip.src && t >= clip.start && t <= clip.start + clip.duration) {
              const v = mediaCache.videos.get(clip.src)
              if (v) {
                await seekVideoTo(v, computeSourceTime(clip, t - clip.start))
              }
            }
          }
        }

        renderProjectFrame(ctx, exportProj, t, mediaCache, null)
        setProgress(Math.min(86, 12 + Math.round((f / totalFrames) * 74)))

        const targetWall = startWall + (f + 1) * stepMs
        const waitMs = Math.max(4, Math.min(35, targetWall - performance.now()))
        await new Promise((r) => setTimeout(r, waitMs))
      }

      recorder.stop()
      const rawBlob = await doneBlobPromise
      setProgress(90)

      let serverReason = ''
      try {
        const headers: Record<string, string> = {
          'X-Filename': filename,
          'X-Export-Format': format,
          'X-Export-Fps': String(fps),
          'X-Export-Width': String(width),
          'X-Export-Height': String(height),
          'X-Export-Quality': quality,
          'X-Input-Type': 'video/webm',
        }
        if (audioFileHeader) headers['X-Audio-File'] = audioFileHeader

        const res = await apiFetch('/api/export/render', {
          method: 'POST',
          headers,
          body: rawBlob,
        })
        if (res.ok) {
          const data = await res.json()
          setDownloadUrl(data.export.url)
          setDownloadName(data.export.filename || `${filename}.${format}`)
          setExportNote(
            `Saved locally inside D:\\Capcut\\data\\exports\\${data.export.filename}${hasAudio ? ' (with mixed audio)' : ''}`
          )
          setProgress(100)
          setExporting(false)
          return
        }
        const errJson = await res.json().catch(() => null)
        serverReason = errJson?.error ? ` (${errJson.error})` : ` (HTTP ${res.status})`
      } catch {
        // Fallback to direct client-side download
      }

      const url = URL.createObjectURL(rawBlob)
      setDownloadUrl(url)
      setDownloadName(`${filename}.webm`)
      setExportNote(`Rendered locally in browser as WebM${serverReason}`)
      setProgress(100)
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export Video Studio"
        className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-2xl bg-[#18181c] border border-white/15 shadow-2xl overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center flex-wrap gap-2 min-w-0">
            <Film className="w-4 h-4 text-[#00E5FF] shrink-0" />
            <h2 className="text-sm font-bold text-white">Export Video Studio</h2>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#00C4CC]/20 text-[#00E5FF] font-semibold flex items-center gap-1 whitespace-nowrap">
              <Crown className="w-2.5 h-2.5" /> 4K UNLOCKED · NO WATERMARK
            </span>
          </div>
          <button onClick={onClose} aria-label="Close Export Modal" className="cursor-pointer p-1 rounded hover:bg-white/10 text-zinc-400 shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          <div className="space-y-1">
            <label className="text-zinc-300 font-medium">File Name</label>
            <input
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              className="w-full bg-zinc-950 text-white px-3 py-2 rounded-lg border border-white/10 focus:border-cyan-500 outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-zinc-300 font-medium">Format</label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as typeof format)}
                className="w-full bg-zinc-950 text-white px-3 py-2 rounded-lg border border-white/10"
              >
                <option value="mp4">MP4 (H.264 + AAC){ffmpegAvailable ? ' · FFmpeg 9.1' : ''}</option>
                <option value="mov">MOV (QuickTime)</option>
                <option value="webm">WebM (VP9 + Opus)</option>
                <option value="gif">Animated GIF</option>
                <option value="mp3">Audio Only (MP3)</option>
                <option value="wav">Audio Only (WAV)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-zinc-300 font-medium">
                Resolution ({targetDims.width}×{targetDims.height})
              </label>
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value as typeof resolution)}
                className="w-full bg-zinc-950 text-white px-3 py-2 rounded-lg border border-white/10"
              >
                <option value="720p">720p HD</option>
                <option value="1080p">1080p Full HD</option>
                <option value="2k">1440p 2K QHD</option>
                <option value="4k">2160p 4K Ultra HD</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-zinc-300 font-medium">Frame Rate</label>
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value) as 24 | 30 | 60)}
                className="w-full bg-zinc-950 text-white px-3 py-2 rounded-lg border border-white/10"
              >
                <option value={24}>24 fps (Cinema)</option>
                <option value={30}>30 fps (Standard)</option>
                <option value={60}>60 fps (Ultra Smooth)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-zinc-300 font-medium">Quality / Bitrate</label>
              <select
                value={quality}
                onChange={(e) => setQuality(e.target.value as typeof quality)}
                className="w-full bg-zinc-950 text-white px-3 py-2 rounded-lg border border-white/10"
              >
                <option value="low">Compact (Fast)</option>
                <option value="recommended">Recommended</option>
                <option value="high">High Bitrate</option>
                <option value="lossless">Master Lossless</option>
              </select>
            </div>
          </div>

          {exporting && (
            <div className="space-y-1.5 pt-1">
              <div className="flex justify-between text-cyan-300 font-medium">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Rendering & Encoding locally...
                </span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 bg-zinc-900 rounded-full overflow-hidden">
                <div className="h-full bg-gradient-to-r from-cyan-400 to-teal-300 transition-all" style={{ width: `${progress}%` }} />
              </div>
            </div>
          )}

          {exportError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300">
              {exportError}
            </div>
          )}

          {downloadUrl && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
              <div className="flex items-center gap-2 text-emerald-300 font-semibold">
                <CheckCircle2 className="w-4 h-4" /> Export Complete!
              </div>
              {exportNote && <div className="text-[11px] text-zinc-300">{exportNote}</div>}
              <a
                href={downloadUrl}
                download={downloadName || `${filename}.${ffmpegAvailable ? format : format === 'wav' ? 'wav' : 'webm'}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-400 text-slate-950 font-semibold hover:bg-emerald-300"
              >
                <Download className="w-3.5 h-3.5" /> Download Rendered File
              </a>
            </div>
          )}
        </div>

        <div className="px-4 sm:px-5 py-3.5 border-t border-white/[0.08] bg-[#111113] flex items-center justify-end gap-2 shrink-0">
          <button
            onClick={onClose}
            className="cursor-pointer px-3.5 py-2 rounded-lg text-xs text-zinc-300 hover:bg-white/10"
          >
            Close
          </button>
          <button
            onClick={handleStartExport}
            disabled={exporting}
            className="cursor-pointer disabled:opacity-50 px-4 py-2 rounded-lg text-xs font-bold text-[#111113] bg-gradient-to-r from-[#00C4CC] to-[#00E5FF] hover:brightness-110 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Exporting...' : 'Start Local Export'}
          </button>
        </div>
      </div>
    </div>
  )
}
