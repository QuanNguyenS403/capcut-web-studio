import React, { useEffect, useMemo, useRef, useState } from 'react'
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
  Pause,
  Play,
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
import type { CatalogEffect } from '../../engine/catalog'
import { getCommandTooltip } from '../../engine/commands'
import { resolveFastMediaSrc } from '../../engine/db'
import { findTrackJunctions } from '../../engine/projectUtils'
import type { Clip, Project, TimelineTransition, Track, TrackType, UiPreferences } from '../../types/editor'
import { formatShortTime, formatTimecode } from './PreviewCanvas'

interface TimelineProps {
  project: Project
  uiPrefs?: UiPreferences
  currentTime: number
  duration: number
  isPlaying?: boolean
  selectedClipId: string | null
  selectedClipIds: string[]
  canUndo: boolean
  canRedo: boolean
  snapEnabled: boolean
  magnetEnabled: boolean
  pxPerSec?: number
  draggingTransition?: CatalogEffect | null
  onChangePxPerSec?: (px: number) => void
  onTogglePlay?: () => void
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
  onMoveOrTrimClip: (clipId: string, nextStart: number, nextDuration: number, nextSourceStart?: number) => void
  onApplyTransitionAtJunction?: (trackId: string, leftClipId: string, rightClipId: string, transitionId: string, name: string) => void
  onUpdateJunctionTransition?: (id: string, patch: Partial<Pick<TimelineTransition, 'duration' | 'transitionId' | 'name'>>) => void
  onRemoveJunctionTransition?: (id: string) => void
  onOpenBarTool?: (toolId: string) => void
  onReplaceClipFile?: (clipId: string, file: File) => void
}

const CLIP_BAR_ITEMS: { id: string; label: string; videoOnly?: boolean; visualOnly?: boolean; audioCapableOnly?: boolean }[] = [
  { id: 'crop', label: 'Cắt khung', visualOnly: true },
  { id: 'duplicate', label: 'Nhân đôi' },
  { id: 'replace', label: 'Thay thế', visualOnly: true },
  { id: 'overlay', label: 'Lớp phủ', visualOnly: true },
  { id: 'adjust', label: 'Điều chỉnh', visualOnly: true },
  { id: 'filters', label: 'Bộ lọc', visualOnly: true },
  { id: 'retouch', label: 'Làm đẹp', visualOnly: true },
  { id: 'video-quality', label: 'Chất lượng video', visualOnly: true },
  { id: 'remove-bg', label: 'Xóa nền', visualOnly: true },
  { id: 'change-bg', label: 'Đổi nền', visualOnly: true },
  { id: 'ai-remove', label: 'Xóa vật thể AI', visualOnly: true },
  { id: 'ai-expand', label: 'Mở rộng AI', visualOnly: true },
  { id: 'ai-remix', label: 'AI Remix', visualOnly: true },
  { id: 'ai-extend', label: 'AI Extend', visualOnly: true },
  { id: 'eye-contact', label: 'Giao tiếp mắt', visualOnly: true },
  { id: 'relight', label: 'Chiếu sáng lại', visualOnly: true },
  { id: 'opacity', label: 'Độ mờ', visualOnly: true },
  { id: 'auto-reframe', label: 'Auto reframe', visualOnly: true },
  { id: 'stabilize', label: 'Ổn định', videoOnly: true },
  { id: 'camera-tracking', label: 'Camera tracking', videoOnly: true },
  { id: 'audio-generator', label: 'Tạo âm thanh' },
  { id: 'extract-audio', label: 'Tách âm thanh', videoOnly: true },
  { id: 'isolate-voice', label: 'Tách giọng nói', audioCapableOnly: true },
  { id: 'reduce-noise', label: 'Giảm nhiễu', audioCapableOnly: true },
  { id: 'audio-effects', label: 'Hiệu ứng giọng', audioCapableOnly: true },
  { id: 'enhance-voice', label: 'Tăng cường giọng', audioCapableOnly: true },
  { id: 'video-translator', label: 'Dịch video', audioCapableOnly: true },
  { id: 'freeze', label: 'Đóng băng', visualOnly: true },
  { id: 'reverse', label: 'Đảo ngược', videoOnly: true },
  { id: 'mask', label: 'Mặt nạ', visualOnly: true },
  { id: 'link', label: 'Liên kết' },
  { id: 'motion-blur', label: 'Motion blur', visualOnly: true },
  { id: 'lip-sync', label: 'Khớp khẩu hình', visualOnly: true },
  { id: 'mimic-motion', label: 'Bắt chước chuyển động', visualOnly: true },
  { id: 'change-expressions', label: 'Đổi biểu cảm', visualOnly: true },
  { id: 'transform', label: 'Biến đổi', visualOnly: true },
]

const TRACK_COLORS_DARK: Record<TrackType, string> = {
  video: 'bg-[#00C4CC]/20 border-[#00C4CC]/55 text-cyan-50',
  overlay: 'bg-indigo-500/20 border-indigo-400/50 text-indigo-100',
  adjustment: 'bg-violet-500/20 border-violet-400/50 text-violet-100',
  effect: 'bg-amber-500/20 border-amber-400/50 text-amber-100',
  text: 'bg-rose-500/20 border-rose-400/50 text-rose-100',
  sticker: 'bg-fuchsia-500/20 border-fuchsia-400/50 text-fuchsia-100',
  audio: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100',
}

const TRACK_COLORS_CAPCUT: Record<TrackType, string> = {
  video: 'bg-slate-800/90 border-slate-600/60 text-white',
  overlay: 'bg-indigo-600/85 border-indigo-400 text-white',
  adjustment: 'bg-violet-600/85 border-violet-400 text-white',
  effect: 'bg-amber-600/85 border-amber-400 text-white',
  text: 'bg-rose-600/85 border-rose-400 text-white',
  sticker: 'bg-fuchsia-600/85 border-fuchsia-400 text-white',
  audio: 'bg-emerald-600/85 border-emerald-400 text-white',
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
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)'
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
      className="absolute inset-x-1 bottom-0.5 h-[22px] w-[calc(100%-8px)] pointer-events-none opacity-80"
    />
  )
}

const filmstripCache = new Map<string, { frames: string[]; aspectRatio: number }>()

