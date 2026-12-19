import React, { useEffect, useRef, useState } from 'react'
import {
  Activity,
  ArrowLeftToLine,
  ArrowRightToLine,
  Combine,
  Copy,
  Eye,
  EyeOff,
  Flag,
  FlipHorizontal2,
  Layers,
  Lock,
  Magnet,
  Maximize,
  MoreHorizontal,
  Plus,
  Redo2,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Snowflake,
  Trash2,
  Undo2,
  Ungroup,
  Unlock,
  Unlink,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { Clip, Project, Track, TrackType } from '../../types/editor'

interface TimelineProps {
  project: Project
  currentTime: number
  duration: number
  selectedClipId: string | null
  selectedClipIds: string[]
  canUndo: boolean
  canRedo: boolean
  snapEnabled: boolean
  magnetEnabled: boolean
  onUndo: () => void
  onRedo: () => void
  onToggleSnap: () => void
  onToggleMagnet: () => void
  onSeek: (time: number) => void
  onSelectClip: (clipId: string | null, additive?: boolean) => void
  onSplitClip: () => void
  onDeleteLeft: () => void
  onDeleteRight: () => void
  onDuplicateClip: () => void
  onDeleteClip: (ripple: boolean) => void
  onFreezeFrame: () => void
  onReverseClip: () => void
  onMirrorClip: () => void
  onDetachAudio: () => void
  onCompoundToggle: () => void
  onAddAdjustmentLayer: () => void
  onDetectBeats: () => void
  onAddMarker: () => void
  onAddTrack: (type: TrackType) => void
  onToggleTrackProp: (trackId: string, prop: 'muted' | 'hidden' | 'locked') => void
  onBeginUndoStep: () => void
  onMoveOrTrimClip: (clipId: string, nextStart: number, nextDuration: number) => void
}

const TRACK_COLORS: Record<TrackType, string> = {
  video: 'bg-[#00C4CC]/20 border-[#00C4CC]/55 text-cyan-50',
  overlay: 'bg-indigo-500/20 border-indigo-400/50 text-indigo-100',
  adjustment: 'bg-violet-500/20 border-violet-400/50 text-violet-100',
  effect: 'bg-amber-500/20 border-amber-400/50 text-amber-100',
  text: 'bg-rose-500/20 border-rose-400/50 text-rose-100',
  sticker: 'bg-fuchsia-500/20 border-fuchsia-400/50 text-fuchsia-100',
  audio: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100',
}

const AudioWaveformCanvas: React.FC<{ waveform: number[]; width: number }> = ({ waveform, width }) => {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const w = canvas.width
    const h = canvas.height
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(52, 211, 153, 0.65)'
    const n = waveform.length
    const barW = Math.max(1.5, w / Math.max(1, n))
    for (let i = 0; i < n; i++) {
      const amp = Math.max(0.08, Math.min(1, waveform[i]))
      const barH = Math.max(2, amp * (h - 4))
      const x = (i / n) * w
      const y = (h - barH) / 2
      ctx.fillRect(x, y, Math.max(1, barW - 1), barH)
    }
  }, [waveform, width])

  return (
    <canvas
      ref={ref}
      width={Math.max(40, Math.min(800, Math.round(width)))}
      height={26}
      className="absolute inset-x-1 bottom-0.5 h-[22px] w-[calc(100%-8px)] pointer-events-none opacity-70"
    />
  )
}

const filmstripCache = new Map<string, string[]>()

