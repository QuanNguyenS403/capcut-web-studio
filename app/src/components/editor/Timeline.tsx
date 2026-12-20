import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  ArrowLeftToLine,
  ArrowRightToLine,
  ChevronDown,
  CircleMinus,
  CirclePlus,
  Combine,
  Copy,
  Download,
  Eye,
  EyeOff,
  Flag,
  FlipHorizontal2,
  Layers,
  Lock,
  Magnet,
  Maximize,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  Snowflake,
  SquarePen,
  Trash2,
  Undo2,
  Ungroup,
  Unlock,
  Unlink,
  Volume2,
  VolumeX,
} from 'lucide-react'
import type { CatalogEffect } from '../../engine/catalog'
import { getCommandTooltip } from '../../engine/commands'
import { resolveFastMediaSrc } from '../../engine/db'
import { findTrackJunctions } from '../../engine/projectUtils'
import type { Clip, Project, TimelineTransition, Track, TrackType, UiPreferences } from '../../types/editor'
import { formatShortTime, formatTimecode } from './PreviewCanvas'

/* ---- Custom crisp monochrome CapCut Web toolbar icons ---- */
const CapCutSplitIcon: React.FC<{ className?: string }> = ({ className = 'w-[15px] h-[15px]' }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M5 4h2v12H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" />
    <path d="M15 4h-2v12h2a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1Z" />
    <line x1="10" y1="2.5" x2="10" y2="17.5" />
  </svg>
)

const CapCutReverseIcon: React.FC<{ className?: string }> = ({ className = 'w-[15px] h-[15px]' }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M3.5 10a6.5 6.5 0 1 0 1.9-4.6L3.5 7.2" />
    <path d="M3.5 3.5v3.7h3.7" />
    <polygon points="9,7.5 13,10 9,12.5" fill="currentColor" stroke="none" />
  </svg>
)

const CapCutCropIcon: React.FC<{ className?: string }> = ({ className = 'w-[15px] h-[15px]' }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M6 2.5v11.5h11.5" />
    <path d="M2.5 6H14v11.5" />
    <line x1="6" y1="14" x2="16" y2="4" strokeDasharray="1.8 2" />
  </svg>
)

const CapCutMirrorIcon: React.FC<{ className?: string }> = ({ className = 'w-[15px] h-[15px]' }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <polygon points="8,5 3.2,14.5 8,14.5" />
    <polygon points="12,5 16.8,14.5 12,14.5" />
    <line x1="10" y1="3" x2="10" y2="17" />
  </svg>
)

const CapCutFreezeIcon: React.FC<{ className?: string }> = ({ className = 'w-[15px] h-[15px]' }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <rect x="7.5" y="4" width="5" height="12" rx="1.2" />
    <line x1="4" y1="5" x2="4" y2="15" />
    <line x1="16" y1="5" x2="16" y2="15" />
  </svg>
)

const CapCutTranscriptCutIcon: React.FC<{ className?: string }> = ({ className = 'w-[15px] h-[15px]' }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <line x1="3" y1="5.5" x2="15" y2="5.5" />
    <line x1="3" y1="10" x2="9" y2="10" />
    <line x1="3" y1="14.5" x2="9" y2="14.5" />
    <circle cx="12.5" cy="11.5" r="1.4" />
    <circle cx="12.5" cy="15.5" r="1.4" />
    <line x1="13.6" y1="12.2" x2="17" y2="15" />
    <line x1="13.6" y1="14.8" x2="17" y2="12" />
  </svg>
)

const CapCutSmartSplitIcon: React.FC<{ className?: string }> = ({ className = 'w-[15px] h-[15px]' }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M5.5 4v12" />
    <path d="M10.5 4v12" />
    <path d="M14.5 7.5 15.2 9.8 17.5 10.5 15.2 11.2 14.5 13.5 13.8 11.2 11.5 10.5 13.8 9.8Z" fill="currentColor" stroke="none" />
  </svg>
)

const CapCutSnapIcon: React.FC<{ className?: string }> = ({ className = 'w-[15px] h-[15px]' }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <line x1="10" y1="3" x2="10" y2="17" />
    <path d="M3.5 10h4M5.8 7.8 7.8 10l-2 2.2" />
    <path d="M16.5 10h-4M14.2 7.8 12.2 10l2 2.2" />
  </svg>
)

const CapCutFitTimelineIcon: React.FC<{ className?: string }> = ({ className = 'w-[15px] h-[15px]' }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M4 7.5V4h3.5M12.5 4H16v3.5M16 12.5V16h-3.5M7.5 16H4v-3.5" />
    <line x1="7" y1="10" x2="13" y2="10" />
  </svg>
)

