import React, { useEffect, useRef, useState } from 'react'
import {
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FlipHorizontal2,
  Image as ImageIcon,
  Layers,
  Maximize2,
  MoreHorizontal,
  Pause,
  Play,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { getEffectiveAudioRate } from '../../engine/audioEngine'
import { resolveFastMediaSrc } from '../../engine/db'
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
import {
  ASPECT_RATIOS,
  EXTENDED_ASPECT_RATIOS,
  PRIMARY_ASPECT_RATIOS,
  type AspectRatio,
  type Clip,
  type Project,
  type UiPreferences,
} from '../../types/editor'
import type { CanvasZoomMode } from './TopBar'

interface PreviewCanvasProps {
  project: Project
  uiPrefs?: UiPreferences
  currentTime: number
  duration: number
  isPlaying: boolean
  muted: boolean
  showSafeZones: boolean
  selectedClip: Clip | null
  mediaCache: MediaElementCache
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  canvasTool?: 'select' | 'hand'
  canvasZoom?: CanvasZoomMode
  onChangeCanvasZoom?: (zoom: CanvasZoomMode) => void
  onTogglePlay: () => void
  onSeek: (time: number) => void
  onToggleMute: () => void
  onToggleSafeZones: () => void
  onAspectRatioChange: (ratio: AspectRatio) => void
  onCaptureCover: (dataUrl: string) => void
  onBeginUndoStep: () => void
  onUpdateClip: (clipId: string, patch: Partial<Clip>) => void
  onSelectClip: (clipId: string | null) => void
  onOpenAiGroup?: () => void
  onOpenMaskGroup?: () => void
  onDuplicateSelected?: () => void
  onDeleteSelected?: () => void
  onMediaMetadataResolved?: (src: string, meta: { duration: number; width?: number; height?: number }) => void
  compareBeforeClipId?: string | null
}

export function formatTimecode(sec: number, fps = 30): string {
  const safe = Math.max(0, sec)
  const hrs = Math.floor(safe / 3600)
  const mins = Math.floor((safe % 3600) / 60)
  const secs = Math.floor(safe % 60)
  const frames = Math.floor((safe % 1) * fps)
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`
}

export function formatShortTime(sec: number): string {
  const safe = Math.max(0, sec)
  const hrs = Math.floor(safe / 3600)
  const mins = Math.floor((safe % 3600) / 60)
  const secs = Math.floor(safe % 60)
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export const PreviewCanvas: React.FC<PreviewCanvasProps> = ({
  project,
  uiPrefs,
  currentTime,
  duration,
  isPlaying,
  muted,
  showSafeZones,
  selectedClip,
  mediaCache,
  canvasRef,
  canvasTool = 'select',
  canvasZoom: controlledZoom,
  onChangeCanvasZoom,
  onTogglePlay,
  onSeek,
  onToggleMute,
  onToggleSafeZones,
  onAspectRatioChange,
  onCaptureCover,
  onBeginUndoStep,
  onUpdateClip,
  onSelectClip,
  onOpenAiGroup,
  onOpenMaskGroup,
  onDuplicateSelected,
  onDeleteSelected,
  onMediaMetadataResolved,
  compareBeforeClipId,
}) => {
  const isLegacy = uiPrefs?.uiMode === 'legacy'
  const [internalZoom, setInternalZoom] = useState<CanvasZoomMode>('fit')
  const zoom = controlledZoom ?? internalZoom
  const setZoom = (next: CanvasZoomMode) => {
    setInternalZoom(next)
    onChangeCanvasZoom?.(next)
  }

  const [ratioMenuOpen, setRatioMenuOpen] = useState(false)
  const [showExtendedRatios, setShowExtendedRatios] = useState(false)
  const [floatingMoreOpen, setFloatingMoreOpen] = useState(false)
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 800, h: 560 })
  const [snapGuides, setSnapGuides] = useState<{ xCenter?: boolean; yCenter?: boolean }>({})

  const ratioRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const dragRef = useRef<{
    mode: 'move' | 'pan' | TransformHandleId
    clipId: string
    startX: number
    startY: number
    origX: number
    origY: number
    origScale: number
    origRotation: number
    origPanX: number
    origPanY: number
    centerX: number
    centerY: number
    startDist: number
    recordedUndo?: boolean
  } | null>(null)

  const latestRef = useRef({ project, currentTime, selectedClipId: selectedClip?.id, snapGuides, onMediaMetadataResolved, compareBeforeClipId })
  latestRef.current = { project, currentTime, selectedClipId: selectedClip?.id, snapGuides, onMediaMetadataResolved, compareBeforeClipId }

  const redrawNow = () => {
    const c = canvasRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    const cur = latestRef.current
    renderProjectFrame(ctx, cur.project, cur.currentTime, mediaCache, cur.selectedClipId, cur.snapGuides, {
      compareBeforeClipId: cur.compareBeforeClipId,
    })
  }

  // Track stage size for crisp proportional fit sizing
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = () => {
      const r = el.getBoundingClientRect()
      const nw = Math.round(r.width)
      const nh = Math.round(r.height)
      if (nw > 0 && nh > 0) {
        setStageSize((prev) => (prev.w === nw && prev.h === nh ? prev : { w: nw, h: nh }))
      }
    }
    measure()
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure)
      ro.observe(el)
      return () => ro.disconnect()
    }
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  // Close popovers on outside click
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ratioRef.current && !ratioRef.current.contains(e.target as Node)) {
        setRatioMenuOpen(false)
      }
    }
    if (ratioMenuOpen) window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [ratioMenuOpen])

  // Reset pan when switching back to fit
  useEffect(() => {
    if (zoom === 'fit') setPanOffset({ x: 0, y: 0 })
  }, [zoom])

  // Ensure media elements exist in cache for all clips
  useEffect(() => {
    for (const tr of project.tracks) {
      for (const clip of tr.clips) {
        if (!clip.src) continue
        const resolved = resolveFastMediaSrc(clip.src)
        if (clip.kind === 'video' && !mediaCache.videos.has(clip.src)) {
          const existing = resolved !== clip.src ? mediaCache.videos.get(resolved) : undefined
          if (existing) {
            mediaCache.videos.set(clip.src, existing)
            continue
          }
          const v = document.createElement('video')
          const clipSrc = clip.src
          const notifyVideoMeta = () => {
            if (Number.isFinite(v.duration) && v.duration > 0) {
              latestRef.current.onMediaMetadataResolved?.(clipSrc, {
                duration: Number(v.duration.toFixed(2)),
                width: v.videoWidth || undefined,
                height: v.videoHeight || undefined,
              })
            }
          }
          v.src = resolved
          if (!resolved.startsWith('blob:')) v.crossOrigin = 'anonymous'
          v.preload = 'auto'
          v.playsInline = true
          v.setAttribute('playsinline', '')
          v.setAttribute('webkit-playsinline', '')
          v.addEventListener('loadedmetadata', notifyVideoMeta)
          v.addEventListener('durationchange', notifyVideoMeta)
          v.addEventListener('loadeddata', redrawNow)
          v.addEventListener('seeked', redrawNow)
          v.addEventListener('canplay', redrawNow)
          mediaCache.videos.set(clip.src, v)
        } else if ((clip.kind === 'image' || clip.kind === 'sticker') && !mediaCache.images.has(clip.src)) {
          const existing = resolved !== clip.src ? mediaCache.images.get(resolved) : undefined
          if (existing) {
            mediaCache.images.set(clip.src, existing)
            continue
          }
          const img = new Image()
          if (!resolved.startsWith('blob:')) img.crossOrigin = 'anonymous'
          img.src = resolved
          img.onload = redrawNow
          mediaCache.images.set(clip.src, img)
        } else if (clip.kind === 'audio' && !mediaCache.audios.has(clip.src)) {
          const existing = resolved !== clip.src ? mediaCache.audios.get(resolved) : undefined
          if (existing) {
            mediaCache.audios.set(clip.src, existing)
            continue
          }
          const a = document.createElement('audio')
          const clipSrc = clip.src
          const notifyAudioMeta = () => {
            if (Number.isFinite(a.duration) && a.duration > 0) {
              latestRef.current.onMediaMetadataResolved?.(clipSrc, {
                duration: Number(a.duration.toFixed(2)),
              })
            }
          }
          a.src = resolved
          a.preload = 'auto'
          a.addEventListener('loadedmetadata', notifyAudioMeta)
          a.addEventListener('durationchange', notifyAudioMeta)
          mediaCache.audios.set(clip.src, a)
        }
        if (clip.changeBg?.mode === 'image' && clip.changeBg.imageSrc && !mediaCache.images.has(clip.changeBg.imageSrc)) {
          const bgResolved = resolveFastMediaSrc(clip.changeBg.imageSrc)
          const bgImg = new Image()
          if (!bgResolved.startsWith('blob:') && !bgResolved.startsWith('data:')) bgImg.crossOrigin = 'anonymous'
          bgImg.src = bgResolved
          bgImg.onload = redrawNow
          mediaCache.images.set(clip.changeBg.imageSrc, bgImg)
        }
      }
    }
    for (const m of project.media) {
      if (m.thumbnail && !mediaCache.images.has(m.thumbnail)) {
        const tImg = new Image()
        if (!m.thumbnail.startsWith('blob:') && !m.thumbnail.startsWith('data:')) tImg.crossOrigin = 'anonymous'
        tImg.src = m.thumbnail
        tImg.onload = redrawNow
        mediaCache.images.set(m.thumbnail, tImg)
      }
    }
  }, [project.tracks, project.media, mediaCache])

  // Sync media elements & draw current frame
  useEffect(() => {
    for (const tr of project.tracks) {
      for (const clip of tr.clips) {
        if (!clip.src) continue
        const active = !tr.hidden && currentTime >= clip.start && currentTime < clip.start + clip.duration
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
              if (!v.seeking && Math.abs(v.currentTime - targetSrcTime) > (isPlaying ? 0.45 : 0.04)) {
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
            const activeAudio = !tr.muted && !clip.muted && currentTime >= clip.start && currentTime < clip.start + clip.duration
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
      if (ctx) {
        renderProjectFrame(ctx, project, currentTime, mediaCache, selectedClip?.id, snapGuides, {
          compareBeforeClipId,
        })
      }
    }
  }, [project, currentTime, isPlaying, muted, selectedClip?.id, snapGuides, mediaCache, canvasRef, compareBeforeClipId])

  const toProjectCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current
    if (!canvas) return { px: 0, py: 0, rect: new DOMRect() }
    const rect = canvas.getBoundingClientRect()
    const px = ((clientX - rect.left) / Math.max(1, rect.width)) * project.width
    const py = ((clientY - rect.top) / Math.max(1, rect.height)) * project.height
    return { px, py, rect }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (canvasTool === 'hand') {
      dragRef.current = {
        mode: 'pan',
        clipId: '',
        startX: e.clientX,
        startY: e.clientY,
        origX: 0,
        origY: 0,
        origScale: 100,
        origRotation: 0,
        origPanX: panOffset.x,
        origPanY: panOffset.y,
        centerX: 0,
        centerY: 0,
        startDist: 100,
      }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }

    const canvas = canvasRef.current
    if (!canvas) return
    const { px, py } = toProjectCoords(e.clientX, e.clientY)
    const ctx = canvas.getContext('2d')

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
          origPanX: panOffset.x,
          origPanY: panOffset.y,
          centerX: geom.cx,
          centerY: geom.cy,
          startDist: Math.max(12, Math.hypot(px - geom.cx, py - geom.cy)),
        }
        e.currentTarget.setPointerCapture(e.pointerId)
        return
      }
    }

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
      origPanX: panOffset.x,
      origPanY: panOffset.y,
      centerX: geom.cx,
      centerY: geom.cy,
      startDist: 100,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const st = dragRef.current
    if (!st) return

    if (st.mode === 'pan') {
      setPanOffset({
        x: Math.round(st.origPanX + (e.clientX - st.startX)),
        y: Math.round(st.origPanY + (e.clientY - st.startY)),
      })
      return
    }

    if (!canvasRef.current) return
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
      let deg = Math.round((angleRad * 180) / Math.PI - 90)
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

  // Compute proportional frame display size strictly fitting inside stage (never stretches on small mobile stages)
  const stagePad = stageSize.w < 520 ? 16 : 48
  const availW = Math.max(40, stageSize.w - stagePad)
  const availH = Math.max(40, stageSize.h - stagePad)
  const aspect = project.width / Math.max(1, project.height)
  let fitW = availH * aspect
  let fitH = availH
  if (fitW > availW) {
    fitW = availW
    fitH = availW / aspect
  }
  const zoomMul = zoom === '50%' ? 0.5 : zoom === '100%' ? 1 : zoom === '150%' ? 1.5 : zoom === '200%' ? 2 : 1
  const displayW = Math.max(1, zoom === 'fit' ? Math.round(fitW) : Math.round(fitW * zoomMul))
  const displayH = Math.max(1, zoom === 'fit' ? Math.round(fitH) : Math.round(fitH * zoomMul))

  // Compute floating toolbar position above selected visual clip
  const showFloatingBar =
    !isLegacy &&
    selectedClip &&
    selectedClip.kind !== 'audio' &&
    selectedClip.kind !== 'effect' &&
    selectedClip.kind !== 'adjustment' &&
    currentTime >= selectedClip.start &&
    currentTime < selectedClip.start + selectedClip.duration

  let floatBarTopPct = 10
  let floatBarLeftPct = 50
  if (showFloatingBar && selectedClip) {
    const ctx = canvasRef.current?.getContext('2d') ?? null
    const geom = computeClipFrameGeometry(ctx, selectedClip, project, currentTime, mediaCache)
    const topPx = geom.cy + (geom.boxTop * geom.scale)
    const bottomPx = geom.cy + ((geom.boxTop + geom.boxH) * geom.scale)
    const topPct = (topPx / Math.max(1, project.height)) * 100
    const bottomPct = (bottomPx / Math.max(1, project.height)) * 100
    floatBarLeftPct = Math.max(18, Math.min(82, (geom.cx / Math.max(1, project.width)) * 100))
    floatBarTopPct = topPct > 16 ? Math.max(4, topPct - 8) : Math.min(92, bottomPct + 6)
  }

  const frameStep = 1 / Math.max(1, project.fps)

  if (isLegacy) {
    return (
      <section ref={containerRef} className="flex-1 min-w-0 lg:min-w-[320px] bg-[#111113] flex flex-col overflow-hidden select-none">
        <div className="h-9 px-2 sm:px-3 border-b border-white/[0.08] bg-[#18181c] flex items-center justify-between gap-2 text-xs text-zinc-400 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="hidden sm:inline font-semibold text-zinc-200 shrink-0">Player</span>
            <select
              aria-label="Canvas Aspect Ratio"
              value={project.aspectRatio}
              onChange={(e) => onAspectRatioChange(e.target.value as AspectRatio)}
              className="cursor-pointer bg-[#222227] text-zinc-200 text-[11px] px-1.5 sm:px-2 py-0.5 rounded border border-white/[0.08] outline-none"
            >
              {(Object.keys(ASPECT_RATIOS) as AspectRatio[]).map((ratio) => (
                <option key={ratio} value={ratio}>
                  {ASPECT_RATIOS[ratio].label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button onClick={onToggleSafeZones} className={`cursor-pointer px-2 py-1 rounded text-[11px] flex items-center gap-1 border ${showSafeZones ? 'bg-[#00C4CC]/20 border-[#00C4CC]/40 text-[#00E5FF]' : 'bg-[#222227] border-white/[0.08] text-zinc-400'}`}>
              <ShieldCheck className="w-3 h-3" /> Safe Zone
            </button>
            <select aria-label="Preview Zoom" value={zoom} onChange={(e) => setZoom(e.target.value as CanvasZoomMode)} className="cursor-pointer bg-[#222227] text-zinc-300 text-[11px] px-2 py-1 rounded border border-white/[0.08] outline-none">
              <option value="fit">Fit</option>
              <option value="50%">50%</option>
              <option value="100%">100%</option>
              <option value="150%">150%</option>
            </select>
            <button onClick={handleCaptureCover} aria-label="Capture Cover" className="cursor-pointer px-2 py-1 rounded bg-[#222227] border border-white/[0.08] text-[11px] text-zinc-300 flex items-center gap-1">
              <ImageIcon className="w-3 h-3" /> Cover
            </button>
            <button onClick={handleSnapshot} aria-label="Snapshot Frame" className="cursor-pointer p-1 rounded hover:bg-white/10 text-zinc-400">
              <Camera className="w-3.5 h-3.5" />
            </button>
            <button onClick={handleFullscreen} aria-label="Fullscreen Preview" className="cursor-pointer p-1 rounded hover:bg-white/10 text-zinc-400">
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        <div
          ref={stageRef}
          className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4 overflow-auto relative bg-[radial-gradient(circle_at_center,_#18181c_0%,_#111113_80%)]"
          onClick={(e) => { if (e.target === e.currentTarget) onSelectClip(null) }}
        >
          <div className="relative shadow-2xl shadow-black/90 ring-1 ring-white/10 rounded-sm overflow-hidden flex items-center justify-center max-h-full max-w-full">
            <canvas
              ref={canvasRef}
              width={project.width}
              height={project.height}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              style={{ width: zoom === 'fit' ? 'auto' : `${displayW}px`, maxWidth: zoom === 'fit' ? '100%' : undefined, height: 'auto', aspectRatio: `${project.width} / ${project.height}` }}
              className={`block cursor-move bg-black touch-none ${zoom === 'fit' ? 'max-h-[calc(max(34dvh,205px)-92px)] lg:max-h-[calc(100vh-385px)]' : ''}`}
            />
          </div>
        </div>
        <div className="h-10 sm:h-11 px-2 sm:px-4 border-t border-white/[0.08] bg-[#18181c] flex items-center justify-between gap-2 shrink-0">
          <div className="flex-1 min-w-0 font-mono tabular-nums text-xs text-[#00E5FF]">
            {formatTimecode(currentTime, project.fps)} <span className="hidden sm:inline text-zinc-500">/ {formatTimecode(duration, project.fps)}</span>
          </div>
          <div className="shrink-0 flex items-center gap-1">
            <button onClick={() => onSeek(0)} aria-label="Jump to Start" className="cursor-pointer p-1.5 rounded-md hover:bg-white/10 text-zinc-300"><SkipBack className="w-4 h-4" /></button>
            <button onClick={() => onSeek(Math.max(0, currentTime - frameStep))} aria-label="Previous Frame" className="cursor-pointer p-1.5 rounded-md hover:bg-white/10 text-zinc-300"><ChevronLeft className="w-4 h-4" /></button>
            <button type="button" onClick={onTogglePlay} aria-label={isPlaying ? 'Pause' : 'Play'} className="cursor-pointer w-8 h-8 rounded-full bg-gradient-to-r from-[#00C4CC] to-[#00E5FF] text-[#111113] flex items-center justify-center shadow">
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
            </button>
            <button onClick={() => onSeek(Math.min(duration, currentTime + frameStep))} aria-label="Next Frame" className="cursor-pointer p-1.5 rounded-md hover:bg-white/10 text-zinc-300"><ChevronRight className="w-4 h-4" /></button>
            <button onClick={() => onSeek(duration)} aria-label="Jump to End" className="cursor-pointer p-1.5 rounded-md hover:bg-white/10 text-zinc-300"><SkipForward className="w-4 h-4" /></button>
          </div>
          <div className="flex-1 flex justify-end">
            <button onClick={onToggleMute} aria-label={muted ? 'Unmute Player' : 'Mute Player'} className="cursor-pointer p-1.5 rounded hover:bg-white/10 text-zinc-300">
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section
      ref={containerRef}
      style={{ backgroundColor: 'var(--cc-stage-bg)' }}
      className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden select-none relative"
    >
      {/* Floating Top-Left Aspect Ratio Pill (Section 2.1 & 4.1) */}
      <div ref={ratioRef} className="absolute top-2 left-2 z-20">
        <button
          type="button"
          onClick={() => setRatioMenuOpen((o) => !o)}
          aria-label="Tỉ lệ khung hình"
          style={{
            backgroundColor: 'var(--cc-surface)',
            borderColor: 'var(--cc-border)',
            color: 'var(--cc-text-primary)',
          }}
          className="cursor-pointer min-w-[56px] h-7 px-2.5 rounded-lg border shadow-sm text-[11px] font-semibold flex items-center justify-center gap-1 hover:opacity-95 transition-opacity"
        >
          <span>{project.aspectRatio === 'original' ? 'Gốc' : project.aspectRatio}</span>
          <ChevronDown className="w-3 h-3 opacity-60" />
        </button>

        {ratioMenuOpen && (
          <div
            style={{
              backgroundColor: 'var(--cc-surface-elevated)',
              borderColor: 'var(--cc-border)',
              color: 'var(--cc-text-primary)',
            }}
            className="absolute left-0 top-full mt-1 w-44 rounded-xl border shadow-xl p-1.5 text-xs z-40"
          >
            <div className="px-2 py-1 text-[10px] font-semibold opacity-60">Tỉ lệ khung hình</div>
            {PRIMARY_ASPECT_RATIOS.map((ratio, idx) => (
              <React.Fragment key={ratio}>
                {(idx === 1 || idx === 4) && (
                  <div className="my-1 border-t" style={{ borderColor: 'var(--cc-border)' }} />
                )}
                <button
                  type="button"
                  onClick={() => {
                    onAspectRatioChange(ratio)
                    setRatioMenuOpen(false)
                  }}
                  className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center justify-between"
                >
                  <span>{ASPECT_RATIOS[ratio].viLabel}</span>
                  {project.aspectRatio === ratio && <Check className="w-3.5 h-3.5 text-[#00C4CC]" />}
                </button>
              </React.Fragment>
            ))}

            <div className="my-1 border-t" style={{ borderColor: 'var(--cc-border)' }} />
            <button
              type="button"
              onClick={() => setShowExtendedRatios((s) => !s)}
              className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center justify-between text-[11px] opacity-80"
            >
              <span>Mở rộng</span>
              <ChevronDown className={`w-3 h-3 transition-transform ${showExtendedRatios ? 'rotate-180' : ''}`} />
            </button>

            {showExtendedRatios &&
              EXTENDED_ASPECT_RATIOS.map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => {
                    onAspectRatioChange(ratio)
                    setRatioMenuOpen(false)
                  }}
                  className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center justify-between"
                >
                  <span>{ASPECT_RATIOS[ratio].viLabel}</span>
                  {project.aspectRatio === ratio && <Check className="w-3.5 h-3.5 text-[#00C4CC]" />}
                </button>
              ))}
          </div>
        )}
      </div>

      {/* Stage Area (Click empty background to deselect without modifying project data) */}
      <div
        ref={stageRef}
        data-testid="preview-stage"
        className={`flex-1 min-h-0 flex items-center justify-center p-2 sm:p-6 relative ${
          zoom === 'fit' ? 'overflow-hidden' : 'overflow-auto'
        } ${
          canvasTool === 'hand' ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
        onClick={(e) => {
          if (e.target === e.currentTarget && canvasTool === 'select') {
            onSelectClip(null)
          }
        }}
      >
        <div
          style={{
            transform: `translate(${panOffset.x}px, ${panOffset.y}px)`,
          }}
          className="relative shadow-xl ring-1 ring-black/10 dark:ring-white/10 rounded-[2px] flex items-center justify-center transition-transform duration-75"
        >
          <canvas
            ref={canvasRef}
            width={project.width}
            height={project.height}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            style={{
              width: `${displayW}px`,
              height: `${displayH}px`,
              aspectRatio: `${project.width} / ${project.height}`,
            }}
            className={`block bg-black touch-none ${
              canvasTool === 'hand' ? 'cursor-grab active:cursor-grabbing' : 'cursor-move'
            }`}
          />

          {/* Floating Context Action Bar above selected object (Desktop / Tablet, hidden on small mobile to avoid overlapping video) */}
          {showFloatingBar && selectedClip && (
            <div
              style={{
                top: `${floatBarTopPct}%`,
                left: `${floatBarLeftPct}%`,
                transform: 'translate(-50%, -50%)',
                backgroundColor: 'var(--cc-surface-elevated)',
                borderColor: 'var(--cc-border)',
                color: 'var(--cc-text-primary)',
              }}
              onClick={(e) => e.stopPropagation()}
              className="hidden sm:flex absolute z-20 px-1.5 py-1 rounded-xl border shadow-lg items-center gap-0.5 text-[11px] whitespace-nowrap max-w-[calc(100vw-24px)]"
            >
              {onOpenAiGroup && (
                <button
                  type="button"
                  onClick={onOpenAiGroup}
                  className="cursor-pointer px-2 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 font-medium flex items-center gap-1 text-[#00A8B0]"
                  title="Chỉnh sửa bằng AI"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Chỉnh sửa AI</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onBeginUndoStep()
                  onUpdateClip(selectedClip.id, { flipH: !selectedClip.flipH })
                }}
                title="Lật ngang"
                aria-label="Lật ngang"
                className="cursor-pointer p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
              </button>
              {onOpenMaskGroup && (
                <button
                  type="button"
                  onClick={onOpenMaskGroup}
                  title="Mặt nạ"
                  aria-label="Mặt nạ"
                  className="cursor-pointer p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <Layers className="w-3.5 h-3.5" />
                </button>
              )}
              {onDuplicateSelected && (
                <button
                  type="button"
                  onClick={onDuplicateSelected}
                  title="Nhân đôi"
                  aria-label="Nhân đôi"
                  className="cursor-pointer p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              )}
              {onDeleteSelected && (
                <button
                  type="button"
                  onClick={onDeleteSelected}
                  title="Xóa"
                  aria-label="Xóa đối tượng"
                  className="cursor-pointer p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setFloatingMoreOpen((o) => !o)}
                  title="Thêm lệnh"
                  aria-label="Thêm lệnh"
                  className="cursor-pointer p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>
                {floatingMoreOpen && (
                  <div
                    style={{
                      backgroundColor: 'var(--cc-surface-elevated)',
                      borderColor: 'var(--cc-border)',
                    }}
                    className="absolute right-0 top-full mt-1 w-40 rounded-lg border shadow-xl p-1 text-[11px] z-30"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setFloatingMoreOpen(false)
                        onBeginUndoStep()
                        onUpdateClip(selectedClip.id, { x: 0, y: 0, scale: 100, rotation: 0 })
                      }}
                      className="cursor-pointer w-full px-2 py-1.5 rounded hover:bg-black/5 dark:hover:bg-white/10 text-left"
                    >
                      Đặt lại vị trí & tỉ lệ
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFloatingMoreOpen(false)
                        handleCaptureCover()
                      }}
                      className="cursor-pointer w-full px-2 py-1.5 rounded hover:bg-black/5 dark:hover:bg-white/10 text-left"
                    >
                      Đặt làm ảnh bìa
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {compareBeforeClipId && selectedClip?.id === compareBeforeClipId && (
            <div className="pointer-events-none absolute top-2 right-2 z-20 px-2.5 py-1 rounded-full bg-black/75 text-white text-[10px] font-semibold">
              Gốc (Trước làm đẹp)
            </div>
          )}

          {showSafeZones && (
            <div className="pointer-events-none absolute inset-0 border-[16px] border-[#00C4CC]/20">
              <div className="absolute top-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#00C4CC]/25 text-[10px] font-medium text-white">
                Vùng an toàn trên
              </div>
              <div className="absolute right-2 bottom-12 w-9 h-28 rounded border border-dashed border-pink-400/60 bg-pink-500/15 flex items-center justify-center">
                <span className="text-[9px] text-white -rotate-90 whitespace-nowrap">Biểu tượng</span>
              </div>
              <div className="absolute bottom-2 left-3 right-12 h-9 rounded border border-dashed border-amber-400/60 bg-amber-500/15 flex items-center px-2">
                <span className="text-[10px] text-white">Vùng phụ đề / mô tả</span>
              </div>
            </div>
          )}
        </div>

        {/* Bottom-left subtle pan reset / mute & snapshot actions */}
        <div className="absolute bottom-2 left-2 z-20 flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Bật tiếng xem trước' : 'Tắt tiếng xem trước'}
            title={muted ? 'Bật tiếng xem trước' : 'Tắt tiếng xem trước'}
            style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)', color: 'var(--cc-text-primary)' }}
            className="cursor-pointer p-1.5 rounded-lg border shadow-sm hover:opacity-90"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-500" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={handleSnapshot}
            title="Chụp khung hình PNG"
            aria-label="Chụp khung hình"
            style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)', color: 'var(--cc-text-primary)' }}
            className="cursor-pointer p-1.5 rounded-lg border shadow-sm hover:opacity-90"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFullscreen}
            title="Toàn màn hình"
            aria-label="Toàn màn hình"
            style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)', color: 'var(--cc-text-primary)' }}
            className="cursor-pointer p-1.5 rounded-lg border shadow-sm hover:opacity-90"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          {(panOffset.x !== 0 || panOffset.y !== 0) && (
            <button
              type="button"
              onClick={() => setPanOffset({ x: 0, y: 0 })}
              style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)', color: 'var(--cc-text-primary)' }}
              className="cursor-pointer px-2 py-1 rounded-lg border shadow-sm text-[10px] font-medium"
            >
              Về tâm
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