const VideoFilmstrip: React.FC<{ clip: Clip; width: number }> = ({ clip, width }) => {
  const [frames, setFrames] = useState<string[]>(() => (clip.src ? filmstripCache.get(clip.src) || [] : []))

  useEffect(() => {
    if (clip.kind !== 'video' || !clip.src) return
    if (filmstripCache.has(clip.src)) {
      setFrames(filmstripCache.get(clip.src)!)
      return
    }
    let cancelled = false
    const video = document.createElement('video')
    video.src = clip.src
    video.crossOrigin = 'anonymous'
    video.muted = true
    video.preload = 'auto'

    const capture = async () => {
      if (cancelled || !video.videoWidth || !video.videoHeight) return
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : clip.duration
      const count = 6
      const canvas = document.createElement('canvas')
      canvas.width = 64
      canvas.height = 36
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const out: string[] = []
      for (let i = 0; i < count; i++) {
        if (cancelled) return
        const t = Math.min(dur - 0.05, Math.max(0, (i / count) * dur))
        await new Promise<void>((resolve) => {
          const done = () => {
            video.removeEventListener('seeked', done)
            resolve()
          }
          video.addEventListener('seeked', done, { once: true })
          setTimeout(done, 120)
          try { video.currentTime = t } catch { done() }
        })
        ctx.drawImage(video, 0, 0, 64, 36)
        try {
          out.push(canvas.toDataURL('image/jpeg', 0.5))
        } catch {
          break
        }
      }
      if (!cancelled && out.length > 0) {
        filmstripCache.set(clip.src!, out)
        setFrames(out)
      }
    }

    video.addEventListener('loadeddata', capture, { once: true })
    return () => {
      cancelled = true
      video.removeEventListener('loadeddata', capture)
      video.removeAttribute('src')
      video.load()
    }
  }, [clip.kind, clip.src])

  if (clip.kind === 'image' && clip.src && !clip.src.startsWith('data:image/svg')) {
    const tiles = Math.max(1, Math.min(8, Math.floor(width / 46)))
    return (
      <div className="absolute inset-0 flex opacity-35 pointer-events-none overflow-hidden">
        {Array.from({ length: tiles }).map((_, idx) => (
          <img key={idx} src={clip.src} alt="" className="h-full flex-1 object-cover border-r border-black/30 last:border-r-0" />
        ))}
      </div>
    )
  }

  if (frames.length > 0) {
    return (
      <div className="absolute inset-0 flex opacity-45 pointer-events-none overflow-hidden">
        {frames.map((url, idx) => (
          <img key={idx} src={url} alt="" className="h-full flex-1 object-cover border-r border-black/30 last:border-r-0" />
        ))}
      </div>
    )
  }
  return null
}

