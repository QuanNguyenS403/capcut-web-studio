import React, { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Crown, Download, Film, Loader2, RefreshCw, X } from 'lucide-react'
import { filenameHeaders } from '../../engine/mediaFiles'
import { renderTimelineAudioWav } from '../../engine/audioEngine'
import { computeSourceTime, prewarmVisualProcessors, renderProjectFrame, type MediaElementCache } from '../../engine/compositor'
import { exportDimensions, prepareExportMedia } from '../../engine/exportMedia'
import { apiFetch, xhrPostBinary } from '../../engine/db'
import type { Project, UiPreferences } from '../../types/editor'

interface ExportModalProps {
  open: boolean
  project: Project
  uiPrefs?: UiPreferences
  duration: number
  mediaCache: MediaElementCache
  maxUploadMb?: number
  ffmpegAvailable: boolean
  onClose: () => void
}

async function seekVideoTo(video: HTMLVideoElement, targetTime: number): Promise<void> {
  const clamped = Math.max(0, Math.min(Number.isFinite(video.duration) && video.duration > 0 ? video.duration : targetTime, targetTime))
  if (Math.abs(video.currentTime - clamped) < 0.015 && video.readyState >= 2) return
  const isLocalBlob = video.src.startsWith('blob:')
  await new Promise<void>((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      video.removeEventListener('seeked', finish)
      resolve()
    }
    video.addEventListener('seeked', finish, { once: true })
    setTimeout(finish, isLocalBlob ? 80 : 140)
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
  uiPrefs,
  duration,
  mediaCache,
  ffmpegAvailable,
  maxUploadMb,
  onClose,
}) => {
  const isLegacy = uiPrefs?.uiMode === 'legacy'
  const [filename, setFilename] = useState(project.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'capcut_export')
  const [format, setFormat] = useState<'mp4' | 'webm' | 'mov' | 'gif' | 'mp3' | 'wav'>(() =>
    ffmpegAvailable ? 'mp4' : 'webm'
  )
  const [resolution, setResolution] = useState<'720p' | '1080p' | '2k' | '4k'>('1080p')
  const [fps, setFps] = useState<24 | 30 | 60>(() =>
    project.fps === 24 || project.fps === 60 ? project.fps : 30
  )
  const [quality, setQuality] = useState<'low' | 'recommended' | 'high' | 'lossless'>('high')
  const [exporting, setExporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stageLabel, setStageLabel] = useState('')
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null)
  const [downloadName, setDownloadName] = useState<string>('')
  const [exportNote, setExportNote] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [cancelled, setCancelled] = useState(false)

  const cancelRef = useRef(false)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (open) {
      setFilename(project.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'capcut_export')
      setFormat(ffmpegAvailable ? 'mp4' : 'webm')
      setDownloadUrl(null)
      setDownloadName('')
      setExportNote(null)
      setExportError(null)
      setCancelled(false)
      setProgress(0)
      cancelRef.current = false
    }
  }, [open, project.id, project.name, ffmpegAvailable])

  useEffect(() => () => {
    if (downloadUrl?.startsWith('blob:')) URL.revokeObjectURL(downloadUrl)
  }, [downloadUrl])

  if (!open) return null

  const targetDims = exportDimensions(project.width, project.height, resolution)
  const bps =
    quality === 'lossless' ? 18_000_000 : quality === 'high' ? 10_000_000 : quality === 'recommended' ? 6_500_000 : 3_500_000
  const audioOnly = format === 'mp3' || format === 'wav'
  const estMb = (audioOnly ? 44 + Math.ceil(duration * 44100) * 4 : duration * bps / 8) / (1024 * 1024)
  const limitBytes = maxUploadMb ? maxUploadMb * 1024 * 1024 : Infinity

  const handleCancelExport = () => {
    cancelRef.current = true
    abortRef.current?.abort()
  }

  const handleStartExport = async () => {
    if (duration <= 0) {
      setExportError(isLegacy ? 'Add at least one clip before exporting.' : 'Hãy thêm ít nhất một đoạn vào timeline trước khi xuất.')
      return
    }
    cancelRef.current = false
    abortRef.current = new AbortController()
    setCancelled(false)
    setExporting(true)
    setProgress(5)
    setStageLabel(isLegacy ? 'Mixing timeline audio...' : 'Đang trộn âm thanh...')
    setDownloadUrl(null)
    setExportNote(null)
    setExportError(null)

    let capture: MediaStream | undefined
    let recorder: MediaRecorder | undefined
    try {
      const { width, height } = targetDims
      // Lock project snapshot at start (Section 4.6)
      const snapshot = structuredClone(project)
      const exportProj: Project = { ...snapshot, width, height, fps }

      const { wavBlob, hasAudio } = format === 'gif'
        ? { wavBlob: null, hasAudio: false }
        : await renderTimelineAudioWav(exportProj, duration)
      if (cancelRef.current) throw new Error('CANCELLED')
      setProgress(12)

      if (audioOnly) {
        if (!wavBlob || !hasAudio) {
          setExportError(isLegacy ? 'No unmuted audio clips found.' : 'Không có đoạn âm thanh nào đang bật tiếng trên timeline.')
          setExporting(false)
          return
        }
        setProgress(60)
        if (wavBlob.size > limitBytes) {
          setDownloadUrl(URL.createObjectURL(wavBlob))
          setDownloadName(`${filename}.wav`)
          setExportNote(`Âm thanh vượt giới hạn ${maxUploadMb} MB của máy chủ. Bạn có thể tải bản WAV từ thiết bị.`)
          setProgress(100)
          return
        }
        let serverReason = ''
        try {
          const res = await apiFetch('/api/export/render', {
            method: 'POST',
            signal: abortRef.current.signal,
            headers: {
              ...filenameHeaders(filename),
              'X-Export-Format': format,
              'X-Input-Type': 'audio/wav',
              'X-Export-Quality': quality,
            },
            body: wavBlob,
          })
          if (res.ok) {
            const data = await res.json()
            setDownloadUrl(data.export.url)
            setDownloadName(`${filename}.${format}`)
            setExportNote(
              isLegacy
                ? `Audio saved on server · ${data.export.filename}`
                : `Đã lưu tại máy chủ · ${data.export.filename}`
            )
            setProgress(100)
            setExporting(false)
            return
          }
          const errJson = await res.json().catch(() => null)
          serverReason = errJson?.error ? ` (${errJson.error})` : ` (HTTP ${res.status})`
        } catch (err: any) {
          if (err?.name === 'AbortError' || cancelRef.current) throw new Error('CANCELLED')
        }
        if (wavBlob.size === 0) throw new Error('Tệp âm thanh xuất bị rỗng')
        setDownloadUrl(URL.createObjectURL(wavBlob))
        setDownloadName(`${filename}.wav`)
        setExportNote(isLegacy ? `Audio mixed locally as WAV${serverReason}` : `Đã xuất trực tiếp trên thiết bị (.wav)${serverReason}`)
        setProgress(100)
        setExporting(false)
        return
      }

      if (wavBlob && wavBlob.size > limitBytes) {
        throw new Error(`Âm thanh WAV vượt giới hạn ${maxUploadMb} MB. Hãy chia dự án thành các đoạn ngắn hơn.`)
      }
      setStageLabel(isLegacy ? 'Loading source media...' : 'Đang kiểm tra ảnh và video nguồn...')
      await prepareExportMedia(exportProj, mediaCache, abortRef.current.signal)

      setStageLabel(isLegacy ? 'Preparing stabilization & retouch...' : 'Đang chuẩn bị chống rung & làm đẹp...')
      await prewarmVisualProcessors(exportProj, mediaCache)
      if (cancelRef.current) throw new Error('CANCELLED')

      setStageLabel(isLegacy ? 'Rendering video frames...' : 'Đang dựng khung hình...')
      const off = document.createElement('canvas')
      off.width = width
      off.height = height
      const ctx = off.getContext('2d')
      if (!ctx) throw new Error('Không thể khởi tạo bộ vẽ xuất video')
      const stream = off.captureStream(fps)
      capture = stream

      const preferVp8 = format !== 'webm' && MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      const mime = preferVp8
        ? 'video/webm;codecs=vp8'
        : MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
          ? 'video/webm;codecs=vp9'
          : 'video/webm'
      recorder = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: bps,
      })

      const chunks: Blob[] = []
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data)
      }
      const doneBlobPromise = new Promise<Blob>((resolve) => {
        recorder!.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }))
      })

      mediaCache.videos.forEach((v) => {
        if (!v.paused) v.pause()
      })

      recorder.start(200)
      const totalFrames = Math.max(1, Math.round(duration * fps))
      const stepMs = 1000 / fps
      const startWall = performance.now()

      for (let f = 0; f < totalFrames; f++) {
        if (cancelRef.current) {
          try { recorder.stop() } catch {}
          await doneBlobPromise
          throw new Error('CANCELLED')
        }
        const t = Math.min(duration, f / fps)
        const seekTasks: Promise<void>[] = []
        for (const tr of exportProj.tracks) {
          if (tr.hidden || tr.type === 'audio') continue
          for (const clip of tr.clips) {
            if (clip.kind === 'video' && clip.src && t >= clip.start && t < clip.start + clip.duration) {
              const v = mediaCache.videos.get(clip.src)
              if (v) seekTasks.push(seekVideoTo(v, computeSourceTime(clip, t - clip.start)))
            }
          }
        }
        if (seekTasks.length > 0) await Promise.all(seekTasks)

        renderProjectFrame(ctx, exportProj, t, mediaCache, null, undefined, { isExport: true })
        setProgress(Math.min(85, 12 + Math.round((f / totalFrames) * 73)))

        const targetWall = startWall + (f + 1) * stepMs
        const waitMs = Math.max(4, Math.min(stepMs, targetWall - performance.now()))
        await new Promise((r) => setTimeout(r, waitMs))
      }

      recorder.stop()
      const rawBlob = await doneBlobPromise
      if (cancelRef.current) throw new Error('CANCELLED')
      if (!rawBlob || rawBlob.size === 0) {
        throw new Error('Tệp video xuất ra không có dữ liệu (0 byte)')
      }
      if (rawBlob.size > limitBytes) {
        if (hasAudio) throw new Error(`Video vượt giới hạn ${maxUploadMb} MB. Hãy giảm chất lượng hoặc chia nhỏ dự án để giữ cả âm thanh.`)
        setDownloadUrl(URL.createObjectURL(rawBlob))
        setDownloadName(`${filename}.webm`)
        setExportNote(`Video vượt giới hạn ${maxUploadMb} MB của máy chủ. Bạn có thể tải bản WebM từ thiết bị.`)
        setProgress(100)
        return
      }
      // Upload the temporary soundtrack only after successful capture, so a
      // cancelled recording never leaves WAV data waiting on the server.
      let audioFileHeader = ''
      if (wavBlob && hasAudio) {
        setStageLabel(isLegacy ? 'Uploading audio track...' : 'Đang tải âm thanh lên máy chủ...')
        try {
          const audioRes = await apiFetch('/api/export/upload-audio', {
            method: 'POST',
            signal: abortRef.current.signal,
            body: wavBlob,
          })
          if (audioRes.ok) {
            const audioJson = await audioRes.json()
            audioFileHeader = audioJson.audioFile || ''
          }
        } catch (err: any) {
          if (err?.name === 'AbortError' || cancelRef.current) throw new Error('CANCELLED')
        }
        if (!audioFileHeader) throw new Error('Không tải được âm thanh lên máy chủ. Hãy kiểm tra kết nối và thử xuất lại.')
      }

      setProgress(86)

      let serverReason = ''
      try {
        const headers: Record<string, string> = {
          ...filenameHeaders(filename),
          'X-Export-Format': format,
          'X-Export-Fps': String(fps),
          'X-Export-Width': String(width),
          'X-Export-Height': String(height),
          'X-Export-Quality': quality,
          'X-Input-Type': 'video/webm',
        }
        if (audioFileHeader) headers['X-Audio-File'] = audioFileHeader

        setStageLabel(isLegacy ? 'Uploading render payload...' : 'Đang tải video lên máy chủ (0%)...')
        const res = await xhrPostBinary(
          '/api/export/render',
          rawBlob,
          headers,
          (loaded, total) => {
            const pct = Math.round((loaded / Math.max(1, total)) * 100)
            setProgress(86 + Math.round(pct * 0.1))
            if (pct >= 100) {
              setStageLabel(isLegacy ? 'Transcoding with FFmpeg...' : 'Đang xử lý FFmpeg trên máy chủ...')
            } else {
              setStageLabel(isLegacy ? `Uploading (${pct}%)...` : `Đang tải video lên máy chủ (${pct}%)...`)
            }
          },
          240_000,
          abortRef.current.signal
        )
        if (res.ok) {
          const data = (await res.json()) as { export: { url: string; filename?: string; size: number } }
          setDownloadUrl(data.export.url)
          setDownloadName(`${filename}.${format}`)
          setExportNote(
            isLegacy
              ? `Saved on server · ${data.export.filename}`
              : `Đã xuất và lưu tại máy chủ · ${data.export.filename} (${(data.export.size / (1024 * 1024)).toFixed(2)} MB)`
          )
          setProgress(100)
          setExporting(false)
          return
        }
        const errJson = (await res.json().catch(() => null)) as { error?: string } | null
        serverReason = errJson?.error ? ` (${errJson.error})` : ` (HTTP ${res.status})`
      } catch (err: any) {
        if (err?.name === 'AbortError' || cancelRef.current) throw new Error('CANCELLED')
      }

      if (audioFileHeader) {
        throw new Error(`Không thể ghép âm thanh với video${serverReason}. Hãy thử xuất lại để giữ âm thanh.`)
      }
      const url = URL.createObjectURL(rawBlob)
      setDownloadUrl(url)
      setDownloadName(`${filename}.webm`)
      setExportNote(
        isLegacy
          ? `Rendered locally in browser as WebM${serverReason}`
          : `Đã xuất trực tiếp trên thiết bị (.webm · ${(rawBlob.size / (1024 * 1024)).toFixed(2)} MB)${serverReason}`
      )
      setProgress(100)
    } catch (err) {
      if (err instanceof Error && err.message === 'CANCELLED') {
        setCancelled(true)
        setProgress(0)
      } else {
        setExportError(err instanceof Error ? err.message : 'Xuất video thất bại')
      }
    } finally {
      abortRef.current?.abort()
      if (recorder?.state === 'recording') recorder.stop()
      capture?.getTracks().forEach(track => track.stop())
      setExporting(false)
      abortRef.current = null
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isLegacy ? 'Export Video Studio' : 'Xuất video'}
        style={
          isLegacy
            ? undefined
            : {
                backgroundColor: 'var(--cc-surface-elevated)',
                borderColor: 'var(--cc-border)',
                color: 'var(--cc-text-primary)',
              }
        }
        className={`w-full max-w-lg max-h-[90dvh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${
          isLegacy ? 'bg-[#18181c] border-white/15 text-white' : ''
        }`}
      >
        <div
          className="px-4 sm:px-5 py-3.5 border-b flex items-center justify-between gap-2 shrink-0"
          style={isLegacy ? { borderColor: 'rgba(255,255,255,0.08)' } : { borderColor: 'var(--cc-border)' }}
        >
          <div className="flex items-center flex-wrap gap-2 min-w-0">
            <Film className="w-4 h-4 text-[#00C4CC] shrink-0" />
            <h2 className="text-sm font-bold">{isLegacy ? 'Export Video Studio' : 'Xuất video'}</h2>
            {isLegacy && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#00C4CC]/20 text-[#00E5FF] font-semibold flex items-center gap-1">
                <Crown className="w-2.5 h-2.5" /> 4K UNLOCKED
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isLegacy ? 'Close Export Modal' : 'Đóng hộp thoại xuất'}
            className="cursor-pointer p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 opacity-70 hover:opacity-100 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          {!isLegacy && !ffmpegAvailable && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <span>Máy chủ FFmpeg đang ngoại tuyến: trình duyệt chỉ xuất trực tiếp định dạng WebM hoặc WAV.</span>
            </div>
          )}

          <div className="space-y-1">
            <label className="font-semibold">{isLegacy ? 'File Name' : 'Tên tệp'}</label>
            <input
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              disabled={exporting}
              style={isLegacy ? undefined : { backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
              className={`w-full px-3 py-2 rounded-lg border outline-none focus:border-[#00C4CC] ${isLegacy ? 'bg-zinc-950 text-white border-white/10' : ''}`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold">{isLegacy ? 'Format' : 'Định dạng'}</label>
              <select
                value={format}
                disabled={exporting}
                onChange={(e) => setFormat(e.target.value as typeof format)}
                style={isLegacy ? undefined : { backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                className={`w-full px-3 py-2 rounded-lg border ${isLegacy ? 'bg-zinc-950 text-white border-white/10' : ''}`}
              >
                {ffmpegAvailable && <option value="mp4">MP4 (H.264 + AAC)</option>}
                {ffmpegAvailable && <option value="mov">MOV (QuickTime)</option>}
                <option value="webm">WebM (VP9 + Opus)</option>
                {ffmpegAvailable && <option value="gif">Ảnh động GIF</option>}
                {ffmpegAvailable && <option value="mp3">Chỉ âm thanh (MP3)</option>}
                <option value="wav">Chỉ âm thanh (WAV)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-semibold">
                {isLegacy ? `Resolution (${targetDims.width}×${targetDims.height})` : `Độ phân giải (${targetDims.width}×${targetDims.height})`}
              </label>
              <select
                value={resolution}
                disabled={exporting}
                onChange={(e) => setResolution(e.target.value as typeof resolution)}
                style={isLegacy ? undefined : { backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                className={`w-full px-3 py-2 rounded-lg border ${isLegacy ? 'bg-zinc-950 text-white border-white/10' : ''}`}
              >
                <option value="720p">720p HD</option>
                <option value="1080p">1080p Full HD</option>
                <option value="2k">1440p 2K</option>
                <option value="4k">{isLegacy ? '2160p 4K Ultra HD' : '2160p 4K'}</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-semibold">{isLegacy ? 'Frame Rate' : 'Tốc độ khung hình'}</label>
              <select
                value={fps}
                disabled={exporting}
                onChange={(e) => setFps(Number(e.target.value) as 24 | 30 | 60)}
                style={isLegacy ? undefined : { backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                className={`w-full px-3 py-2 rounded-lg border ${isLegacy ? 'bg-zinc-950 text-white border-white/10' : ''}`}
              >
                <option value={24}>24 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-semibold">{isLegacy ? 'Quality / Bitrate' : 'Chất lượng'}</label>
              <select
                value={quality}
                disabled={exporting}
                onChange={(e) => setQuality(e.target.value as typeof quality)}
                style={isLegacy ? undefined : { backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                className={`w-full px-3 py-2 rounded-lg border ${isLegacy ? 'bg-zinc-950 text-white border-white/10' : ''}`}
              >
                <option value="low">{isLegacy ? 'Compact (Fast)' : 'Thấp (Nhanh)'}</option>
                <option value="recommended">{isLegacy ? 'Recommended' : 'Đề xuất'}</option>
                <option value="high">{isLegacy ? 'High Bitrate' : 'Cao'}</option>
                <option value="lossless">{isLegacy ? 'Master Lossless' : 'Tối đa'}</option>
              </select>
            </div>
          </div>

          {!isLegacy && (
            <div className="p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
              <span>{ffmpegAvailable ? 'Máy chủ và thiết bị' : 'Thiết bị (trình duyệt)'}</span>
              <span className="font-mono">Dữ liệu gửi dự kiến ~{estMb.toFixed(1)} MB · {duration.toFixed(1)}s</span>
              {maxUploadMb && estMb > maxUploadMb && (
                <p role="status" className="w-full text-amber-600 dark:text-amber-400">
                  Có thể vượt giới hạn {maxUploadMb} MB mỗi tệp. {audioOnly ? 'Hãy chia nhỏ dự án.' : 'Hãy giảm chất lượng hoặc chia nhỏ dự án.'}
                </p>
              )}
            </div>
          )}

          {exporting && (
            <div className="space-y-1.5 pt-1">
              <div className="flex justify-between text-[#00A8B0] font-semibold">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> {stageLabel || (isLegacy ? 'Rendering & Encoding locally...' : 'Đang kết xuất...')}
                </span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: isLegacy ? '#18181b' : 'var(--cc-surface-muted)' }}>
                <div className="h-full bg-[#00C4CC] transition-all" style={{ width: `${progress}%` }} />
              </div>
            </div>
          )}

          {cancelled && !exporting && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-300 flex items-center justify-between">
              <span>Đã hủy quá trình xuất.</span>
              <button type="button" onClick={handleStartExport} className="cursor-pointer font-semibold flex items-center gap-1 hover:underline">
                <RefreshCw className="w-3 h-3" /> Thử lại
              </button>
            </div>
          )}

          {exportError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-300 flex items-center justify-between gap-2">
              <span>{exportError}</span>
              <button type="button" onClick={handleStartExport} className="cursor-pointer font-semibold shrink-0 hover:underline">
                Thử lại
              </button>
            </div>
          )}

          {downloadUrl && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-300 font-semibold">
                <CheckCircle2 className="w-4 h-4" /> {isLegacy ? 'Export Complete!' : 'Xuất thành công!'}
              </div>
              {exportNote && <div className="text-[11px] opacity-85">{exportNote}</div>}
              <a
                href={downloadUrl}
                download={downloadName || `${filename}.${ffmpegAvailable ? format : format === 'wav' ? 'wav' : 'webm'}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 text-white font-semibold hover:bg-emerald-600"
              >
                <Download className="w-3.5 h-3.5" /> {isLegacy ? 'Download Rendered File' : 'Tải tệp xuống'}
              </a>
            </div>
          )}
        </div>

        <div
          className="px-4 sm:px-5 py-3.5 border-t flex items-center justify-end gap-2 shrink-0"
          style={isLegacy ? { borderColor: 'rgba(255,255,255,0.08)', backgroundColor: '#111113' } : { borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}
        >
          {exporting ? (
            <button
              type="button"
              onClick={handleCancelExport}
              className="cursor-pointer px-4 py-2 rounded-lg text-xs font-semibold bg-rose-500 text-white hover:bg-rose-600"
            >
              {isLegacy ? 'Cancel' : 'Hủy xuất'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer px-3.5 py-2 rounded-lg text-xs hover:bg-black/5 dark:hover:bg-white/10"
            >
              {isLegacy ? 'Close' : 'Đóng'}
            </button>
          )}
          <button
            type="button"
            onClick={handleStartExport}
            disabled={exporting}
            style={
              isLegacy
                ? undefined
                : { backgroundColor: 'var(--cc-export-bg)', color: 'var(--cc-export-fg)' }
            }
            className={`cursor-pointer disabled:opacity-50 px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${
              isLegacy ? 'text-[#111113] bg-gradient-to-r from-[#00C4CC] to-[#00E5FF]' : ''
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            {isLegacy ? (exporting ? 'Exporting...' : 'Start Local Export') : exporting ? 'Đang xuất...' : 'Xuất tệp'}
          </button>
        </div>
      </div>
    </div>
  )
}
