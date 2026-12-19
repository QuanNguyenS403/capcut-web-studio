import React, { useEffect, useRef, useState } from 'react'
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Maximize2,
  Pause,
  Play,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { getEffectiveAudioRate } from '../../engine/audioEngine'
import {
  computeClipFrameGeometry,
  computeSourceTime,
  evaluateKeyframeProperty,
  hitTestCanvasClip,
  hitTestTransformHandle,
  renderProjectFrame,
  type MediaElementCache,
  type TransformHandleId,
} from '../../engine/compositor'
import { ASPECT_RATIOS, type AspectRatio, type Clip, type Project } from '../../types/editor'

interface PreviewCanvasProps {
  project: Project
  currentTime: number
  duration: number
  isPlaying: boolean
  muted: boolean
  showSafeZones: boolean
  selectedClip: Clip | null
  mediaCache: MediaElementCache
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  onTogglePlay: () => void
  onSeek: (time: number) => void
  onToggleMute: () => void
  onToggleSafeZones: () => void
  onAspectRatioChange: (ratio: AspectRatio) => void
  onCaptureCover: (dataUrl: string) => void
  onBeginUndoStep: () => void
  onUpdateClip: (clipId: string, patch: Partial<Clip>) => void
  onSelectClip: (clipId: string | null) => void
}