export const Timeline: React.FC<TimelineProps> = ({
  project,
  currentTime,
  duration,
  selectedClipId,
  selectedClipIds,
  canUndo,
  canRedo,
  snapEnabled,
  magnetEnabled,
  onUndo,
  onRedo,
  onToggleSnap,
  onToggleMagnet,
  onSeek,
  onSelectClip,
  onSplitClip,
  onDeleteLeft,
  onDeleteRight,
  onDuplicateClip,
  onDeleteClip,
  onFreezeFrame,
  onReverseClip,
  onMirrorClip,
  onDetachAudio,
  onCompoundToggle,
  onAddAdjustmentLayer,
  onDetectBeats,
  onAddMarker,
  onAddTrack,
  onToggleTrackProp,
  onBeginUndoStep,
  onMoveOrTrimClip,
}) => {
  const [pxPerSec, setPxPerSec] = useState(72)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; clip: Clip } | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const headersScrollRef = useRef<HTMLDivElement>(null)
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null)
  const suppressNextClickRef = useRef(false)
  const dragState = useRef<{
    mode: 'move' | 'trim-left' | 'trim-right' | 'scrub'
    clip?: Clip
    startX: number
    origStart: number
    origDur: number
    recordedUndo?: boolean
  } | null>(null)

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
    longPressStartRef.current = null
  }

  const selectedClip = project.tracks.flatMap((t) => t.clips).find((c) => c.id === selectedClipId) || null
  const totalWidth = Math.max(900, Math.ceil((duration + 4) * pxPerSec))

  const snapTime = (t: number, ignoreClipId?: string): number => {
    if (!snapEnabled) return Math.max(0, Number(t.toFixed(3)))
    const thresholdSec = 10 / pxPerSec
    const targets = [0, currentTime, ...project.markers.map((m) => m.time)]
    for (const tr of project.tracks) {
      for (const c of tr.clips) {
        if (c.id === ignoreClipId) continue
        targets.push(c.start, c.start + c.duration)
      }
    }
    for (const target of targets) {
      if (Math.abs(t - target) <= thresholdSec) return Math.max(0, Number(target.toFixed(3)))
    }
    return Math.max(0, Number(t.toFixed(3)))
  }

  const timeFromClientX = (clientX: number): number => {
    const el = scrollRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    const x = clientX - rect.left + el.scrollLeft
    return Math.max(0, Number((x / pxPerSec).toFixed(3)))
  }

  const handleTimelinePointerMove = (e: React.PointerEvent) => {
    if (longPressStartRef.current) {
      const dx = Math.abs(e.clientX - longPressStartRef.current.x)
      const dy = Math.abs(e.clientY - longPressStartRef.current.y)
      if (dx > 6 || dy > 6) clearLongPress()
    }
    const st = dragState.current
    if (!st) return
    if (st.mode === 'scrub') {
      onSeek(timeFromClientX(e.clientX))
      return
    }
    if (!st.clip) return
    const dt = (e.clientX - st.startX) / pxPerSec
    if (!st.recordedUndo && Math.abs(e.clientX - st.startX) >= 2) {
      st.recordedUndo = true
      onBeginUndoStep()
    }
    if (st.mode === 'move') {
      const nextStart = snapTime(Math.max(0, st.origStart + dt), st.clip.id)
      onMoveOrTrimClip(st.clip.id, nextStart, st.origDur)
    } else if (st.mode === 'trim-left') {
      const maxShift = st.origDur - 0.2
      const delta = Math.min(maxShift, Math.max(-st.origStart, dt))
      const nextStart = snapTime(st.origStart + delta, st.clip.id)
      const nextDur = Math.max(0.2, st.origStart + st.origDur - nextStart)
      onMoveOrTrimClip(st.clip.id, nextStart, Number(nextDur.toFixed(3)))
    } else if (st.mode === 'trim-right') {
      const rawEnd = Math.max(st.origStart + 0.2, st.origStart + st.origDur + dt)
      const snappedEnd = snapTime(rawEnd, st.clip.id)
      const nextDur = Math.max(0.2, snappedEnd - st.origStart)
      onMoveOrTrimClip(st.clip.id, st.origStart, Number(nextDur.toFixed(3)))
    }
  }

  const handleTimelinePointerUp = () => {
    clearLongPress()
    dragState.current = null
  }

  const handleFitToScreen = () => {
    const containerW = scrollRef.current?.clientWidth || 900
    const nextPx = Math.max(24, Math.min(180, Math.floor((containerW - 40) / Math.max(4, duration))))
    setPxPerSec(nextPx)
  }

  const tickInterval = pxPerSec >= 100 ? 0.5 : pxPerSec >= 45 ? 1 : 2
  const ticks: number[] = []
  for (let t = 0; t <= duration + 4; t += tickInterval) {
    ticks.push(Number(t.toFixed(2)))
  }

  const isCompoundSelected = Boolean(selectedClip?.compoundChildren?.length)

  return (
    <section
      className="flex-1 min-h-[175px] lg:flex-none lg:h-[268px] shrink-0 bg-[#18181c] border-t border-white/[0.08] flex flex-col select-none relative"
      onPointerMove={handleTimelinePointerMove}
      onPointerUp={handleTimelinePointerUp}
      onPointerCancel={handleTimelinePointerUp}
      onClick={() => {
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = false
          return
        }
        setContextMenu(null)
      }}
    >
      {/* Official CapCut Timeline Action Bar */}
      <div className="h-9 px-2 sm:px-2.5 border-b border-white/[0.08] bg-[#18181c] flex items-center justify-between gap-2 overflow-x-auto no-scrollbar flex-nowrap">
        <div className="flex items-center gap-0.5 shrink-0 flex-nowrap">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="cursor-pointer disabled:opacity-30 p-1.5 rounded hover:bg-[#222227] text-zinc-300"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            className="cursor-pointer disabled:opacity-30 p-1.5 rounded hover:bg-[#222227] text-zinc-300"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-white/10 mx-1" />

          <button
            onClick={onSplitClip}
            disabled={!selectedClipId}
            title="Split Clip at Playhead (Ctrl+B)"
            className="cursor-pointer disabled:opacity-35 px-2 py-1 rounded hover:bg-[#222227] text-[11px] text-zinc-200 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Scissors className="w-3.5 h-3.5 text-[#00E5FF]" /> Split
          </button>
          <button
            onClick={onDeleteLeft}
            disabled={!selectedClipId}
            title="Delete Left of Playhead"
            className="cursor-pointer disabled:opacity-35 p-1.5 rounded hover:bg-[#222227] text-zinc-300"
          >
            <ArrowLeftToLine className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onDeleteRight}
            disabled={!selectedClipId}
            title="Delete Right of Playhead"
            className="cursor-pointer disabled:opacity-35 p-1.5 rounded hover:bg-[#222227] text-zinc-300"
          >
            <ArrowRightToLine className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onDuplicateClip}
            disabled={!selectedClipId}
            title="Duplicate Clip (Ctrl+D)"
            className="cursor-pointer disabled:opacity-35 p-1.5 rounded hover:bg-[#222227] text-zinc-300"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onDeleteClip(false)}
            disabled={!selectedClipId}
            title="Delete Clip (Del)"
            className="cursor-pointer disabled:opacity-35 p-1.5 rounded hover:bg-rose-500/20 text-zinc-300 hover:text-rose-300"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onDeleteClip(true)}
            disabled={!selectedClipId}
            title="Ripple Delete (Close Gap)"
            className="cursor-pointer disabled:opacity-35 px-1.5 py-1 rounded hover:bg-rose-500/20 text-[11px] text-zinc-300 hover:text-rose-300"
          >
            Ripple
          </button>

          <div className="w-px h-4 bg-white/10 mx-1" />

          <button
            onClick={onFreezeFrame}
            disabled={!selectedClipId}
            title="Freeze Frame (F)"
            className="cursor-pointer disabled:opacity-35 px-1.5 py-1 rounded hover:bg-[#222227] text-[11px] text-zinc-200 flex items-center gap-1"
          >
            <Snowflake className="w-3.5 h-3.5 text-sky-300" /> Freeze
          </button>
          <button
            onClick={onReverseClip}
            disabled={!selectedClipId}
            title="Reverse Clip"
            className={`cursor-pointer disabled:opacity-35 p-1.5 rounded hover:bg-[#222227] ${
              selectedClip?.speed.reverse ? 'text-[#00E5FF]' : 'text-zinc-300'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onMirrorClip}
            disabled={!selectedClipId}
            title="Mirror Horizontal"
            className={`cursor-pointer disabled:opacity-35 p-1.5 rounded hover:bg-[#222227] ${
              selectedClip?.flipH ? 'text-[#00E5FF]' : 'text-zinc-300'
            }`}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onDetachAudio}
            disabled={!selectedClip || selectedClip.kind !== 'video'}
            title="Detach Audio from Video"
            className="cursor-pointer disabled:opacity-35 px-1.5 py-1 rounded hover:bg-[#222227] text-[11px] text-zinc-200 flex items-center gap-1"
          >
            <Unlink className="w-3.5 h-3.5 text-emerald-400" /> Detach Audio
          </button>
          <button
            onClick={onCompoundToggle}
            disabled={!selectedClipId && selectedClipIds.length === 0}
            title={isCompoundSelected ? 'Uncompound Clip' : 'Create Compound Clip'}
            className="cursor-pointer disabled:opacity-35 px-1.5 py-1 rounded hover:bg-[#222227] text-[11px] text-zinc-200 flex items-center gap-1"
          >
            {isCompoundSelected ? <Ungroup className="w-3.5 h-3.5 text-amber-300" /> : <Combine className="w-3.5 h-3.5 text-indigo-300" />}
            {isCompoundSelected ? 'Uncompound' : 'Compound'}
          </button>

          <div className="w-px h-4 bg-white/10 mx-1" />

          <button
            onClick={onAddAdjustmentLayer}
            title="Add Global Adjustment Layer"
            className="cursor-pointer px-2 py-1 rounded bg-[#222227] hover:bg-zinc-700 border border-white/[0.08] text-[11px] text-violet-300 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3 h-3" /> + Adjustment Layer
          </button>
          <button
            onClick={onDetectBeats}
            title="Detect Audio Beats"
            className="cursor-pointer px-1.5 py-1 rounded hover:bg-[#222227] text-[11px] text-[#00E5FF] flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Activity className="w-3.5 h-3.5" /> Beats
          </button>
          <button
            onClick={onAddMarker}
            title="Add Marker at Playhead (M)"
            className="cursor-pointer p-1.5 rounded hover:bg-[#222227] text-amber-400 shrink-0"
          >
            <Flag className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-nowrap">
          <div className="flex items-center gap-1 text-[11px] shrink-0">
            {(['overlay', 'text', 'audio'] as TrackType[]).map((tt) => (
              <button
                key={tt}
                onClick={() => onAddTrack(tt)}
                className="cursor-pointer px-1.5 py-0.5 rounded bg-[#222227] hover:bg-zinc-700 border border-white/[0.08] text-zinc-300 flex items-center gap-0.5 capitalize whitespace-nowrap shrink-0"
              >
                <Plus className="w-3 h-3 text-[#00E5FF]" /> {tt}
              </button>
            ))}
          </div>

          <button
            onClick={onToggleSnap}
            title="Toggle Snapping"
            className={`cursor-pointer px-2 py-1 rounded text-[11px] flex items-center gap-1 border ${
              snapEnabled
                ? 'bg-[#00C4CC]/15 border-[#00C4CC]/40 text-[#00E5FF]'
                : 'bg-[#222227] border-white/[0.08] text-zinc-400'
            }`}
          >
            <Magnet className="w-3 h-3" /> Snap
          </button>

          <button
            onClick={onToggleMagnet}
            title="Main Track Magnet"
            className={`cursor-pointer px-2 py-1 rounded text-[11px] flex items-center gap-1 border ${
              magnetEnabled
                ? 'bg-[#00C4CC]/15 border-[#00C4CC]/40 text-[#00E5FF]'
                : 'bg-[#222227] border-white/[0.08] text-zinc-400'
            }`}
          >
            <Layers className="w-3 h-3" /> Magnet
          </button>

          <div className="flex items-center gap-1 text-zinc-400">
            <ZoomOut className="w-3.5 h-3.5 cursor-pointer hover:text-white" onClick={() => setPxPerSec((z) => Math.max(24, z - 16))} />
            <input
              type="range"
              aria-label="Timeline Zoom"
              min={24}
              max={180}
              value={pxPerSec}
              onChange={(e) => setPxPerSec(Number(e.target.value))}
              className="w-16 accent-[#00E5FF] h-1 bg-[#222227] rounded cursor-pointer"
            />
            <ZoomIn className="w-3.5 h-3.5 cursor-pointer hover:text-white" onClick={() => setPxPerSec((z) => Math.min(180, z + 16))} />
            <button
              onClick={handleFitToScreen}
              title="Fit Timeline to Screen"
              className="cursor-pointer p-1 rounded hover:bg-[#222227] text-zinc-400 hover:text-white"
            >
              <Maximize className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Track Headers + Scrollable Lanes */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Track Headers */}
        <div className="w-24 sm:w-40 shrink-0 border-r border-white/[0.08] bg-[#18181c] flex flex-col overflow-hidden">
          <div className="h-6 border-b border-white/[0.08] px-1.5 sm:px-2 flex items-center text-[10px] font-semibold uppercase tracking-wider text-zinc-500 truncate">
            Tracks ({project.tracks.length})
          </div>
          <div
            ref={headersScrollRef}
            onScroll={(e) => {
              if (scrollRef.current && scrollRef.current.scrollTop !== e.currentTarget.scrollTop) {
                scrollRef.current.scrollTop = e.currentTarget.scrollTop
              }
            }}
            style={{ scrollbarWidth: 'none' }}
            className="flex-1 overflow-y-auto pb-1.5 [&::-webkit-scrollbar]:hidden"
          >
            {project.tracks.map((tr: Track) => (
              <div
                key={tr.id}
                className="h-10 border-b border-white/[0.05] px-1.5 sm:px-2 flex items-center justify-between gap-0.5 sm:gap-1 text-[10px] sm:text-[11px]"
              >
                <span className="truncate text-zinc-300 font-medium min-w-0">{tr.name}</span>
                <div className="flex items-center gap-0 sm:gap-0.5 shrink-0">
                  <button
                    onClick={() => onToggleTrackProp(tr.id, 'muted')}
                    title={tr.muted ? 'Unmute Track' : 'Mute Track'}
                    className="cursor-pointer p-0.5 sm:p-1 rounded hover:bg-white/10 text-zinc-400"
                  >
                    {tr.muted ? <VolumeX className="w-3 h-3 text-rose-400" /> : <Volume2 className="w-3 h-3" />}
                  </button>
                  {tr.type !== 'audio' && (
                    <button
                      onClick={() => onToggleTrackProp(tr.id, 'hidden')}
                      title={tr.hidden ? 'Show Track' : 'Hide Track'}
                      className="cursor-pointer p-0.5 sm:p-1 rounded hover:bg-white/10 text-zinc-400"
                    >
                      {tr.hidden ? <EyeOff className="w-3 h-3 text-amber-400" /> : <Eye className="w-3 h-3" />}
                    </button>
                  )}
                  <button
                    onClick={() => onToggleTrackProp(tr.id, 'locked')}
                    title={tr.locked ? 'Unlock Track' : 'Lock Track'}
                    className="cursor-pointer p-0.5 sm:p-1 rounded hover:bg-white/10 text-zinc-400"
                  >
                    {tr.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Scrollable Ruler + Lanes */}
        <div
          ref={scrollRef}
          onScroll={(e) => {
            if (headersScrollRef.current && headersScrollRef.current.scrollTop !== e.currentTarget.scrollTop) {
              headersScrollRef.current.scrollTop = e.currentTarget.scrollTop
            }
          }}
          className="flex-1 overflow-auto relative bg-[#111113]"
        >
          <div style={{ width: totalWidth }} className="relative min-h-full">
            {/* Ruler */}
            <div
              className="h-6 border-b border-white/[0.08] bg-[#18181c] sticky top-0 z-20 cursor-pointer touch-none"
              onPointerDown={(e) => {
                dragState.current = { mode: 'scrub', startX: e.clientX, origStart: 0, origDur: 0 }
                try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch {}
                onSeek(timeFromClientX(e.clientX))
              }}
            >
              {ticks.map((t) => (
                <div
                  key={t}
                  style={{ left: t * pxPerSec }}
                  className="absolute top-0 bottom-0 border-l border-white/15 pl-1 text-[10px] font-mono text-zinc-500 flex items-center"
                >
                  {t}s
                </div>
              ))}

              {/* Beat Markers */}
              {project.markers.map((mk) => (
                <button
                  key={mk.id}
                  onClick={(e) => {
                    e.stopPropagation()
                    onSeek(mk.time)
                  }}
                  title={`${mk.label} (${mk.time}s)`}
                  style={{ left: mk.time * pxPerSec - 5 }}
                  className="cursor-pointer absolute top-1 w-2.5 h-2.5 rotate-45 bg-[#00E5FF] border border-white z-30"
                />
              ))}
            </div>

            {/* Track Lanes */}
            {project.tracks.map((tr) => (
              <div
                key={tr.id}
                onClick={(e) => {
                  if (e.target === e.currentTarget) onSelectClip(null)
                }}
                className={`h-10 border-b border-white/[0.05] relative ${tr.locked ? 'opacity-60' : ''}`}
              >
                {tr.clips.map((clip) => {
                  const selected = clip.id === selectedClipId || selectedClipIds.includes(clip.id)
                  const left = clip.start * pxPerSec
                  const width = Math.max(24, clip.duration * pxPerSec)
                  return (
                    <div
                      key={clip.id}
                      style={{ left, width }}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        onSelectClip(clip.id)
                        setContextMenu({ x: e.clientX, y: e.clientY, clip })
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation()
                        onSelectClip(clip.id)
                        setContextMenu({ x: e.clientX, y: e.clientY, clip })
                      }}
                      onPointerDown={(e) => {
                        if (e.button === 2) return
                        e.stopPropagation()
                        onSelectClip(clip.id, e.shiftKey || e.ctrlKey || e.metaKey)
                        clearLongPress()
                        if (e.pointerType !== 'mouse') {
                          const cx = e.clientX
                          const cy = e.clientY
                          longPressStartRef.current = { x: cx, y: cy }
                          longPressTimerRef.current = setTimeout(() => {
                            dragState.current = null
                            suppressNextClickRef.current = true
                            setTimeout(() => {
                              suppressNextClickRef.current = false
                            }, 500)
                            setContextMenu({ x: cx, y: cy, clip })
                          }, 480)
                        }
                        if (tr.locked) return
                        try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch {}
                        dragState.current = {
                          mode: 'move',
                          clip,
                          startX: e.clientX,
                          origStart: clip.start,
                          origDur: clip.duration,
                        }
                      }}
                      className={`absolute top-1 bottom-1 rounded-md border px-3.5 sm:px-2 flex items-center overflow-hidden cursor-grab active:cursor-grabbing transition-shadow touch-none ${
                        TRACK_COLORS[tr.type]
                      } ${selected ? 'ring-2 ring-[#00E5FF] shadow-lg shadow-[#00C4CC]/25 z-10' : ''}`}
                    >
                      {/* Video Filmstrip */}
                      {(clip.kind === 'video' || clip.kind === 'image') && <VideoFilmstrip clip={clip} width={width} />}

                      {/* Real Audio Waveform Canvas */}
                      {clip.waveform && clip.waveform.length > 0 && (
                        <AudioWaveformCanvas waveform={clip.waveform} width={width} />
                      )}

                      {/* Left Trim Handle */}
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation()
                          clearLongPress()
                          onSelectClip(clip.id)
                          if (tr.locked) return
                          try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch {}
                          dragState.current = {
                            mode: 'trim-left',
                            clip,
                            startX: e.clientX,
                            origStart: clip.start,
                            origDur: clip.duration,
                          }
                        }}
                        className="absolute left-0 top-0 bottom-0 w-3 sm:w-1.5 cursor-ew-resize hover:bg-white/40 z-30 touch-none"
                      />

                      {/* Transition Badge */}
                      {clip.transitionIn && (
                        <span
                          title={`Transition: ${clip.transitionIn.name}`}
                          className="mr-1 px-1 py-0.2 rounded bg-black/60 text-[9px] text-[#00E5FF] border border-[#00E5FF]/40 relative z-10 shrink-0"
                        >
                          ◈
                        </span>
                      )}

                      <span className="text-[11px] font-medium truncate relative z-10 drop-shadow flex-1 min-w-0">
                        {clip.muted && clip.kind === 'video' ? '🔇 ' : ''}
                        {clip.name}
                      </span>

                      {selected && width >= 68 && (
                        <button
                          type="button"
                          aria-label="Clip Actions"
                          title="Clip Actions"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation()
                            const rect = e.currentTarget.getBoundingClientRect()
                            setContextMenu({ x: rect.left, y: rect.top, clip })
                          }}
                          className="lg:hidden relative z-10 ml-1 mr-1 p-0.5 rounded bg-black/60 text-[#00E5FF] hover:bg-black/80 shrink-0"
                        >
                          <MoreHorizontal className="w-3 h-3" />
                        </button>
                      )}

                      {/* Keyframe Diamonds */}
                      {clip.keyframes.map((kf) => (
                        <div
                          key={kf.id}
                          style={{ left: Math.max(4, Math.min(width - 8, (kf.time / Math.max(0.1, clip.duration)) * width)) }}
                          title={`Keyframe: ${kf.property} = ${kf.value}`}
                          className="absolute bottom-0.5 w-2 h-2 rotate-45 bg-[#00E5FF] border border-[#111113] pointer-events-none z-20"
                        />
                      ))}

                      {/* Right Trim Handle */}
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation()
                          clearLongPress()
                          onSelectClip(clip.id)
                          if (tr.locked) return
                          try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch {}
                          dragState.current = {
                            mode: 'trim-right',
                            clip,
                            startX: e.clientX,
                            origStart: clip.start,
                            origDur: clip.duration,
                          }
                        }}
                        className="absolute right-0 top-0 bottom-0 w-3 sm:w-1.5 cursor-ew-resize hover:bg-white/40 z-30 touch-none"
                      />
                    </div>
                  )
                })}
              </div>
            ))}

            {/* Playhead Needle */}
            <div
              style={{ left: currentTime * pxPerSec }}
              className="absolute top-0 bottom-0 w-0.5 bg-[#00E5FF] pointer-events-none z-30 shadow-[0_0_8px_rgba(0,229,255,0.85)]"
            >
              <div className="w-3 h-3 -ml-[5px] bg-[#00E5FF] rotate-45 rounded-xs" />
            </div>
          </div>
        </div>
      </div>

      {/* Right-Click Clip Context Menu */}
      {contextMenu && (
        <div
          style={{
            left: Math.max(8, Math.min(window.innerWidth - 188, contextMenu.x)),
            top: Math.max(12, Math.min(window.innerHeight - 250, contextMenu.y - 190)),
          }}
          className="fixed z-50 w-44 rounded-xl bg-[#18181c] border border-white/15 shadow-2xl p-1 text-xs"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => { setContextMenu(null); onSplitClip() }}
            className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2"
          >
            <Scissors className="w-3.5 h-3.5 text-[#00E5FF]" /> Split
          </button>
          <button
            onClick={() => { setContextMenu(null); onDuplicateClip() }}
            className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2"
          >
            <Copy className="w-3.5 h-3.5" /> Duplicate
          </button>
          {contextMenu.clip.kind === 'video' && (
            <button
              onClick={() => { setContextMenu(null); onDetachAudio() }}
              className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2"
            >
              <Unlink className="w-3.5 h-3.5 text-emerald-400" /> Detach Audio
            </button>
          )}
          <button
            onClick={() => { setContextMenu(null); onFreezeFrame() }}
            className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2"
          >
            <Snowflake className="w-3.5 h-3.5 text-sky-300" /> Freeze Frame
          </button>
          <button
            onClick={() => { setContextMenu(null); onReverseClip() }}
            className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reverse
          </button>
          <div className="my-1 border-t border-white/[0.08]" />
          <button
            onClick={() => { setContextMenu(null); onDeleteClip(false) }}
            className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-500/20 text-left text-rose-300 flex items-center gap-2"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
          <button
            onClick={() => { setContextMenu(null); onDeleteClip(true) }}
            className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-500/20 text-left text-rose-300 flex items-center gap-2"
          >
            <Trash2 className="w-3.5 h-3.5" /> Ripple Delete
          </button>
        </div>
      )}
    </section>
  )
}