const CapCutCollapseIcon: React.FC<{ collapsed?: boolean; className?: string }> = ({ collapsed, className = 'w-[15px] h-[15px]' }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <rect x="3" y="3.5" width="14" height="10" rx="2" />
    <path d={collapsed ? 'M7.5 17 10 14.5 12.5 17' : 'M7.5 15 10 17.5 12.5 15'} />
  </svg>
)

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
  onRotateClip?: () => void
  onCaptureCover?: () => void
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
    const tiles = Math.max(1, Math.min(48, Math.ceil(width / tileW)))
    return (
      <div className={`absolute inset-0 flex flex-nowrap pointer-events-none overflow-hidden transition-opacity duration-200 ${isLegacy ? 'opacity-35' : 'opacity-95'}`}>
        {Array.from({ length: tiles }).map((_, idx) => (
          <img key={idx} src={imgSrc} alt="" style={{ width: tileW }} className="h-full shrink-0 object-cover" />
        ))}
      </div>
    )
  }

  if (strip.frames.length > 0) {
    const tileW = Math.max(28, Math.min(64, Math.round(44 * Math.max(0.56, Math.min(1.78, strip.aspectRatio)))))
    const tileCount = Math.max(1, Math.min(48, Math.ceil(width / tileW)))
    return (
      <div className={`absolute inset-0 flex flex-nowrap pointer-events-none overflow-hidden transition-opacity duration-200 ${isLegacy ? 'opacity-45' : 'opacity-95'}`}>
        {Array.from({ length: tileCount }).map((_, idx) => {
          const frameIdx = Math.min(strip.frames.length - 1, Math.floor((idx / tileCount) * strip.frames.length))
          return (
            <img
              key={idx}
              src={strip.frames[frameIdx]}
              alt=""
              style={{ width: tileW }}
              className="h-full shrink-0 object-cover"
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
  onRotateClip,
  onCaptureCover,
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
  const [collapsed, setCollapsed] = useState(false)
  const [snapLineTime, setSnapLineTime] = useState<number | null>(null)
  const [dragHud, setDragHud] = useState<{ clipId: string; text: string } | null>(null)
  const [activeJunction, setActiveJunction] = useState<TimelineTransition | null>(null)
  const [hoverJunctionKey, setHoverJunctionKey] = useState<string | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const headersScrollRef = useRef<HTMLDivElement>(null)

  // Keep playhead comfortably in view while playing smoothly
  useEffect(() => {
    if (!isPlaying || isLegacy) return
    const el = scrollRef.current
    if (!el || !el.clientWidth) return
    const px = currentTime * pxPerSec
    const rightBound = el.scrollLeft + el.clientWidth * 0.88
    const leftBound = el.scrollLeft + 24
    if (px > rightBound) {
      el.scrollLeft = Math.max(0, px - el.clientWidth * 0.25)
    } else if (px < leftBound && el.scrollLeft > 0) {
      el.scrollLeft = Math.max(0, px - 24)
    }
  }, [currentTime, isPlaying, isLegacy, pxPerSec])

  const zoomTimelineAnchored = (nextPxRaw: number, clientX?: number) => {
    const nextPx = Math.max(2, Math.min(220, Math.round(nextPxRaw)))
    if (nextPx === pxPerSec) return
    const el = scrollRef.current
    if (el && el.clientWidth > 0) {
      const rect = el.getBoundingClientRect()
      const anchorOffsetX = clientX !== undefined ? clientX - rect.left : Math.max(0, Math.min(el.clientWidth, currentTime * pxPerSec - el.scrollLeft))
      const anchorTime = (el.scrollLeft + anchorOffsetX) / Math.max(1, pxPerSec)
      setPxPerSec(nextPx)
      requestAnimationFrame(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollLeft = Math.max(0, anchorTime * nextPx - anchorOffsetX)
        }
      })
    } else {
      setPxPerSec(nextPx)
    }
  }
  const clipBarRef = useRef<HTMLDivElement>(null)
  const barDragRef = useRef<{ startX: number; origScroll: number; moved: boolean } | null>(null)
  const suppressBarClickRef = useRef(false)
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null)
  const pendingTapClipRef = useRef<{ id: string; x: number; y: number; additive: boolean } | null>(null)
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

  const snapTimeWithInfo = (t: number, ignoreClipId?: string): { value: number; snappedTo: number | null } => {
    if (!snapEnabled) return { value: Math.max(0, Number(t.toFixed(3))), snappedTo: null }
    const thresholdSec = 10 / pxPerSec
    const targets = [0, currentTime, ...project.markers.map((m) => m.time)]
    for (const tr of project.tracks) {
      for (const c of tr.clips) {
        if (c.id === ignoreClipId) continue
        targets.push(c.start, c.start + c.duration)
      }
    }
    for (const target of targets) {
      if (Math.abs(t - target) <= thresholdSec) {
        const clamped = Math.max(0, Number(target.toFixed(3)))
        return { value: clamped, snappedTo: clamped }
      }
    }
    return { value: Math.max(0, Number(t.toFixed(3))), snappedTo: null }
  }

  const timeFromClientX = (clientX: number): number => {
    const el = scrollRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    const x = clientX - rect.left + el.scrollLeft
    return Math.max(0, Number((x / pxPerSec).toFixed(3)))
  }

  const handleTimelinePointerMove = (e: React.PointerEvent) => {
    if (longPressStartRef.current && Number.isFinite(e.clientX)) {
      const dx = Math.abs(e.clientX - longPressStartRef.current.x)
      const dy = Math.abs(e.clientY - longPressStartRef.current.y)
      if (dx > 6 || dy > 6) clearLongPress()
    }
    if (pendingTapClipRef.current && Number.isFinite(e.clientX)) {
      const dx = Math.abs(e.clientX - pendingTapClipRef.current.x)
      const dy = Math.abs(e.clientY - pendingTapClipRef.current.y)
      if (dx > 6 || dy > 6) pendingTapClipRef.current = null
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
      const res = snapTimeWithInfo(Math.max(0, st.origStart + dt), st.clip.id)
      setSnapLineTime(res.snappedTo)
      setDragHud({ clipId: st.clip.id, text: formatShortTime(res.value) })
      onMoveOrTrimClip(st.clip.id, res.value, st.origDur)
    } else if (st.mode === 'trim-left') {
      const maxShift = st.origDur - 0.2
      const minDeltaFromSource = hasVerifiedSrcBound ? -st.origSourceStart / rate : -st.origStart
      const delta = Math.min(maxShift, Math.max(Math.max(-st.origStart, minDeltaFromSource), dt))
      const res = snapTimeWithInfo(st.origStart + delta, st.clip.id)
      const appliedShift = res.value - st.origStart
      const nextDur = Math.max(0.2, st.origStart + st.origDur - res.value)
      const nextSourceStart = Math.max(0, Number((st.origSourceStart + appliedShift * rate).toFixed(3)))
      setSnapLineTime(res.snappedTo)
      setDragHud({ clipId: st.clip.id, text: formatShortTime(nextDur) })
      onMoveOrTrimClip(st.clip.id, res.value, Number(nextDur.toFixed(3)), nextSourceStart)
    } else if (st.mode === 'trim-right') {
      const maxDurAllowed = hasVerifiedSrcBound
        ? Math.max(0.2, (maxSrcDur - st.origSourceStart) / rate)
        : Number.POSITIVE_INFINITY
      const rawEnd = Math.max(st.origStart + 0.2, st.origStart + st.origDur + dt)
      const res = snapTimeWithInfo(rawEnd, st.clip.id)
      const nextDur = Math.min(maxDurAllowed, Math.max(0.2, res.value - st.origStart))
      setSnapLineTime(res.snappedTo)
      setDragHud({ clipId: st.clip.id, text: formatShortTime(nextDur) })
      onMoveOrTrimClip(st.clip.id, st.origStart, Number(nextDur.toFixed(3)))
    }
  }

  const handleTimelinePointerUp = () => {
    clearLongPress()
    if (pendingTapClipRef.current) {
      const tap = pendingTapClipRef.current
      pendingTapClipRef.current = null
      onSelectClip(tap.id, tap.additive)
    }
    dragState.current = null
    setSnapLineTime(null)
    setDragHud(null)
  }

  const handleFitToScreen = () => {
    const containerW = scrollRef.current?.clientWidth || 900
    const nextPx = Math.max(2, Math.min(220, Math.floor((containerW - 48) / Math.max(4, duration || 8))))
    setPxPerSec(nextPx)
  }

  // Ruler major intervals with 5 clean minor subdivisions (matching official CapCut Web spacing)
  const tickInterval = isLegacy
    ? pxPerSec >= 100 ? 0.5 : pxPerSec >= 45 ? 1 : pxPerSec >= 18 ? 2 : pxPerSec >= 6 ? 10 : 30
    : pxPerSec >= 140 ? 2 : pxPerSec >= 65 ? 5 : pxPerSec >= 24 ? 10 : pxPerSec >= 8 ? 30 : pxPerSec >= 3 ? 60 : 120
  const minorInterval = tickInterval / 5
  const ticks: { t: number; major: boolean }[] = []
  for (let i = 0; ; i++) {
    const t = Number((i * minorInterval).toFixed(3))
    if (t > displayDuration + tickInterval) break
    ticks.push({ t, major: i % 5 === 0 })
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
                {ticks.filter((tk) => tk.major).map(({ t }) => (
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
  const showClipBar = Boolean(selectedClip && onOpenBarTool && !collapsed)
  const trackRowCount = Math.max(1, visibleTracks.length)
  const expandedHeight = Math.min(272, Math.max(154, 44 + (showClipBar ? 30 : 0) + 26 + trackRowCount * 56 + 18))
  const timelineHeight = collapsed ? 45 : expandedHeight

  return (
    <section
      aria-label="Timeline dựng video"
      style={{
        height: `${timelineHeight}px`,
        backgroundColor: 'var(--cc-timeline-bg)',
        borderColor: 'var(--cc-border)',
        color: 'var(--cc-text-primary)',
      }}
      className="shrink-0 border-t flex flex-col select-none relative z-20 transition-[height] duration-200 ease-out"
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
      {/* Row 3: Official CapCut Web Monochrome Transport & Quick-Action Bar */}
      <div
        style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}
        className="h-[44px] shrink-0 px-1.5 sm:px-3.5 border-b flex md:grid md:grid-cols-[1fr_auto_1fr] items-center justify-between gap-0.5 sm:gap-2 overflow-x-auto no-scrollbar"
      >
        {/* Left: 9 Official Monochrome Action Icons (3 compact essentials on <640px, all 9 on desktop) */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0 justify-self-start">
          <button
            type="button"
            onClick={onSplitClip}
            disabled={!selectedClip}
            title={getCommandTooltip('split', 'vi')}
            aria-label="Tách"
            className="cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed w-6.5 h-6.5 sm:w-7 sm:h-7 rounded-md hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center transition-colors"
          >
            <CapCutSplitIcon />
          </button>

          <button
            type="button"
            onClick={() => onDeleteClip(false)}
            disabled={!selectedClip}
            title={getCommandTooltip('delete', 'vi')}
            aria-label="Xóa"
            className="cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed w-6.5 h-6.5 sm:w-7 sm:h-7 rounded-md hover:bg-rose-500/10 hover:text-rose-500 flex items-center justify-center transition-colors"
          >
            <Trash2 className="w-[15px] h-[15px] stroke-[1.75]" />
          </button>

          <button
            type="button"
            onClick={onReverseClip}
            disabled={!selectedClip}
            title="Đảo ngược"
            aria-label="Đảo ngược"
            className="hidden sm:flex cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed w-7 h-7 rounded-md hover:bg-black/5 dark:hover:bg-white/10 items-center justify-center transition-colors"
          >
            <CapCutReverseIcon />
          </button>

          <button
            type="button"
            onClick={() => onOpenBarTool?.('crop')}
            disabled={!selectedClip}
            title="Cắt khung (Crop)"
            aria-label="Cắt khung nhanh"
            className="hidden sm:flex cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed w-7 h-7 rounded-md hover:bg-black/5 dark:hover:bg-white/10 items-center justify-center transition-colors"
          >
            <CapCutCropIcon />
          </button>

          <button
            type="button"
            onClick={onMirrorClip}
            disabled={!selectedClip}
            title="Lật ngang"
            aria-label="Lật ngang clip"
            className="hidden sm:flex cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed w-7 h-7 rounded-md hover:bg-black/5 dark:hover:bg-white/10 items-center justify-center transition-colors"
          >
            <CapCutMirrorIcon />
          </button>

          <button
            type="button"
            onClick={onFreezeFrame}
            disabled={!selectedClip}
            title="Đóng băng khung hình"
            aria-label="Đóng băng khung hình"
            className="hidden sm:flex cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed w-7 h-7 rounded-md hover:bg-black/5 dark:hover:bg-white/10 items-center justify-center transition-colors"
          >
            <CapCutFreezeIcon />
          </button>

          <button
            type="button"
            onClick={onDetectBeats}
            title="Tự động đánh nhịp / Cắt thông minh"
            aria-label="Tự động đánh nhịp"
            className="hidden sm:flex cursor-pointer w-7 h-7 rounded-md hover:bg-black/5 dark:hover:bg-white/10 items-center justify-center transition-colors"
          >
            <CapCutTranscriptCutIcon />
          </button>

          <button
            type="button"
            onClick={() => onOpenBarTool?.('filters')}
            disabled={!selectedClip}
            title="Bộ lọc & Chuyển tiếp nhanh"
            aria-label="Chuyển tiếp nhanh"
            className="hidden sm:flex cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed w-7 h-7 rounded-md hover:bg-black/5 dark:hover:bg-white/10 items-center justify-center transition-colors"
          >
            <CapCutSmartSplitIcon />
          </button>

          {/* Overflow & Export/Download Clip Commands */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setMoreActionsOpen((o) => !o)}
              aria-label="Lệnh clip nâng cao"
              title="Lệnh clip & tải xuống"
              className="cursor-pointer h-6.5 sm:h-7 px-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 flex items-center gap-0.5 transition-colors"
            >
              <Download className="w-[14px] h-[14px] stroke-[1.8]" />
              <ChevronDown className="w-2.5 h-2.5 opacity-65" />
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
                <button disabled={!selectedClip} onClick={() => { setMoreActionsOpen(false); onDeleteLeft() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <ArrowLeftToLine className="w-3.5 h-3.5" /> Xóa bên trái đầu phát
                </button>
                <button disabled={!selectedClip} onClick={() => { setMoreActionsOpen(false); onDeleteRight() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <ArrowRightToLine className="w-3.5 h-3.5" /> Xóa bên phải đầu phát
                </button>
                <button disabled={!selectedClip} onClick={() => { setMoreActionsOpen(false); onRotateClip?.() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <RotateCw className="w-3.5 h-3.5" /> Xoay 90°
                </button>
                <button disabled={!selectedClip} onClick={() => { setMoreActionsOpen(false); onMirrorClip() }} className="sm:hidden cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <FlipHorizontal2 className="w-3.5 h-3.5" /> Lật ngang
                </button>
                <button disabled={!selectedClip} onClick={() => { setMoreActionsOpen(false); onReverseClip() }} className="sm:hidden cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <RotateCcw className="w-3.5 h-3.5" /> Đảo ngược
                </button>
                <button disabled={!selectedClip} onClick={() => { setMoreActionsOpen(false); onDuplicateClip() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <Copy className="w-3.5 h-3.5" /> Nhân đôi
                </button>
                <button disabled={!selectedClip} onClick={() => { setMoreActionsOpen(false); onDeleteClip(true) }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-500/15 text-left text-rose-500 flex items-center gap-2">
                  <Trash2 className="w-3.5 h-3.5" /> Xóa khép khoảng trống
                </button>
                <button disabled={!selectedClip} onClick={() => { setMoreActionsOpen(false); onFreezeFrame() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <Snowflake className="w-3.5 h-3.5 text-sky-500" /> Đóng băng khung hình
                </button>
                <button disabled={!canDetachSelectedAudio} onClick={() => { setMoreActionsOpen(false); onDetachAudio() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <Unlink className="w-3.5 h-3.5 text-emerald-500" /> Tách âm thanh
                </button>
                <button disabled={!selectedClip && selectedClipIds.length === 0} onClick={() => { setMoreActionsOpen(false); onCompoundToggle() }} className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  {isCompoundSelected ? <Ungroup className="w-3.5 h-3.5 text-amber-500" /> : <Combine className="w-3.5 h-3.5 text-indigo-500" />}
                  {isCompoundSelected ? 'Rã nhóm clip' : 'Gộp nhóm clip'}
                </button>
                <div className="my-1 border-t" style={{ borderColor: 'var(--cc-border)' }} />
                <button onClick={() => { setMoreActionsOpen(false); onAddMarker() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2">
                  <Flag className="w-3.5 h-3.5 text-amber-500" /> Thêm dấu mốc
                </button>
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

        {/* Center: Dead-Center Play Button & High-Contrast Timecode */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 justify-self-center">
          {onTogglePlay && (
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
              title={getCommandTooltip('play-pause', 'vi')}
              className="cursor-pointer w-6.5 h-6.5 sm:w-7 sm:h-7 rounded-full bg-[#090C14] dark:bg-white text-white dark:text-[#090C14] flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-sm"
            >
              {isPlaying ? <Pause className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-current" /> : <Play className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-current ml-0.5" />}
            </button>
          )}
          <div
            className="font-mono tabular-nums text-[10px] sm:text-[12px] whitespace-nowrap tracking-tight"
            title={`Chi tiết: ${formatTimecode(currentTime, project.fps)} / ${formatTimecode(duration, project.fps)}`}
          >
            <span className="font-semibold">{formatShortTime(currentTime)}</span>
            <span className="mx-1 sm:mx-1.5 opacity-25">|</span>
            <span className="opacity-50 font-medium">{formatShortTime(duration)}</span>
          </div>
        </div>

        {/* Right: Main-Track Magnet, Auto-Snap, Thin Zoom Track, Fit & Collapse */}
        <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0 justify-self-end">
          <div className="relative hidden md:block" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setAddTrackOpen((o) => !o)}
              title="Thêm hàng mới"
              aria-label="Thêm hàng"
              className="cursor-pointer h-7 px-2 rounded-md hover:bg-black/5 dark:hover:bg-white/10 text-[11px] font-medium flex items-center gap-1 opacity-70 hover:opacity-100 transition-opacity"
            >
              <Plus className="w-3 h-3 text-[#00C4CC]" />
              <span className="hidden lg:inline">Hàng</span>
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

          <button
            type="button"
            onClick={onToggleMagnet}
            title={getCommandTooltip('magnet', 'vi')}
            aria-label="Tự động khép"
            style={{
              backgroundColor: magnetEnabled ? 'rgba(0,196,204,0.16)' : 'transparent',
            }}
            className={`cursor-pointer w-6 h-6 sm:w-7 sm:h-7 rounded-[7px] flex items-center justify-center transition-colors ${
              magnetEnabled ? 'text-[#00C4CC]' : 'opacity-65 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <Magnet className="w-[14px] h-[14px] sm:w-[15px] sm:h-[15px] stroke-[1.75]" />
          </button>

          <button
            type="button"
            onClick={onToggleSnap}
            title={getCommandTooltip('snap', 'vi')}
            aria-label="Hít điểm"
            style={{
              backgroundColor: snapEnabled ? 'rgba(0,196,204,0.14)' : 'transparent',
            }}
            className={`cursor-pointer w-6 h-6 sm:w-7 sm:h-7 rounded-[7px] flex items-center justify-center transition-colors ${
              snapEnabled ? 'text-[#00A8B0]' : 'opacity-65 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <CapCutSnapIcon className="w-[14px] h-[14px] sm:w-[15px] sm:h-[15px]" />
          </button>

          <div className="flex items-center gap-0.5 sm:gap-1.5 pl-0.5">
            <button
              type="button"
              aria-label="Thu nhỏ timeline"
              onClick={() => zoomTimelineAnchored(pxPerSec - Math.max(8, Math.round(pxPerSec * 0.25)))}
              className="cursor-pointer p-0.5 sm:p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 opacity-65 hover:opacity-100 transition-opacity"
            >
              <CircleMinus className="w-[14px] h-[14px] sm:w-[15px] sm:h-[15px] stroke-[1.75]" />
            </button>
            <input
              type="range"
              aria-label="Thu phóng timeline"
              min={2}
              max={220}
              value={pxPerSec}
              onChange={(e) => zoomTimelineAnchored(Number(e.target.value))}
              className="hidden sm:block w-16 md:w-24 cc-zoom-slider"
            />
            <button
              type="button"
              aria-label="Phóng to timeline"
              onClick={() => zoomTimelineAnchored(pxPerSec + Math.max(8, Math.round(pxPerSec * 0.25)))}
              className="cursor-pointer p-0.5 sm:p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 opacity-75 hover:opacity-100 transition-opacity"
            >
              <CirclePlus className="w-[14px] h-[14px] sm:w-[15px] sm:h-[15px] stroke-[1.75]" />
            </button>
          </div>

          <div className="hidden sm:block w-px h-3.5 bg-black/10 dark:bg-white/15 mx-0.5" />

          <button
            type="button"
            onClick={handleFitToScreen}
            title="Vừa màn hình"
            aria-label="Vừa màn hình"
            className="cursor-pointer w-6 h-6 sm:w-7 sm:h-7 rounded-md hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center opacity-70 hover:opacity-100 transition-opacity"
          >
            <CapCutFitTimelineIcon className="w-[14px] h-[14px] sm:w-[15px] sm:h-[15px]" />
          </button>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? 'Mở rộng timeline' : 'Thu gọn timeline'}
            aria-label={collapsed ? 'Mở rộng timeline' : 'Thu gọn timeline'}
            className="hidden sm:flex cursor-pointer w-7 h-7 rounded-md hover:bg-black/5 dark:hover:bg-white/10 items-center justify-center opacity-70 hover:opacity-100 transition-opacity"
          >
            <CapCutCollapseIcon collapsed={collapsed} />
          </button>
        </div>
      </div>

      {/* Row 3b: Sleek Airy Scrollable Clip Edit Bar (36 CapCut Edit Tools) */}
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
          className="h-[30px] shrink-0 px-2.5 border-b flex items-center gap-1 overflow-x-auto no-scrollbar touch-pan-x"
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
                  className="cursor-pointer shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap opacity-80 hover:opacity-100 hover:bg-black/[0.05] dark:hover:bg-white/10 transition-colors"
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
                className="cursor-pointer shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap opacity-80 hover:opacity-100 hover:bg-black/[0.05] dark:hover:bg-white/10 hover:text-[#00A8B0] transition-colors"
              >
                {item.label}
              </button>
            )
          })}
        </div>
      )}

      {/* Row 4: Official CapCut Web Borderless Track Area + Left Gutter + Floating Ruler */}
      {!collapsed && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Sticky Left Track Controls Column (Matches CapCut Web Speaker + Cover Square cleanly) */}
          <div
            style={{ backgroundColor: 'var(--cc-track-bg)' }}
            className="w-[86px] sm:w-[116px] shrink-0 flex flex-col overflow-hidden"
          >
            {/* Clean white top spacer aligning seamlessly with the ruler */}
            <div style={{ backgroundColor: 'var(--cc-surface)' }} className="h-[26px] shrink-0" />
            <div
              ref={headersScrollRef}
              onScroll={(e) => {
                if (scrollRef.current && scrollRef.current.scrollTop !== e.currentTarget.scrollTop) {
                  scrollRef.current.scrollTop = e.currentTarget.scrollTop
                }
              }}
              style={{ scrollbarWidth: 'none' }}
              className="flex-1 overflow-y-auto pt-2 [&::-webkit-scrollbar]:hidden"
            >
              {visibleTracks.map((tr: Track) => {
                const isMainVideo = tr.type === 'video'
                if (isMainVideo) {
                  return (
                    <div
                      key={tr.id}
                      className="group/gutter h-[56px] px-2 sm:px-3 flex items-center justify-between gap-1.5 relative"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleTrackProp(tr.id, 'muted')}
                        title={tr.muted ? 'Bật tiếng hàng' : 'Tắt tiếng hàng'}
                        aria-label={tr.muted ? 'Bật tiếng hàng' : 'Tắt tiếng hàng'}
                        className="cursor-pointer w-7 h-7 sm:w-8 sm:h-8 rounded-lg hover:bg-black/[0.06] dark:hover:bg-white/10 flex items-center justify-center transition-colors shrink-0"
                      >
                        {tr.muted ? (
                          <VolumeX className="w-4 h-4 text-rose-500 stroke-[1.8]" />
                        ) : (
                          <Volume2 className="w-4 h-4 opacity-80 stroke-[1.8]" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onCaptureCover?.()}
                        title="Chọn ảnh bìa dự án"
                        aria-label="Chọn ảnh bìa"
                        className="cursor-pointer w-[42px] h-[44px] sm:w-[50px] sm:h-[48px] rounded-[9px] bg-[#E8EBEF] dark:bg-white/10 hover:bg-[#DFE4EA] dark:hover:bg-white/15 flex items-center justify-center transition-colors overflow-hidden relative shrink-0"
                      >
                        <SquarePen className="w-4 h-4 opacity-75 stroke-[1.75]" />
                      </button>

                      {/* Subtle hover-only track hide/lock controls */}
                      <div className="opacity-0 group-hover/gutter:opacity-100 focus-within:opacity-100 transition-opacity absolute -top-1 right-1 flex items-center gap-0.5 rounded-md px-1 py-0.5 bg-white/90 dark:bg-zinc-900/90 shadow-sm">
                        <button
                          type="button"
                          onClick={() => onToggleTrackProp(tr.id, 'hidden')}
                          title={tr.hidden ? 'Hiện hàng' : 'Ẩn hàng'}
                          aria-label={tr.hidden ? 'Hiện hàng' : 'Ẩn hàng'}
                          className="cursor-pointer p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          {tr.hidden ? <EyeOff className="w-3 h-3 text-amber-500" /> : <Eye className="w-3 h-3 opacity-70" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleTrackProp(tr.id, 'locked')}
                          title={tr.locked ? 'Mở khóa hàng' : 'Khóa hàng'}
                          aria-label={tr.locked ? 'Mở khóa hàng' : 'Khóa hàng'}
                          className="cursor-pointer p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          {tr.locked ? <Lock className="w-3 h-3 text-amber-500" /> : <Unlock className="w-3 h-3 opacity-70" />}
                        </button>
                      </div>
                    </div>
                  )
                }

                return (
                  <div
                    key={tr.id}
                    className="h-[52px] px-2 flex flex-col justify-center gap-0.5 text-[10px]"
                  >
                    <span className="truncate font-semibold opacity-75">{tr.name}</span>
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
                )
              })}
            </div>
          </div>

          {/* Smooth Scrollable Ruler & Multi-Track Canvas */}
          <div
            ref={scrollRef}
            onScroll={(e) => {
              if (headersScrollRef.current && headersScrollRef.current.scrollTop !== e.currentTarget.scrollTop) {
                headersScrollRef.current.scrollTop = e.currentTarget.scrollTop
              }
            }}
            onWheel={(e) => {
              const el = scrollRef.current
              if (!el) return
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault()
                const factor = e.deltaY < 0 ? 1.14 : 0.88
                zoomTimelineAnchored(pxPerSec * factor, e.clientX)
                return
              }
              if (e.shiftKey) {
                e.preventDefault()
                el.scrollLeft += e.deltaY
              }
            }}
            style={{ backgroundColor: 'var(--cc-track-bg)' }}
            className="flex-1 overflow-auto relative"
          >
            <div style={{ width: totalWidth }} className="relative min-h-full">
              {/* Top CapCut Ruler (Clean white band, minor/major ticks, no heavy borders) */}
              <div
                style={{ backgroundColor: 'var(--cc-surface)' }}
                className="h-[26px] sticky top-0 z-20 cursor-pointer touch-none"
                onPointerDown={(e) => {
                  dragState.current = { mode: 'scrub', startX: e.clientX, origStart: 0, origDur: 0, origSourceStart: 0 }
                  try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch {}
                  onSeek(timeFromClientX(e.clientX))
                }}
              >
                {ticks.map(({ t, major }) => (
                  <div
                    key={t}
                    style={{ left: t * pxPerSec }}
                    className={`absolute top-0 pointer-events-none ${
                      major
                        ? 'h-[12px] border-l border-black/15 dark:border-white/20'
                        : 'h-[5px] border-l border-black/10 dark:border-white/10'
                    }`}
                  >
                    {major && (
                      <span className="ml-1.5 text-[10px] leading-none text-[#98A2B3] font-sans tabular-nums">
                        {formatRulerTick(t)}
                      </span>
                    )}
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

              {/* Tracks Container */}
              <div className="pt-2 pb-4 relative">
                {visibleTracks.map((tr) => {
                  const isMainVideo = tr.type === 'video'
                  const trackJunctions = allJunctions.filter((j) => j.trackId === tr.id)
                  return (
                    <div
                      key={tr.id}
                      onClick={(e) => {
                        if (e.target === e.currentTarget) onSelectClip(null)
                      }}
                      className={`${isMainVideo ? 'h-[56px]' : 'h-[52px]'} relative flex items-center ${tr.locked ? 'opacity-60' : ''}`}
                    >
                      {/* Continuous sleek CapCut gray rail behind main video track clips */}
                      {isMainVideo && (
                        <div
                          onClick={(e) => {
                            if (e.target === e.currentTarget) onSelectClip(null)
                          }}
                          className="absolute inset-x-0 top-1 bottom-1 rounded-[8px] bg-[#E5E7EB]/85 dark:bg-white/[0.06]"
                        />
                      )}

                      {tr.clips.length === 0 && (
                        <div className="relative z-10 h-full flex items-center px-3 text-[11px] opacity-55 pointer-events-none">
                          Kéo phương tiện hoặc bấm + để thêm vào timeline
                        </div>
                      )}

                      {tr.clips.map((clip) => {
                        const selected = clip.id === selectedClipId || selectedClipIds.includes(clip.id)
                        const left = clip.start * pxPerSec
                        const width = Math.max(24, clip.duration * pxPerSec)
                        const isVisualStrip = clip.kind === 'video' || clip.kind === 'image'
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
                              clearLongPress()
                              const isTouchPointer = isTouchPointerEvent(e.pointerType)
                              const isMobileLike = isTouchPointer || (typeof window !== 'undefined' && window.innerWidth < 768)
                              const additive = e.shiftKey || e.ctrlKey || e.metaKey
                              if (isMobileLike) {
                                // Only select on genuine tap release; horizontal swipe leaves selection/clip untouched
                                pendingTapClipRef.current = { id: clip.id, x: e.clientX, y: e.clientY, additive }
                              } else {
                                onSelectClip(clip.id, additive)
                              }
                              if (e.pointerType !== 'mouse') {
                                const cx = e.clientX
                                const cy = e.clientY
                                longPressStartRef.current = { x: cx, y: cy }
                                longPressTimerRef.current = setTimeout(() => {
                                  pendingTapClipRef.current = null
                                  dragState.current = null
                                  suppressNextClickRef.current = true
                                  setTimeout(() => { suppressNextClickRef.current = false }, 500)
                                  onSelectClip(clip.id)
                                  setContextMenu({ x: cx, y: cy, clip })
                                }, 480)
                              }
                              // On mobile/touch viewports, keep horizontal swipes on clip body free for smooth timeline scrolling
                              if (tr.locked || isMobileLike) return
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
                            className={`absolute top-1 bottom-1 rounded-[8px] flex items-center overflow-hidden cursor-grab active:cursor-grabbing touch-pan-x touch-pan-y ${
                              isVisualStrip ? 'bg-slate-900 text-white' : colorMap[tr.type]
                            } ${selected ? 'ring-2 ring-[#00C4CC] shadow-sm z-10' : 'border border-black/15 dark:border-white/15'}`}
                          >
                            {isVisualStrip && (
                              <>
                                <VideoFilmstrip clip={clip} width={width} isLegacy={false} />
                                <div className="pointer-events-none absolute inset-x-0 top-0 h-5 bg-gradient-to-b from-black/55 to-transparent z-[5]" />
                              </>
                            )}
                            {clip.waveform && clip.waveform.length > 0 && (
                              <AudioWaveformCanvas waveform={clip.waveform} width={width} />
                            )}

                            {/* Left CapCut Pill Trim Handle */}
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
                                  ? 'w-[12px] sm:w-[11px] bg-[#00C4CC] hover:bg-[#00D6DF] touch-none'
                                  : 'w-2 touch-pan-x'
                              }`}
                            >
                              {selected && (
                                <span className="w-[4px] h-[16px] rounded-full border-[1.4px] border-white bg-[#00C4CC] pointer-events-none" />
                              )}
                            </div>

                            {/* Clean top-left crisp white overlay label matching official CapCut Web */}
                            <span
                              className={`relative z-10 ${isVisualStrip ? 'self-start mt-1 text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]' : ''} text-[10px] sm:text-[11px] font-medium truncate max-w-[calc(100%-26px)] pointer-events-none ${selected ? 'mx-3.5' : 'mx-2'}`}
                            >
                              {isVisualStrip
                                ? `${clip.muted && clip.kind === 'video' ? '🔇 ' : ''}${clip.name}  ${formatShortTime(clip.duration)}`
                                : clip.name}
                            </span>

                            {/* Live Trim/Move HUD pill */}
                            {dragHud && dragHud.clipId === clip.id && (
                              <span className="absolute right-4 bottom-1 px-1.5 py-0.5 rounded bg-black/80 text-[#00E5FF] font-mono text-[10px] font-semibold pointer-events-none z-30 shadow">
                                {dragHud.text}
                              </span>
                            )}

                            {clip.keyframes.map((kf) => (
                              <div
                                key={kf.id}
                                style={{ left: Math.max(4, Math.min(width - 8, (kf.time / Math.max(0.1, clip.duration)) * width)) }}
                                title={`Keyframe: ${kf.property} = ${kf.value}`}
                                className="absolute bottom-1 w-2 h-2 rotate-45 bg-[#00E5FF] border border-black pointer-events-none z-20"
                              />
                            ))}

                            {/* Right CapCut Pill Trim Handle */}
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
                                  ? 'w-[12px] sm:w-[11px] bg-[#00C4CC] hover:bg-[#00D6DF] touch-none'
                                  : 'w-2 touch-pan-x'
                              }`}
                            >
                              {selected && (
                                <span className="w-[4px] h-[16px] rounded-full border-[1.4px] border-white bg-[#00C4CC] pointer-events-none" />
                              )}
                            </div>
                          </div>
                        )
                      })}

                      {/* Junction Transition Badges & Drop Targets */}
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

                {/* Active Magnetic Snap Line Indicator */}
                {snapLineTime !== null && (
                  <div
                    style={{ left: snapLineTime * pxPerSec }}
                    className="absolute -top-6 bottom-0 w-px border-l border-dashed border-[#00C4CC] pointer-events-none z-30 shadow-[0_0_6px_#00C4CC]"
                  />
                )}
              </div>

              {/* Official CapCut Pentagon-Head + Dark Needle Playhead */}
              <div
                style={{
                  left: currentTime * pxPerSec,
                  backgroundColor: uiPrefs?.theme === 'dark' ? '#F4F4F5' : '#111827',
                }}
                className="absolute top-[5px] bottom-1 w-[2px] -ml-[1px] pointer-events-none z-40"
              >
                <div
                  aria-label="Đầu phát"
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    dragState.current = { mode: 'scrub', startX: e.clientX, origStart: 0, origDur: 0, origSourceStart: 0 }
                    try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch {}
                    onSeek(timeFromClientX(e.clientX))
                  }}
                  className="pointer-events-auto touch-none cursor-ew-resize w-6 h-7 -ml-[11px] -mt-[4px] flex items-start justify-center"
                >
                  <svg viewBox="0 0 14 17" className="w-[12px] h-[15px] drop-shadow-sm">
                    <path
                      d="M2.5 1.5h9A1.5 1.5 0 0 1 13 3v7.5L7 15.5 1 10.5V3a1.5 1.5 0 0 1 1.5-1.5Z"
                      fill={uiPrefs?.theme === 'dark' ? '#111827' : '#FFFFFF'}
                      stroke={uiPrefs?.theme === 'dark' ? '#F4F4F5' : '#111827'}
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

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