const VideoFilmstrip: React.FC<{ clip: Clip; width: number; isLegacy: boolean }> = ({ clip, width, isLegacy }) => {
  const fastSrc = clip.src ? resolveFastMediaSrc(clip.src) : ''
  const [strip, setStrip] = useState<{ frames: string[]; aspectRatio: number }>(
    () => (fastSrc ? filmstripCache.get(fastSrc) : undefined) || (clip.src ? filmstripCache.get(clip.src) : undefined) || { frames: [], aspectRatio: 1 }
  )

  useEffect(() => {
    if (clip.kind !== 'video' || !clip.src) return
    const cached = filmstripCache.get(fastSrc) || filmstripCache.get(clip.src)
    if (cached && cached.frames.length > 0) {
      setStrip(cached)
      return
    }
    let cancelled = false
    const video = document.createElement('video')
    video.src = fastSrc || clip.src
    if (!(fastSrc || clip.src).startsWith('blob:') && !(fastSrc || clip.src).startsWith('data:')) {
      video.crossOrigin = 'anonymous'
    }
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'

    const capture = async () => {
      if (cancelled || !video.videoWidth || !video.videoHeight) return
      const ar = video.videoWidth / Math.max(1, video.videoHeight)
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Math.max(1, clip.duration)
      const sampleStart = Math.min(Math.max(0, dur - 0.5), Math.max(0, clip.sourceStart || 0))
      const sampleSpan = Math.max(0.4, Math.min(dur - sampleStart, clip.duration || dur))
      const count = 8
      const canvas = document.createElement('canvas')
      const ch = 48
      const cw = Math.max(24, Math.min(96, Math.round(ch * ar)))
      canvas.width = cw
      canvas.height = ch
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const out: string[] = []
      for (let i = 0; i < count; i++) {
        if (cancelled) return
        const t = Math.min(dur - 0.05, Math.max(0, sampleStart + (i / count) * sampleSpan))
        await new Promise<void>((resolve) => {
          const done = () => {
            video.removeEventListener('seeked', done)
            resolve()
          }
          video.addEventListener('seeked', done, { once: true })
          setTimeout(done, 320)
          try { video.currentTime = t } catch { done() }
        })
        ctx.drawImage(video, 0, 0, cw, ch)
        try {
          out.push(canvas.toDataURL('image/jpeg', 0.55))
        } catch {
          break
        }
      }
      if (!cancelled && out.length > 0) {
        const entry = { frames: out, aspectRatio: ar }
        filmstripCache.set(fastSrc || clip.src!, entry)
        if (clip.src) filmstripCache.set(clip.src, entry)
        setStrip(entry)
      }
    }

    video.addEventListener('loadeddata', capture, { once: true })
    return () => {
      cancelled = true
      video.removeEventListener('loadeddata', capture)
      video.removeAttribute('src')
      video.load()
    }
  }, [clip.kind, clip.src, fastSrc])

  if (clip.kind === 'image' && clip.src) {
    const imgSrc = fastSrc || clip.src
    const tileW = 42
    const tiles = Math.max(1, Math.min(32, Math.ceil(width / tileW)))
    return (
      <div className={`absolute inset-0 flex flex-nowrap pointer-events-none overflow-hidden ${isLegacy ? 'opacity-35' : 'opacity-85'}`}>
        {Array.from({ length: tiles }).map((_, idx) => (
          <img key={idx} src={imgSrc} alt="" style={{ width: tileW }} className="h-full shrink-0 object-cover border-r border-black/20 last:border-r-0" />
        ))}
      </div>
    )
  }

  if (strip.frames.length > 0) {
    const tileW = Math.max(28, Math.min(68, Math.round(44 * Math.max(0.56, Math.min(1.78, strip.aspectRatio)))))
    const tileCount = Math.max(1, Math.min(36, Math.ceil(width / tileW)))
    return (
      <div className={`absolute inset-0 flex flex-nowrap pointer-events-none overflow-hidden ${isLegacy ? 'opacity-45' : 'opacity-85'}`}>
        {Array.from({ length: tileCount }).map((_, idx) => {
          const frameIdx = Math.min(strip.frames.length - 1, Math.floor((idx / tileCount) * strip.frames.length))
          return (
            <img
              key={idx}
              src={strip.frames[frameIdx]}
              alt=""
              style={{ width: tileW }}
              className="h-full shrink-0 object-cover border-r border-black/20 last:border-r-0"
            />
          )
        })}
      </div>
    )
  }
  return null
}