export function formatTimecode(sec: number, fps = 30): string {
  const safe = Math.max(0, sec)
  const hrs = Math.floor(safe / 3600)
  const mins = Math.floor((safe % 3600) / 60)
  const secs = Math.floor(safe % 60)
  const frames = Math.floor((safe % 1) * fps)
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`
}

export const PreviewCanvas: React.FC<PreviewCanvasProps> = ({
  project,
  currentTime,
  duration,
  isPlaying,
  muted,
  showSafeZones,
  selectedClip,
  mediaCache,
  canvasRef,
  onTogglePlay,
  onSeek,
  onToggleMute,
  onToggleSafeZones,
  onAspectRatioChange,
  onCaptureCover,
  onBeginUndoStep,
  onUpdateClip,
  onSelectClip,
}) => {
  const [zoom, setZoom] = useState<'fit' | '50%' | '100%' | '150%'>('fit')
  const [snapGuides, setSnapGuides] = useState<{ xCenter?: boolean; yCenter?: boolean }>({})
  const dragRef = useRef<{
    mode: 'move' | TransformHandleId
    clipId: string
    startX: number
    startY: number
    origX: number
    origY: number
    origScale: number
    origRotation: number
    centerX: number
    centerY: number
    startDist: number
    recordedUndo?: boolean
  } | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const latestRef = useRef({ project, currentTime, selectedClipId: selectedClip?.id, snapGuides })
  latestRef.current = { project, currentTime, selectedClipId: selectedClip?.id, snapGuides }

  const redrawNow = () => {
    const c = canvasRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    const cur = latestRef.current
    renderProjectFrame(ctx, cur.project, cur.currentTime, mediaCache, cur.selectedClipId, cur.snapGuides)
  }

  // Ensure media elements exist in cache for all clips
  useEffect(() => {
    for (const tr of project.tracks) {
      for (const clip of tr.clips) {
        if (!clip.src) continue
        if (clip.kind === 'video' && !mediaCache.videos.has(clip.src)) {
          const v = document.createElement('video')
          v.src = clip.src
          v.crossOrigin = 'anonymous'
          v.preload = 'auto'
          v.playsInline = true
          v.addEventListener('loadeddata', redrawNow)
          v.addEventListener('seeked', redrawNow)
          v.addEventListener('canplay', redrawNow)
          mediaCache.videos.set(clip.src, v)
        } else if ((clip.kind === 'image' || clip.kind === 'sticker') && !mediaCache.images.has(clip.src)) {
          const img = new Image()
          img.crossOrigin = 'anonymous'
          img.src = clip.src
          img.onload = redrawNow
          mediaCache.images.set(clip.src, img)
        } else if (clip.kind === 'audio' && !mediaCache.audios.has(clip.src)) {
          const a = document.createElement('audio')
          a.src = clip.src
          a.preload = 'auto'
          mediaCache.audios.set(clip.src, a)
        }
      }
    }
  }, [project.tracks, mediaCache])

  // Sync media elements & draw current frame
  useEffect(() => {
    for (const tr of project.tracks) {
      for (const clip of tr.clips) {
        if (!clip.src) continue
        const active = !tr.hidden && currentTime >= clip.start && currentTime <= clip.start + clip.duration
        const localTime = Math.max(0, currentTime - clip.start)
        const targetSrcTime = computeSourceTime(clip, localTime)

        if (clip.kind === 'video') {
          const v = mediaCache.videos.get(clip.src)
          if (v) {
            const effVol = evaluateKeyframeProperty(clip.keyframes, 'volume', localTime, clip.volume)
            v.muted = muted || tr.muted || clip.muted
            v.volume = Math.max(0, Math.min(1, effVol / 100))
            v.playbackRate = getEffectiveAudioRate(clip)
            if (active) {
              if (Math.abs(v.currentTime - targetSrcTime) > (isPlaying ? 0.25 : 0.04)) {
                try { v.currentTime = targetSrcTime } catch {}
              }
              if (isPlaying && v.paused) v.play()?.catch?.(() => {})
              if (!isPlaying && !v.paused) v.pause()
            } else if (!v.paused) {
              v.pause()
            }
          }
        } else if (clip.kind === 'audio') {
          const a = mediaCache.audios.get(clip.src)
          if (a) {
            const activeAudio = !tr.muted && !clip.muted && currentTime >= clip.start && currentTime <= clip.start + clip.duration
            let fadeMul = 1
            if (clip.fadeIn > 0 && localTime < clip.fadeIn) fadeMul *= localTime / clip.fadeIn
            const rem = clip.duration - localTime
            if (clip.fadeOut > 0 && rem < clip.fadeOut) fadeMul *= Math.max(0, rem / clip.fadeOut)
            const effVol = evaluateKeyframeProperty(clip.keyframes, 'volume', localTime, clip.volume)
            a.muted = muted || tr.muted || clip.muted
            a.volume = Math.max(0, Math.min(1, (effVol / 100) * fadeMul))
            a.playbackRate = getEffectiveAudioRate(clip)
            if (activeAudio && isPlaying) {
              if (Math.abs(a.currentTime - targetSrcTime) > 0.25) {
                try { a.currentTime = targetSrcTime } catch {}
              }
              if (a.paused) a.play()?.catch?.(() => {})
            } else if (!a.paused) {
              a.pause()
            }
          }
        }
      }
    }

    const canvas = canvasRef.current
    if (canvas) {
      const ctx = canvas.getContext('2d')
      if (ctx) renderProjectFrame(ctx, project, currentTime, mediaCache, selectedClip?.id, snapGuides)
    }
  }, [project, currentTime, isPlaying, muted, selectedClip?.id, snapGuides, mediaCache, canvasRef])

  const toProjectCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current
    if (!canvas) return { px: 0, py: 0, rect: new DOMRect() }
    const rect = canvas.getBoundingClientRect()
    const px = ((clientX - rect.left) / Math.max(1, rect.width)) * project.width
    const py = ((clientY - rect.top) / Math.max(1, rect.height)) * project.height
    return { px, py, rect }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const { px, py } = toProjectCoords(e.clientX, e.clientY)
    const ctx = canvas.getContext('2d')

    // 1. Check transform handles on currently selected clip first
    if (selectedClip) {
      const handle = hitTestTransformHandle(ctx, selectedClip, project, currentTime, mediaCache, px, py)
      if (handle) {
        const geom = computeClipFrameGeometry(ctx, selectedClip, project, currentTime, mediaCache)
        dragRef.current = {
          mode: handle,
          clipId: selectedClip.id,
          startX: e.clientX,
          startY: e.clientY,
          origX: selectedClip.x,
          origY: selectedClip.y,
          origScale: selectedClip.scale,
          origRotation: selectedClip.rotation,
          centerX: geom.cx,
          centerY: geom.cy,
          startDist: Math.max(12, Math.hypot(px - geom.cx, py - geom.cy)),
        }
        e.currentTarget.setPointerCapture(e.pointerId)
        return
      }
    }

    // 2. Otherwise hit-test visual clips
    const hit = hitTestCanvasClip(ctx, project, currentTime, mediaCache, px, py)
    if (!hit) {
      if (selectedClip) onSelectClip(null)
      return
    }
    if (hit.id !== selectedClip?.id) {
      onSelectClip(hit.id)
    }
    const geom = computeClipFrameGeometry(ctx, hit, project, currentTime, mediaCache)
    dragRef.current = {
      mode: 'move',
      clipId: hit.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: hit.x,
      origY: hit.y,
      origScale: hit.scale,
      origRotation: hit.rotation,
      centerX: geom.cx,
      centerY: geom.cy,
      startDist: 100,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = dragRef.current
    if (!st || !canvasRef.current) return
    if (!st.recordedUndo && (Math.abs(e.clientX - st.startX) >= 2 || Math.abs(e.clientY - st.startY) >= 2)) {
      st.recordedUndo = true
      onBeginUndoStep()
    }

    const { px, py, rect } = toProjectCoords(e.clientX, e.clientY)

    if (st.mode === 'move') {
      const dxPct = ((e.clientX - st.startX) / (Math.max(1, rect.width) / 2)) * 100
      const dyPct = ((e.clientY - st.startY) / (Math.max(1, rect.height) / 2)) * 100
      let nx = Math.round(st.origX + dxPct)
      let ny = Math.round(st.origY + dyPct)
      const xCenter = Math.abs(nx) < 3
      const yCenter = Math.abs(ny) < 3
      if (xCenter) nx = 0
      if (yCenter) ny = 0
      setSnapGuides({ xCenter, yCenter })
      onUpdateClip(st.clipId, { x: nx, y: ny })
    } else if (st.mode === 'rotate') {
      const angleRad = Math.atan2(py - st.centerY, px - st.centerX)
      let deg = Math.round((angleRad * 180) / Math.PI + 90)
      if (deg > 180) deg -= 360
      if (deg < -180) deg += 360
      if (Math.abs(deg) < 3) deg = 0
      onUpdateClip(st.clipId, { rotation: deg })
    } else {
      const dist = Math.max(8, Math.hypot(px - st.centerX, py - st.centerY))
      const ratio = dist / st.startDist
      const nextScale = Math.max(10, Math.min(400, Math.round(st.origScale * ratio)))
      onUpdateClip(st.clipId, { scale: nextScale })
    }
  }

  const handlePointerUp = () => {
    dragRef.current = null
    setSnapGuides({})
  }

  const captureCleanFrame = (): string | null => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const ctx = canvas.getContext('2d')
    if (ctx) renderProjectFrame(ctx, project, currentTime, mediaCache, null)
    const url = canvas.toDataURL('image/png')
    if (ctx) renderProjectFrame(ctx, project, currentTime, mediaCache, selectedClip?.id, snapGuides)
    return url
  }

  const handleSnapshot = () => {
    const url = captureCleanFrame()
    if (!url) return
    const link = document.createElement('a')
    link.download = `${project.name.replace(/\s+/g, '_')}-frame.png`
    link.href = url
    link.click()
  }

  const handleCaptureCover = () => {
    const url = captureCleanFrame()
    if (url) onCaptureCover(url)
  }

  const handleFullscreen = () => {
    containerRef.current?.requestFullscreen?.().catch(() => {})
  }

  const frameStep = 1 / Math.max(1, project.fps)

  return (
    <section ref={containerRef} className="flex-1 min-w-0 lg:min-w-[320px] bg-[#111113] flex flex-col overflow-hidden select-none">
      {/* Player Header Toolbar */}
      <div className="h-9 px-2 sm:px-3 border-b border-white/[0.08] bg-[#18181c] flex items-center justify-between gap-2 text-xs text-zinc-400 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <span className="hidden sm:inline font-semibold text-zinc-200 shrink-0">Player</span>
          <select
            aria-label="Canvas Aspect Ratio"
            value={project.aspectRatio}
            onChange={(e) => onAspectRatioChange(e.target.value as AspectRatio)}
            className="cursor-pointer bg-[#222227] text-zinc-200 text-[11px] px-1.5 sm:px-2 py-0.5 rounded border border-white/[0.08] hover:border-white/20 outline-none max-w-[130px] sm:max-w-[160px]"
          >
            {(Object.keys(ASPECT_RATIOS) as AspectRatio[]).map((ratio) => (
              <option key={ratio} value={ratio}>
                {ASPECT_RATIOS[ratio].label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            onClick={onToggleSafeZones}
            className={`cursor-pointer px-1.5 sm:px-2 py-1 rounded text-[11px] flex items-center gap-1 border transition-colors whitespace-nowrap ${
              showSafeZones
                ? 'bg-[#00C4CC]/20 border-[#00C4CC]/40 text-[#00E5FF]'
                : 'bg-[#222227] border-white/[0.08] text-zinc-400 hover:text-white'
            }`}
            title="Toggle TikTok/Reels/YouTube Safe Zones"
          >
            <ShieldCheck className="w-3 h-3" /> Safe Zone
          </button>

          <select
            aria-label="Preview Zoom"
            value={zoom}
            onChange={(e) => setZoom(e.target.value as 'fit' | '50%' | '100%' | '150%')}
            className="cursor-pointer bg-[#222227] text-zinc-300 text-[11px] px-1.5 sm:px-2 py-1 rounded border border-white/[0.08] outline-none"
          >
            <option value="fit">Fit</option>
            <option value="50%">50%</option>
            <option value="100%">100%</option>
            <option value="150%">150%</option>
          </select>

          <button
            onClick={handleCaptureCover}
            title="Capture Cover Thumbnail"
            aria-label="Capture Cover"
            className="cursor-pointer px-1.5 sm:px-2 py-1 rounded bg-[#222227] hover:bg-zinc-700/70 border border-white/[0.08] text-[11px] text-zinc-300 hover:text-[#00E5FF] flex items-center gap-1"
          >
            <ImageIcon className="w-3 h-3" />
            <span className="hidden xl:inline">Cover</span>
          </button>

          <button
            onClick={handleSnapshot}
            title="Download Frame PNG"
            aria-label="Snapshot Frame"
            className="cursor-pointer p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleFullscreen}
            title="Fullscreen Preview"
            aria-label="Fullscreen Preview"
            className="cursor-pointer p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Stage Area */}
      <div
        className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4 overflow-auto relative bg-[radial-gradient(circle_at_center,_#18181c_0%,_#111113_80%)]"
        onClick={(e) => {
          if (e.target === e.currentTarget) onSelectClip(null)
        }}
      >
        <div className="relative shadow-2xl shadow-black/90 ring-1 ring-white/10 rounded-sm overflow-hidden flex items-center justify-center max-h-full max-w-full">
          <canvas
            ref={canvasRef}
            width={project.width}
            height={project.height}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            style={{
              maxWidth: zoom === 'fit' ? '100%' : undefined,
              width:
                zoom === '50%'
                  ? `${project.width * 0.35}px`
                  : zoom === '100%'
                    ? `${project.width * 0.65}px`
                    : zoom === '150%'
                      ? `${project.width * 0.95}px`
                      : 'auto',
              height: 'auto',
              aspectRatio: `${project.width} / ${project.height}`,
            }}
            className={`block cursor-move bg-black touch-none ${
              zoom === 'fit' ? 'max-h-[calc(max(34dvh,205px)-92px)] lg:max-h-[calc(100vh-385px)]' : ''
            }`}
          />

          {showSafeZones && (
            <div className="pointer-events-none absolute inset-0 border-[18px] border-[#00E5FF]/15">
              <div className="absolute top-3 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#00C4CC]/20 text-[10px] text-[#00E5FF]">
                Safe Margin (Top HUD)
              </div>
              <div className="absolute right-2 bottom-16 w-10 h-32 rounded border border-dashed border-pink-400/50 bg-pink-500/10 flex items-center justify-center">
                <span className="text-[9px] text-pink-200 -rotate-90 whitespace-nowrap">Reels Icons</span>
              </div>
              <div className="absolute bottom-2 left-3 right-14 h-10 rounded border border-dashed border-amber-400/50 bg-amber-500/10 flex items-center px-2">
                <span className="text-[10px] text-amber-200">Captions / Description Safe Area</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport Controls */}
      <div className="h-10 sm:h-11 px-2 sm:px-4 border-t border-white/[0.08] bg-[#18181c] flex items-center justify-between gap-1.5 sm:gap-2 shrink-0">
        <div className="flex-1 min-w-0 font-mono tabular-nums text-[11px] sm:text-xs text-[#00E5FF] whitespace-nowrap truncate">
          {formatTimecode(currentTime, project.fps)}{' '}
          <span className="hidden sm:inline text-zinc-500">/ {formatTimecode(duration, project.fps)}</span>
        </div>

        <div className="shrink-0 flex items-center gap-0.5 sm:gap-1.5">
          <button
            onClick={() => onSeek(0)}
            aria-label="Jump to Start"
            title="Skip to Start"
            className="cursor-pointer p-1 sm:p-1.5 rounded-md hover:bg-white/10 text-zinc-300"
          >
            <SkipBack className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
          <button
            onClick={() => onSeek(Math.max(0, currentTime - frameStep))}
            aria-label="Previous Frame"
            title="Previous Frame (←)"
            className="cursor-pointer p-1 sm:p-1.5 rounded-md hover:bg-white/10 text-zinc-300"
          >
            <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
          <button
            type="button"
            onClick={() => onTogglePlay()}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title="Play / Pause (Space)"
            className="cursor-pointer w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-gradient-to-r from-[#00C4CC] to-[#00E5FF] hover:brightness-110 text-[#111113] flex items-center justify-center shadow"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current" /> : <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current ml-0.5" />}
          </button>
          <button
            onClick={() => onSeek(Math.min(duration, currentTime + frameStep))}
            aria-label="Next Frame"
            title="Next Frame (→)"
            className="cursor-pointer p-1 sm:p-1.5 rounded-md hover:bg-white/10 text-zinc-300"
          >
            <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
          <button
            onClick={() => onSeek(duration)}
            aria-label="Jump to End"
            title="Skip to End"
            className="cursor-pointer p-1 sm:p-1.5 rounded-md hover:bg-white/10 text-zinc-300"
          >
            <SkipForward className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>

        <div className="flex-1 min-w-0 flex items-center justify-end gap-2">
          <button
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute Player' : 'Mute Player'}
            className="cursor-pointer p-1 sm:p-1.5 rounded hover:bg-white/10 text-zinc-300"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </section>
  )
}