function formatRulerTick(sec: number): string {
  const mins = Math.floor(sec / 60)
  const secs = Math.floor(sec % 60)
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export const Timeline: React.FC<TimelineProps> = ({
  project,
  uiPrefs,
  currentTime,
  duration,
  isPlaying = false,
  selectedClipId,
  selectedClipIds,
  canUndo,
  canRedo,
  snapEnabled,
  magnetEnabled,
  pxPerSec: controlledPxPerSec,
  draggingTransition,
  onChangePxPerSec,
  onTogglePlay,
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
  onApplyTransitionAtJunction,
  onUpdateJunctionTransition,
  onRemoveJunctionTransition,
  onOpenBarTool,
  onReplaceClipFile,
}) => {
  const isLegacy = uiPrefs?.uiMode === 'legacy'
  const [internalPxPerSec, setInternalPxPerSec] = useState(63)
  const pxPerSec = controlledPxPerSec ?? internalPxPerSec
  const setPxPerSec = (nextOrUpdater: number | ((prev: number) => number)) => {
    const val = typeof nextOrUpdater === 'function' ? nextOrUpdater(pxPerSec) : nextOrUpdater
    setInternalPxPerSec(val)
    onChangePxPerSec?.(val)
  }

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; clip: Clip } | null>(null)
  const [moreActionsOpen, setMoreActionsOpen] = useState(false)
  const [addTrackOpen, setAddTrackOpen] = useState(false)
  const [activeJunction, setActiveJunction] = useState<TimelineTransition | null>(null)
  const [hoverJunctionKey, setHoverJunctionKey] = useState<string | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const headersScrollRef = useRef<HTMLDivElement>(null)
  const clipBarRef = useRef<HTMLDivElement>(null)
  const barDragRef = useRef<{ startX: number; origScroll: number; moved: boolean } | null>(null)
  const suppressBarClickRef = useRef(false)
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null)
  const suppressNextClickRef = useRef(false)
  const dragState = useRef<{
    mode: 'move' | 'trim-left' | 'trim-right' | 'scrub'
    clip?: Clip
    startX: number
    origStart: number
    origDur: number
    origSourceStart: number
    isTouch?: boolean
    activated?: boolean
    recordedUndo?: boolean
  } | null>(null)

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
    longPressStartRef.current = null
  }

  const isTouchPointerEvent = (pointerType?: string) =>
    pointerType === 'touch' ||
    pointerType === 'pen' ||
    (pointerType !== 'mouse' && typeof window !== 'undefined' && window.innerWidth < 768)

  const selectedClip = project.tracks.flatMap((t) => t.clips).find((c) => c.id === selectedClipId) || null
  const selectedMedia = selectedClip?.mediaId ? project.media.find((m) => m.id === selectedClip.mediaId) : undefined
  const canDetachSelectedAudio = Boolean(
    selectedClip &&
      selectedClip.kind === 'video' &&
      selectedMedia?.hasAudio !== false &&
      !selectedClip.muted
  )

  const displayDuration = Math.max(duration, 10)
  const totalWidth = Math.max(820, Math.ceil((displayDuration + 4) * pxPerSec))

  const visibleTracks = useMemo(() => {
    if (isLegacy) return project.tracks
    const populated = project.tracks.filter((tr) => tr.clips.length > 0)
    if (populated.length > 0) return populated
    const firstVideo = project.tracks.find((tr) => tr.type === 'video') || project.tracks[0]
    return firstVideo ? [firstVideo] : []
  }, [isLegacy, project.tracks])

  const allJunctions = useMemo(() => findTrackJunctions(project), [project])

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
    const moveThreshold = st.isTouch ? 6 : 3
    if (!st.activated) {
      if (Math.abs(e.clientX - st.startX) < moveThreshold) return
      st.activated = true
    }
    const dt = (e.clientX - st.startX) / pxPerSec
    if (!st.recordedUndo) {
      st.recordedUndo = true
      onBeginUndoStep()
    }
    const rate = Math.max(0.1, st.clip.speed?.rate || 1)
    const hasVerifiedSrcBound =
      (st.clip.kind === 'video' || st.clip.kind === 'audio') &&
      st.clip.durationVerified !== false &&
      typeof st.clip.sourceDuration === 'number' &&
      st.clip.sourceDuration > 0
    const maxSrcDur = hasVerifiedSrcBound
      ? Math.max(st.clip.sourceDuration!, st.origSourceStart + st.origDur * rate)
      : Number.POSITIVE_INFINITY

    if (st.mode === 'move') {
      const nextStart = snapTime(Math.max(0, st.origStart + dt), st.clip.id)
      onMoveOrTrimClip(st.clip.id, nextStart, st.origDur)
    } else if (st.mode === 'trim-left') {
      const maxShift = st.origDur - 0.2
      const minDeltaFromSource = hasVerifiedSrcBound ? -st.origSourceStart / rate : -st.origStart
      const delta = Math.min(maxShift, Math.max(Math.max(-st.origStart, minDeltaFromSource), dt))
      const nextStart = snapTime(st.origStart + delta, st.clip.id)
      const appliedShift = nextStart - st.origStart
      const nextDur = Math.max(0.2, st.origStart + st.origDur - nextStart)
      const nextSourceStart = Math.max(0, Number((st.origSourceStart + appliedShift * rate).toFixed(3)))
      onMoveOrTrimClip(st.clip.id, nextStart, Number(nextDur.toFixed(3)), nextSourceStart)
    } else if (st.mode === 'trim-right') {
      const maxDurAllowed = hasVerifiedSrcBound
        ? Math.max(0.2, (maxSrcDur - st.origSourceStart) / rate)
        : Number.POSITIVE_INFINITY
      const rawEnd = Math.max(st.origStart + 0.2, st.origStart + st.origDur + dt)
      const snappedEnd = snapTime(rawEnd, st.clip.id)
      const nextDur = Math.min(maxDurAllowed, Math.max(0.2, snappedEnd - st.origStart))
      onMoveOrTrimClip(st.clip.id, st.origStart, Number(nextDur.toFixed(3)))
    }
  }

  const handleTimelinePointerUp = () => {
    clearLongPress()
    dragState.current = null
  }

  const handleFitToScreen = () => {
    const containerW = scrollRef.current?.clientWidth || 900
    const nextPx = Math.max(1, Math.min(180, Math.floor((containerW - 40) / Math.max(4, duration || 8))))
    setPxPerSec(nextPx)
  }

  // Section 2.1: Calculate ruler step dynamically by zoom (supports both short clips and 10+ min videos)
  const tickInterval = isLegacy
    ? pxPerSec >= 100 ? 0.5 : pxPerSec >= 45 ? 1 : pxPerSec >= 18 ? 2 : pxPerSec >= 6 ? 10 : 30
    : pxPerSec >= 120 ? 1 : pxPerSec >= 55 ? 3 : pxPerSec >= 32 ? 5 : pxPerSec >= 14 ? 10 : pxPerSec >= 6 ? 30 : pxPerSec >= 2 ? 60 : 120
  const ticks: number[] = []
  for (let t = 0; t <= displayDuration + 4; t += tickInterval) {
    ticks.push(Number(t.toFixed(2)))
  }

  const isCompoundSelected = Boolean(selectedClip?.compoundChildren?.length)
  const colorMap = isLegacy ? TRACK_COLORS_DARK : TRACK_COLORS_CAPCUT

  const renderContextMenu = () =>
    contextMenu && (
      <div
        style={{
          left: Math.max(8, Math.min(window.innerWidth - 196, contextMenu.x)),
          top: Math.max(12, Math.min(window.innerHeight - 260, contextMenu.y - 190)),
          ...(isLegacy
            ? {}
            : {
                backgroundColor: 'var(--cc-surface-elevated)',
                borderColor: 'var(--cc-border)',
                color: 'var(--cc-text-primary)',
              }),
        }}
        className={`fixed z-50 w-48 rounded-xl border shadow-2xl p-1 text-xs ${
          isLegacy ? 'bg-[#18181c] border-white/15 text-zinc-200' : ''
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <button onClick={() => { setContextMenu(null); onSplitClip() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
          <Scissors className="w-3.5 h-3.5 text-[#00C4CC]" /> {isLegacy ? 'Split' : 'Tách'}
        </button>
        <button onClick={() => { setContextMenu(null); onDuplicateClip() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
          <Copy className="w-3.5 h-3.5" /> {isLegacy ? 'Duplicate' : 'Nhân đôi'}
        </button>
        {contextMenu.clip.kind === 'video' && (
          <button
            disabled={!canDetachSelectedAudio}
            onClick={() => { setContextMenu(null); onDetachAudio() }}
            className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2"
          >
            <Unlink className="w-3.5 h-3.5 text-emerald-500" /> {isLegacy ? 'Detach Audio' : 'Tách âm thanh'}
          </button>
        )}
        <button onClick={() => { setContextMenu(null); onFreezeFrame() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
          <Snowflake className="w-3.5 h-3.5 text-sky-400" /> {isLegacy ? 'Freeze Frame' : 'Đóng băng khung'}
        </button>
        <button onClick={() => { setContextMenu(null); onReverseClip() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
          <RotateCcw className="w-3.5 h-3.5" /> {isLegacy ? 'Reverse' : 'Đảo ngược'}
        </button>
        <div className="my-1 border-t" style={{ borderColor: isLegacy ? 'rgba(255,255,255,0.08)' : 'var(--cc-border)' }} />
        <button onClick={() => { setContextMenu(null); onDeleteClip(false) }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-500/15 text-left text-rose-500 flex items-center gap-2">
          <Trash2 className="w-3.5 h-3.5" /> {isLegacy ? 'Delete' : 'Xóa'}
        </button>
        <button onClick={() => { setContextMenu(null); onDeleteClip(true) }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-500/15 text-left text-rose-500 flex items-center gap-2">
          <Trash2 className="w-3.5 h-3.5" /> {isLegacy ? 'Ripple Delete' : 'Xóa khép khoảng'}
        </button>
      </div>
    )

  if (isLegacy) {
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
        <div className="h-9 px-2 sm:px-2.5 border-b border-white/[0.08] bg-[#18181c] flex items-center justify-between gap-2 overflow-x-auto no-scrollbar flex-nowrap">
          <div className="flex items-center gap-0.5 shrink-0 flex-nowrap">
            <button onClick={onUndo} disabled={!canUndo} aria-label="Undo" className="cursor-pointer disabled:opacity-30 p-1.5 rounded hover:bg-[#222227] text-zinc-300"><Undo2 className="w-3.5 h-3.5" /></button>
            <button onClick={onRedo} disabled={!canRedo} aria-label="Redo" className="cursor-pointer disabled:opacity-30 p-1.5 rounded hover:bg-[#222227] text-zinc-300"><Redo2 className="w-3.5 h-3.5" /></button>
            <div className="w-px h-4 bg-white/10 mx-1" />
            <button onClick={onSplitClip} disabled={!selectedClipId} className="cursor-pointer disabled:opacity-35 px-2 py-1 rounded hover:bg-[#222227] text-[11px] text-zinc-200 flex items-center gap-1 whitespace-nowrap"><Scissors className="w-3.5 h-3.5 text-[#00E5FF]" /> Split</button>
            <button onClick={onDeleteLeft} disabled={!selectedClipId} className="cursor-pointer disabled:opacity-35 p-1.5 rounded hover:bg-[#222227] text-zinc-300"><ArrowLeftToLine className="w-3.5 h-3.5" /></button>
            <button onClick={onDeleteRight} disabled={!selectedClipId} className="cursor-pointer disabled:opacity-35 p-1.5 rounded hover:bg-[#222227] text-zinc-300"><ArrowRightToLine className="w-3.5 h-3.5" /></button>
            <button onClick={onDuplicateClip} disabled={!selectedClipId} className="cursor-pointer disabled:opacity-35 p-1.5 rounded hover:bg-[#222227] text-zinc-300"><Copy className="w-3.5 h-3.5" /></button>
            <button onClick={() => onDeleteClip(false)} disabled={!selectedClipId} className="cursor-pointer disabled:opacity-35 p-1.5 rounded hover:bg-rose-500/20 text-zinc-300"><Trash2 className="w-3.5 h-3.5" /></button>
            <button onClick={() => onDeleteClip(true)} disabled={!selectedClipId} className="cursor-pointer disabled:opacity-35 px-1.5 py-1 rounded hover:bg-rose-500/20 text-[11px] text-zinc-300">Ripple</button>
            <button onClick={onFreezeFrame} disabled={!selectedClipId} className="cursor-pointer disabled:opacity-35 px-1.5 py-1 rounded hover:bg-[#222227] text-[11px] text-zinc-200 flex items-center gap-1"><Snowflake className="w-3.5 h-3.5 text-sky-300" /> Freeze</button>
            <button onClick={onDetachAudio} disabled={!selectedClip || selectedClip.kind !== 'video'} className="cursor-pointer disabled:opacity-35 px-1.5 py-1 rounded hover:bg-[#222227] text-[11px] text-zinc-200 flex items-center gap-1"><Unlink className="w-3.5 h-3.5 text-emerald-400" /> Detach Audio</button>
            <button onClick={onCompoundToggle} disabled={!selectedClipId && selectedClipIds.length === 0} className="cursor-pointer disabled:opacity-35 px-1.5 py-1 rounded hover:bg-[#222227] text-[11px] text-zinc-200 flex items-center gap-1">
              {isCompoundSelected ? <Ungroup className="w-3.5 h-3.5 text-amber-300" /> : <Combine className="w-3.5 h-3.5 text-indigo-300" />}
              {isCompoundSelected ? 'Uncompound' : 'Compound'}
            </button>
            <button onClick={onAddAdjustmentLayer} className="cursor-pointer px-2 py-1 rounded bg-[#222227] border border-white/[0.08] text-[11px] text-violet-300 flex items-center gap-1 whitespace-nowrap"><SlidersHorizontal className="w-3 h-3" /> + Adjustment Layer</button>
            <button onClick={onDetectBeats} className="cursor-pointer px-1.5 py-1 rounded hover:bg-[#222227] text-[11px] text-[#00E5FF] flex items-center gap-1"><Activity className="w-3.5 h-3.5" /> Beats</button>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button onClick={onToggleSnap} className={`cursor-pointer px-2 py-1 rounded text-[11px] flex items-center gap-1 border ${snapEnabled ? 'bg-[#00C4CC]/15 border-[#00C4CC]/40 text-[#00E5FF]' : 'bg-[#222227] border-white/[0.08] text-zinc-400'}`}><Magnet className="w-3 h-3" /> Snap</button>
            <button onClick={onToggleMagnet} className={`cursor-pointer px-2 py-1 rounded text-[11px] flex items-center gap-1 border ${magnetEnabled ? 'bg-[#00C4CC]/15 border-[#00C4CC]/40 text-[#00E5FF]' : 'bg-[#222227] border-white/[0.08] text-zinc-400'}`}><Layers className="w-3 h-3" /> Magnet</button>
            <input type="range" aria-label="Timeline Zoom" min={1} max={180} value={pxPerSec} onChange={(e) => setPxPerSec(Number(e.target.value))} className="w-16 accent-[#00E5FF] h-1 bg-[#222227] rounded cursor-pointer" />
          </div>
        </div>
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div className="w-24 sm:w-40 shrink-0 border-r border-white/[0.08] bg-[#18181c] flex flex-col overflow-hidden">
            <div className="h-6 border-b border-white/[0.08] px-2 flex items-center text-[10px] font-semibold text-zinc-500">Tracks ({project.tracks.length})</div>
            <div ref={headersScrollRef} className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden">
              {project.tracks.map((tr) => (
                <div key={tr.id} className="h-10 border-b border-white/[0.05] px-2 flex items-center justify-between text-[11px]">
                  <span className="truncate text-zinc-300">{tr.name}</span>
                </div>
              ))}
            </div>
          </div>
          <div ref={scrollRef} className="flex-1 overflow-auto relative bg-[#111113]">
            <div style={{ width: totalWidth }} className="relative min-h-full">
              <div className="h-6 border-b border-white/[0.08] bg-[#18181c] sticky top-0 z-20">
                {ticks.map((t) => (
                  <div key={t} style={{ left: t * pxPerSec }} className="absolute top-0 bottom-0 border-l border-white/15 pl-1 text-[10px] font-mono text-zinc-500 flex items-center">{t}s</div>
                ))}
              </div>
              {project.tracks.map((tr) => (
                <div key={tr.id} className="h-10 border-b border-white/[0.05] relative">
                  {tr.clips.map((clip) => (
                    <div
                      key={clip.id}
                      style={{ left: clip.start * pxPerSec, width: Math.max(24, clip.duration * pxPerSec) }}
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        onSelectClip(clip.id)
                        if (e.pointerType !== 'mouse') {
                          const cx = e.clientX; const cy = e.clientY
                          longPressTimerRef.current = setTimeout(() => { suppressNextClickRef.current = true; setContextMenu({ x: cx, y: cy, clip }) }, 480)
                        }
                      }}
                      className={`absolute top-1 bottom-1 rounded-md border px-2 flex items-center overflow-hidden ${colorMap[tr.type]}`}
                    >
                      <span className="text-[11px] truncate">{clip.name}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
        {renderContextMenu()}
      </section>
    )
  }

  // ==================== TARGET CAPCUT WEB TRANSPORT + CONTENT-DRIVEN TIMELINE ====================
  const showClipBar = Boolean(selectedClip && onOpenBarTool)
  const timelineHeight = Math.min(showClipBar ? 260 : 228, Math.max(152, 49 + (showClipBar ? 32 : 0) + 26 + visibleTracks.length * 52 + 12))

  return (
    <section
      aria-label="Timeline dựng video"
      style={{
        height: `${timelineHeight}px`,
        backgroundColor: 'var(--cc-surface)',
        borderColor: 'var(--cc-border)',
        color: 'var(--cc-text-primary)',
      }}
      className="shrink-0 border-t flex flex-col select-none relative z-20"
      onPointerMove={handleTimelinePointerMove}
      onPointerUp={handleTimelinePointerUp}
      onPointerCancel={handleTimelinePointerUp}
      onClick={() => {
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = false
          return
        }
        setContextMenu(null)
        setMoreActionsOpen(false)
        setAddTrackOpen(false)
        setActiveJunction(null)
      }}
    >
      {/* Row 3: Transport & Selection Action Bar (h-[49px], Section 2.1, G06, G08) */}
      <div
        style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}
        className="h-[49px] shrink-0 px-2 sm:px-3 border-b flex items-center justify-between gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar"
      >
        {/* Left: Contextual Selection Commands (G08) */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          <button
            type="button"
            onClick={onSplitClip}
            disabled={!selectedClipId}
            title={getCommandTooltip('split', 'vi')}
            aria-label="Tách"
            className="cursor-pointer disabled:opacity-35 px-2 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-xs font-medium flex items-center gap-1 whitespace-nowrap"
          >
            <Scissors className="w-3.5 h-3.5 text-[#00C4CC]" />
            <span className="hidden sm:inline">Tách</span>
          </button>

          <button
            type="button"
            onClick={onDeleteLeft}
            disabled={!selectedClipId}
            title="Xóa bên trái đầu phát"
            aria-label="Xóa bên trái"
            className="hidden sm:inline-flex cursor-pointer disabled:opacity-35 p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
          >
            <ArrowLeftToLine className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDeleteRight}
            disabled={!selectedClipId}
            title="Xóa bên phải đầu phát"
            aria-label="Xóa bên phải"
            className="hidden sm:inline-flex cursor-pointer disabled:opacity-35 p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
          >
            <ArrowRightToLine className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onDeleteClip(false)}
            disabled={!selectedClipId}
            title={getCommandTooltip('delete', 'vi')}
            aria-label="Xóa"
            className="cursor-pointer disabled:opacity-35 p-1.5 rounded-lg hover:bg-rose-500/15 hover:text-rose-500"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          {/* Overflow Clip Actions (...) */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setMoreActionsOpen((o) => !o)}
              aria-label="Lệnh clip nâng cao"
              title="Thêm lệnh chỉnh sửa clip"
              className="cursor-pointer p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {moreActionsOpen && (
              <div
                style={{
                  backgroundColor: 'var(--cc-surface-elevated)',
                  borderColor: 'var(--cc-border)',
                  color: 'var(--cc-text-primary)',
                }}
                className="fixed sm:absolute left-2 sm:left-0 bottom-52 sm:bottom-full mb-1.5 w-56 rounded-xl border shadow-2xl p-1.5 text-xs z-50"
              >
                <button disabled={!selectedClipId} onClick={() => { setMoreActionsOpen(false); onDeleteLeft() }} className="sm:hidden cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <ArrowLeftToLine className="w-3.5 h-3.5" /> Xóa bên trái đầu phát
                </button>
                <button disabled={!selectedClipId} onClick={() => { setMoreActionsOpen(false); onDeleteRight() }} className="sm:hidden cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <ArrowRightToLine className="w-3.5 h-3.5" /> Xóa bên phải đầu phát
                </button>
                <button disabled={!selectedClipId} onClick={() => { setMoreActionsOpen(false); onDuplicateClip() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <Copy className="w-3.5 h-3.5" /> Nhân đôi
                </button>
                <button disabled={!selectedClipId} onClick={() => { setMoreActionsOpen(false); onDeleteClip(true) }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-500/15 text-left text-rose-500 flex items-center gap-2">
                  <Trash2 className="w-3.5 h-3.5" /> Xóa khép khoảng trống
                </button>
                <button disabled={!selectedClipId} onClick={() => { setMoreActionsOpen(false); onFreezeFrame() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <Snowflake className="w-3.5 h-3.5 text-sky-500" /> Đóng băng khung hình
                </button>
                <button disabled={!selectedClipId} onClick={() => { setMoreActionsOpen(false); onReverseClip() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <RotateCcw className="w-3.5 h-3.5" /> Đảo ngược
                </button>
                <button disabled={!selectedClipId} onClick={() => { setMoreActionsOpen(false); onMirrorClip() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <FlipHorizontal2 className="w-3.5 h-3.5" /> Lật ngang
                </button>
                <button disabled={!canDetachSelectedAudio} onClick={() => { setMoreActionsOpen(false); onDetachAudio() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <Unlink className="w-3.5 h-3.5 text-emerald-500" /> Tách âm thanh
                </button>
                <button disabled={!selectedClipId && selectedClipIds.length === 0} onClick={() => { setMoreActionsOpen(false); onCompoundToggle() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  {isCompoundSelected ? <Ungroup className="w-3.5 h-3.5 text-amber-500" /> : <Combine className="w-3.5 h-3.5 text-indigo-500" />}
                  {isCompoundSelected ? 'Rã nhóm clip' : 'Gộp nhóm clip'}
                </button>
                <div className="my-1 border-t" style={{ borderColor: 'var(--cc-border)' }} />
                <button onClick={() => { setMoreActionsOpen(false); onAddAdjustmentLayer() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-violet-500" /> Thêm lớp điều chỉnh
                </button>
                <button onClick={() => { setMoreActionsOpen(false); onDetectBeats() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <Activity className="w-3.5 h-3.5 text-[#00C4CC]" /> Tự động đánh nhịp
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Center: Compact Play/Pause + Timecode (00:00:00 | 00:05:00, Section 4.3 & G06) */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {onTogglePlay && (
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
              title={getCommandTooltip('play-pause', 'vi')}
              className="cursor-pointer w-7 h-7 rounded-full bg-[#090C14] dark:bg-white text-white dark:text-[#090C14] flex items-center justify-center hover:opacity-90 transition-opacity"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
            </button>
          )}
          <div
            className="font-mono tabular-nums text-[11px] sm:text-[12px] font-medium whitespace-nowrap"
            title={`Chi tiết: ${formatTimecode(currentTime, project.fps)} / ${formatTimecode(duration, project.fps)}`}
          >
            <span>{formatShortTime(currentTime)}</span>
            <span className="mx-1 sm:mx-1.5 opacity-40">|</span>
            <span className="opacity-65">{formatShortTime(duration)}</span>
          </div>
        </div>

        {/* Right: Timeline Controls (Snap, Magnet, Marker, Add Track, Zoom) */}
        <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onAddMarker}
            title={getCommandTooltip('marker', 'vi')}
            aria-label="Thêm dấu mốc"
            className="hidden sm:inline-flex cursor-pointer p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-amber-500"
          >
            <Flag className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleSnap}
            title={getCommandTooltip('snap', 'vi')}
            aria-label="Hít điểm"
            style={{
              backgroundColor: snapEnabled ? 'rgba(0,196,204,0.14)' : 'var(--cc-surface-muted)',
              borderColor: snapEnabled ? 'var(--cc-accent)' : 'var(--cc-border)',
            }}
            className={`cursor-pointer px-1.5 sm:px-2 py-1 rounded-lg text-[11px] font-medium border flex items-center gap-1 ${
              snapEnabled ? 'text-[#00A8B0]' : 'opacity-70'
            }`}
          >
            <Magnet className="w-3 h-3" />
            <span className="hidden md:inline">Hít</span>
          </button>

          <button
            type="button"
            onClick={onToggleMagnet}
            title={getCommandTooltip('magnet', 'vi')}
            aria-label="Tự động khép"
            style={{
              backgroundColor: magnetEnabled ? 'rgba(0,196,204,0.14)' : 'var(--cc-surface-muted)',
              borderColor: magnetEnabled ? 'var(--cc-accent)' : 'var(--cc-border)',
            }}
            className={`hidden sm:flex cursor-pointer px-2 py-1 rounded-lg text-[11px] font-medium border items-center gap-1 ${
              magnetEnabled ? 'text-[#00A8B0]' : 'opacity-70'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span className="hidden md:inline">Khép</span>
          </button>

          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setAddTrackOpen((o) => !o)}
              title="Thêm hàng mới"
              aria-label="Thêm hàng"
              style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
              className="hidden md:flex cursor-pointer px-2 py-1 rounded-lg border text-[11px] font-medium items-center gap-1"
            >
              <Plus className="w-3 h-3 text-[#00C4CC]" /> Hàng
            </button>
            {addTrackOpen && (
              <div
                style={{ backgroundColor: 'var(--cc-surface-elevated)', borderColor: 'var(--cc-border)' }}
                className="absolute right-0 bottom-full mb-1.5 w-40 rounded-xl border shadow-xl p-1 text-xs z-50"
              >
                {([
                  ['overlay', 'Lớp phủ / PIP'],
                  ['text', 'Văn bản'],
                  ['audio', 'Âm thanh'],
                  ['adjustment', 'Điều chỉnh'],
                ] as [TrackType, string][]).map(([tt, label]) => (
                  <button
                    key={tt}
                    type="button"
                    onClick={() => {
                      setAddTrackOpen(false)
                      onAddTrack(tt)
                    }}
                    className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left"
                  >
                    + {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 pl-0.5 sm:pl-1">
            <button type="button" aria-label="Thu nhỏ timeline" onClick={() => setPxPerSec((z) => Math.max(1, z - 14))} className="cursor-pointer p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 opacity-75">
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              aria-label="Thu phóng timeline"
              min={1}
              max={180}
              value={pxPerSec}
              onChange={(e) => setPxPerSec(Number(e.target.value))}
              className="hidden sm:block w-14 sm:w-20 accent-[#00C4CC] h-1 rounded cursor-pointer"
            />
            <button type="button" aria-label="Phóng to timeline" onClick={() => setPxPerSec((z) => Math.min(180, z + 14))} className="cursor-pointer p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 opacity-75">
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={handleFitToScreen} title="Vừa màn hình" aria-label="Vừa màn hình" className="cursor-pointer p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 opacity-75">
              <Maximize className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Row 3b: Scrollable Clip Edit Bar (parity with official CapCut Edit bar) */}
      {showClipBar && selectedClip && (
        <div
          ref={clipBarRef}
          role="toolbar"
          aria-label="Thanh hiệu ứng clip"
          style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}
          onWheel={(e) => {
            if (clipBarRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              clipBarRef.current.scrollLeft += e.deltaY
            }
          }}
          onPointerDown={(e) => {
            if (!clipBarRef.current) return
            barDragRef.current = { startX: e.clientX, origScroll: clipBarRef.current.scrollLeft, moved: false }
          }}
          onPointerMove={(e) => {
            const b = barDragRef.current
            if (!b || !clipBarRef.current) return
            const dx = e.clientX - b.startX
            if (Math.abs(dx) > 6) {
              b.moved = true
              clipBarRef.current.scrollLeft = b.origScroll - dx
            }
          }}
          onPointerUp={() => {
            if (barDragRef.current?.moved) {
              suppressBarClickRef.current = true
              setTimeout(() => { suppressBarClickRef.current = false }, 50)
            }
            barDragRef.current = null
          }}
          onPointerCancel={() => { barDragRef.current = null }}
          onClickCapture={(e) => {
            if (suppressBarClickRef.current) {
              e.stopPropagation()
              e.preventDefault()
              suppressBarClickRef.current = false
            }
          }}
          className="h-[32px] shrink-0 px-2.5 border-b flex items-center gap-1 overflow-x-auto no-scrollbar touch-pan-x"
        >
          {CLIP_BAR_ITEMS.filter((item) => {
            const isVisual = selectedClip.kind === 'video' || selectedClip.kind === 'image' || selectedClip.kind === 'sticker' || selectedClip.kind === 'color'
            const isAudioCapable = selectedClip.kind === 'video' || selectedClip.kind === 'audio'
            if (item.videoOnly && selectedClip.kind !== 'video') return false
            if (item.visualOnly && !isVisual) return false
            if (item.audioCapableOnly && !isAudioCapable) return false
            return true
          }).map((item) => {
            if (item.id === 'replace' && onReplaceClipFile) {
              return (
                <label
                  key={item.id}
                  style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}
                  className="cursor-pointer shrink-0 px-2 py-0.5 rounded-md border text-[10px] font-medium whitespace-nowrap hover:border-[#00C4CC]"
                >
                  {item.label}
                  <input
                    type="file"
                    accept="video/*,image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) onReplaceClipFile(selectedClip.id, f)
                      e.target.value = ''
                    }}
                  />
                </label>
              )
            }
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onOpenBarTool?.(item.id)}
                style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}
                className="cursor-pointer shrink-0 px-2 py-0.5 rounded-md border text-[10px] font-medium whitespace-nowrap hover:border-[#00C4CC] hover:text-[#00A8B0] transition-colors"
              >
                {item.label}
              </button>
            )
          })}
        </div>
      )}

      {/* Row 4: Content-Driven Track Rows (Section 2.1, G07) */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Track Headers (w-[84px] sm:w-[110px], Section 2.1) */}
        <div
          style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}
          className="w-[84px] sm:w-[110px] shrink-0 border-r flex flex-col overflow-hidden"
        >
          <div
            style={{ borderColor: 'var(--cc-border)' }}
            className="h-[26px] border-b px-2 flex items-center text-[10px] font-semibold opacity-55 shrink-0"
          >
            Lớp ({visibleTracks.length})
          </div>
          <div
            ref={headersScrollRef}
            onScroll={(e) => {
              if (scrollRef.current && scrollRef.current.scrollTop !== e.currentTarget.scrollTop) {
                scrollRef.current.scrollTop = e.currentTarget.scrollTop
              }
            }}
            style={{ scrollbarWidth: 'none' }}
            className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden"
          >
            {visibleTracks.map((tr: Track) => (
              <div
                key={tr.id}
                style={{ borderColor: 'var(--cc-border)' }}
                className="h-[52px] border-b px-1.5 flex flex-col justify-center gap-0.5 text-[10px]"
              >
                <span className="truncate font-semibold opacity-80">{tr.name}</span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => onToggleTrackProp(tr.id, 'muted')}
                    title={tr.muted ? 'Bật tiếng hàng' : 'Tắt tiếng hàng'}
                    aria-label={tr.muted ? 'Bật tiếng hàng' : 'Tắt tiếng hàng'}
                    className="cursor-pointer p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    {tr.muted ? <VolumeX className="w-3.5 h-3.5 text-rose-500" /> : <Volume2 className="w-3.5 h-3.5 opacity-70" />}
                  </button>
                  {tr.type !== 'audio' && (
                    <button
                      type="button"
                      onClick={() => onToggleTrackProp(tr.id, 'hidden')}
                      title={tr.hidden ? 'Hiện hàng' : 'Ẩn hàng'}
                      aria-label={tr.hidden ? 'Hiện hàng' : 'Ẩn hàng'}
                      className="cursor-pointer p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      {tr.hidden ? <EyeOff className="w-3.5 h-3.5 text-amber-500" /> : <Eye className="w-3.5 h-3.5 opacity-70" />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onToggleTrackProp(tr.id, 'locked')}
                    title={tr.locked ? 'Mở khóa hàng' : 'Khóa hàng'}
                    aria-label={tr.locked ? 'Mở khóa hàng' : 'Khóa hàng'}
                    className="cursor-pointer p-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    {tr.locked ? <Lock className="w-3.5 h-3.5 text-amber-500" /> : <Unlock className="w-3.5 h-3.5 opacity-70" />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Scrollable Ruler + Lanes (Shift + Wheel for horizontal scroll, Section 5) */}
        <div
          ref={scrollRef}
          onScroll={(e) => {
            if (headersScrollRef.current && headersScrollRef.current.scrollTop !== e.currentTarget.scrollTop) {
              headersScrollRef.current.scrollTop = e.currentTarget.scrollTop
            }
          }}
          onWheel={(e) => {
            if (e.shiftKey && scrollRef.current) {
              e.preventDefault()
              scrollRef.current.scrollLeft += e.deltaY
            }
          }}
          style={{ backgroundColor: 'var(--cc-track-bg)' }}
          className="flex-1 overflow-auto relative"
        >
          <div style={{ width: totalWidth }} className="relative min-h-full">
            {/* Fixed Top Time Ruler */}
            <div
              style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}
              className="h-[26px] border-b sticky top-0 z-20 cursor-pointer touch-none"
              onPointerDown={(e) => {
                dragState.current = { mode: 'scrub', startX: e.clientX, origStart: 0, origDur: 0, origSourceStart: 0 }
                try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch {}
                onSeek(timeFromClientX(e.clientX))
              }}
            >
              {ticks.map((t) => (
                <div
                  key={t}
                  style={{ left: t * pxPerSec, borderColor: 'var(--cc-border)' }}
                  className="absolute top-0 bottom-0 border-l pl-1 text-[10px] font-mono opacity-65 flex items-center"
                >
                  {formatRulerTick(t)}
                </div>
              ))}

              {/* Beat Markers */}
              {project.markers.map((mk) => (
                <button
                  key={mk.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onSeek(mk.time)
                  }}
                  title={`${mk.label} (${mk.time}s)`}
                  style={{ left: mk.time * pxPerSec - 5 }}
                  className="cursor-pointer absolute top-1.5 w-2.5 h-2.5 rotate-45 bg-[#00C4CC] border border-white z-30"
                />
              ))}
            </div>

            {/* Track Lanes */}
            {visibleTracks.map((tr) => {
              const trackJunctions = allJunctions.filter((j) => j.trackId === tr.id)
              return (
                <div
                  key={tr.id}
                  onClick={(e) => {
                    if (e.target === e.currentTarget) onSelectClip(null)
                  }}
                  style={{ borderColor: 'var(--cc-border)' }}
                  className={`h-[52px] border-b relative ${tr.locked ? 'opacity-60' : ''}`}
                >
                  {tr.clips.length === 0 && (
                    <div className="h-full flex items-center px-3 text-[11px] opacity-45 pointer-events-none">
                      Kéo phương tiện hoặc bấm + để thêm vào timeline
                    </div>
                  )}

                  {tr.clips.map((clip) => {
                    const selected = clip.id === selectedClipId || selectedClipIds.includes(clip.id)
                    const left = clip.start * pxPerSec
                    const width = Math.max(24, clip.duration * pxPerSec)
                    return (
                      <div
                        key={clip.id}
                        title={`${clip.name} (${clip.duration.toFixed(2)}s)`}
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
                          const isTouchPointer = isTouchPointerEvent(e.pointerType)
                          if (e.pointerType !== 'mouse') {
                            const cx = e.clientX
                            const cy = e.clientY
                            longPressStartRef.current = { x: cx, y: cy }
                            longPressTimerRef.current = setTimeout(() => {
                              dragState.current = null
                              suppressNextClickRef.current = true
                              setTimeout(() => { suppressNextClickRef.current = false }, 500)
                              setContextMenu({ x: cx, y: cy, clip })
                            }, 480)
                          }
                          // On touchscreens (and unselected mobile clips), keep horizontal swipes free to scroll timeline instead of unintentionally moving/cutting clips
                          if (tr.locked || isTouchPointer || (!selected && typeof window !== 'undefined' && window.innerWidth < 768)) return
                          try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch {}
                          dragState.current = {
                            mode: 'move',
                            clip,
                            startX: e.clientX,
                            origStart: clip.start,
                            origDur: clip.duration,
                            origSourceStart: clip.sourceStart || 0,
                            isTouch: false,
                            activated: false,
                          }
                        }}
                        className={`absolute top-1 bottom-1 rounded-[6px] border flex items-center overflow-hidden cursor-grab active:cursor-grabbing touch-pan-x touch-pan-y ${
                          colorMap[tr.type]
                        } ${selected ? 'ring-2 ring-[#00C4CC] shadow-md z-10' : ''}`}
                      >
                        {(clip.kind === 'video' || clip.kind === 'image') && (
                          <VideoFilmstrip clip={clip} width={width} isLegacy={false} />
                        )}
                        {clip.waveform && clip.waveform.length > 0 && (
                          <AudioWaveformCanvas waveform={clip.waveform} width={width} />
                        )}

                        {/* Left Trim Handle (only active when clip is selected so swipes never trim unintentionally) */}
                        <div
                          aria-label="Kéo mép trái"
                          onPointerDown={(e) => {
                            if (!selected) return
                            const isTouchPointer = isTouchPointerEvent(e.pointerType)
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
                              origSourceStart: clip.sourceStart || 0,
                              isTouch: isTouchPointer,
                              activated: false,
                            }
                          }}
                          className={`absolute left-0 top-0 bottom-0 cursor-ew-resize z-30 flex items-center justify-center transition-colors ${
                            selected
                              ? 'w-3.5 sm:w-3 bg-[#00C4CC]/90 hover:bg-[#00E5FF] touch-none'
                              : 'w-2.5 hover:bg-white/35 touch-pan-x'
                          }`}
                        >
                          {selected && <span className="w-[2px] h-4 rounded-full bg-white shadow-sm pointer-events-none" />}
                        </div>

                        {/* Compact non-obstructive clip label pill */}
                        <span className={`relative z-10 px-1.5 py-0.5 rounded bg-black/55 text-[10px] font-medium text-white truncate max-w-[calc(100%-32px)] pointer-events-none ${selected ? 'mx-4' : 'mx-1.5'}`}>
                          {clip.muted && clip.kind === 'video' ? '🔇 ' : ''}
                          {clip.name}
                        </span>

                        {clip.keyframes.map((kf) => (
                          <div
                            key={kf.id}
                            style={{ left: Math.max(4, Math.min(width - 8, (kf.time / Math.max(0.1, clip.duration)) * width)) }}
                            title={`Keyframe: ${kf.property} = ${kf.value}`}
                            className="absolute bottom-0.5 w-2 h-2 rotate-45 bg-[#00E5FF] border border-black pointer-events-none z-20"
                          />
                        ))}

                        {/* Right Trim Handle */}
                        <div
                          aria-label="Kéo mép phải"
                          onPointerDown={(e) => {
                            if (!selected) return
                            const isTouchPointer = isTouchPointerEvent(e.pointerType)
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
                              origSourceStart: clip.sourceStart || 0,
                              isTouch: isTouchPointer,
                              activated: false,
                            }
                          }}
                          className={`absolute right-0 top-0 bottom-0 cursor-ew-resize z-30 flex items-center justify-center transition-colors ${
                            selected
                              ? 'w-3.5 sm:w-3 bg-[#00C4CC]/90 hover:bg-[#00E5FF] touch-none'
                              : 'w-2.5 hover:bg-white/35 touch-pan-x'
                          }`}
                        >
                          {selected && <span className="w-[2px] h-4 rounded-full bg-white shadow-sm pointer-events-none" />}
                        </div>
                      </div>
                    )
                  })}

                  {/* Junction Transition Badges & Drop Targets (Section 4.4) */}
                  {trackJunctions.map((j) => {
                    const key = `${j.leftClip.id}_${j.rightClip.id}`
                    const xPos = j.boundaryTime * pxPerSec
                    const hasTrans = Boolean(j.transition)
                    const isHover = hoverJunctionKey === key
                    const showSlot = hasTrans || Boolean(draggingTransition) || isHover
                    if (!showSlot) return null
                    return (
                      <div
                        key={key}
                        style={{ left: xPos - 14 }}
                        onDragOver={(e) => {
                          if (tr.locked) return
                          if (e.dataTransfer.types.includes('application/x-capcut-transition') || draggingTransition) {
                            e.preventDefault()
                            e.dataTransfer.dropEffect = 'copy'
                            setHoverJunctionKey(key)
                          }
                        }}
                        onDragLeave={() => setHoverJunctionKey(null)}
                        onDrop={(e) => {
                          e.preventDefault()
                          setHoverJunctionKey(null)
                          if (tr.locked) return
                          try {
                            const raw = e.dataTransfer.getData('application/x-capcut-transition')
                            const parsed = raw ? JSON.parse(raw) : draggingTransition
                            if (parsed?.id) {
                              onApplyTransitionAtJunction?.(tr.id, j.leftClip.id, j.rightClip.id, parsed.id, parsed.name)
                            }
                          } catch {}
                        }}
                        onClick={(e) => {
                          e.stopPropagation()
                          if (j.transition) {
                            setActiveJunction(j.transition)
                          } else if (draggingTransition && !tr.locked) {
                            onApplyTransitionAtJunction?.(tr.id, j.leftClip.id, j.rightClip.id, draggingTransition.id, draggingTransition.name)
                          }
                        }}
                        title={j.transition ? `Chuyển tiếp: ${j.transition.name} (${j.transition.duration}s)` : 'Thả chuyển tiếp vào đây'}
                        className={`cursor-pointer absolute top-1/2 -translate-y-1/2 w-7 h-7 rounded-md flex items-center justify-center z-30 transition-all ${
                          hasTrans
                            ? 'bg-white text-[#090C14] border-2 border-[#00C4CC] shadow-md'
                            : isHover
                              ? 'bg-[#00C4CC] text-white scale-110 shadow-lg ring-2 ring-white'
                              : 'bg-[#00C4CC]/25 border border-dashed border-[#00C4CC] text-[#00C4CC]'
                        }`}
                      >
                        <span className="text-[11px] font-bold">◈</span>
                      </div>
                    )
                  })}
                </div>
              )
            })}

            {/* Playhead Needle + Grabbable CapCut Handle */}
            <div
              style={{ left: currentTime * pxPerSec }}
              className="absolute top-0 bottom-0 w-0.5 bg-[#00C4CC] pointer-events-none z-30"
            >
              <div
                aria-label="Đầu phát"
                onPointerDown={(e) => {
                  e.stopPropagation()
                  dragState.current = { mode: 'scrub', startX: e.clientX, origStart: 0, origDur: 0, origSourceStart: 0 }
                  try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch {}
                  onSeek(timeFromClientX(e.clientX))
                }}
                className="pointer-events-auto touch-none cursor-ew-resize w-5 h-6 -ml-[9px] flex items-start justify-center pt-0.5"
              >
                <div className="w-3 h-3 bg-[#00C4CC] border border-white rounded-sm rotate-45 shadow" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Junction Transition Editor Popover (Section 4.4) */}
      {activeJunction && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            backgroundColor: 'var(--cc-surface-elevated)',
            borderColor: 'var(--cc-border)',
            color: 'var(--cc-text-primary)',
          }}
          className="fixed bottom-48 left-1/2 -translate-x-1/2 z-50 w-64 rounded-xl border shadow-2xl p-3 space-y-2.5 text-xs"
        >
          <div className="flex items-center justify-between">
            <span className="font-bold">Chuyển tiếp: {activeJunction.name}</span>
            <button type="button" onClick={() => setActiveJunction(null)} className="cursor-pointer opacity-60 hover:opacity-100">✕</button>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span>Thời lượng</span>
              <span className="font-mono">{activeJunction.duration}s</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={2.0}
              step={0.1}
              value={activeJunction.duration}
              onChange={(e) => {
                const dur = Number(e.target.value)
                setActiveJunction({ ...activeJunction, duration: dur })
                onUpdateJunctionTransition?.(activeJunction.id, { duration: dur })
              }}
              className="w-full accent-[#00C4CC] h-1.5"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              onRemoveJunctionTransition?.(activeJunction.id)
              setActiveJunction(null)
            }}
            className="cursor-pointer w-full py-1.5 rounded-lg bg-rose-500/15 text-rose-500 font-semibold hover:bg-rose-500/25"
          >
            Gỡ chuyển tiếp
          </button>
        </div>
      )}

      {renderContextMenu()}
    </section>
  )
}
