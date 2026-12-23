import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  AudioLines,
  Briefcase,
  Captions,
  Check,
  Disc,
  Download,
  FileText,
  Film,
  Filter,
  Keyboard,
  Layers,
  LayoutTemplate,
  Link2,
  Mic,
  MicOff,
  Music2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Scissors,
  Search,
  Shapes,
  Sparkles,
  SquarePlus,
  Sticker,
  Trash2,
  Type,
  Upload,
  Volume2,
  Wand2,
  X,
  Zap,
  ZoomIn,
} from 'lucide-react'
import {
  CONCAT_TEXT_PRESETS,
  FILTER_PRESETS,
  getFilterCss,
  SFX_CATALOG,
  STICKER_PRESETS,
  TRANSITION_PRESETS,
  VIDEO_EFFECT_PRESETS,
  type CatalogEffect,
  type CatalogTextPreset,
} from '../../engine/catalog'
import { generateProceduralVideoImage, generateSpeechCadenceWav, generateSfxUrl, type ProceduralVideoTheme } from '../../engine/sampleGenerator'
import { requestServerTts, uploadMediaLocally } from '../../engine/db'
import { extractAudioWaveformPeaks } from '../../engine/audioEngine'
import { formatAssetDurationBadge, probeMediaMetadata } from '../../engine/mediaProbe'
import type { Clip, MediaAsset, Project, TextStyleConfig, TranscriptWord, UiPreferences } from '../../types/editor'

export type SidebarTab =
  | 'media'
  | 'templates'
  | 'elements'
  | 'audio'
  | 'text'
  | 'captions'
  | 'transcript'
  | 'effects'
  | 'transitions'
  | 'filters'
  | 'brand'
  // legacy aliases
  | 'stickers'
  | 'ai'

export interface TextEffectPreset {
  id: string
  name: string
  patch: Partial<TextStyleConfig>
}

export const TEXT_EFFECT_PRESETS: TextEffectPreset[] = [
  {
    id: 'neon',
    name: 'Neon',
    patch: { color: '#00E5FF', strokeColor: '#0284c7', strokeWidth: 3, shadowColor: '#00E5FF', shadowBlur: 22, shadowOffsetX: 0, shadowOffsetY: 0 },
  },
  {
    id: 'glow',
    name: 'Glow',
    patch: { color: '#ffffff', strokeColor: '#a855f7', strokeWidth: 2, shadowColor: '#c084fc', shadowBlur: 24, shadowOffsetX: 0, shadowOffsetY: 0 },
  },
  {
    id: 'shadow',
    name: 'Shadow',
    patch: { color: '#ffffff', strokeWidth: 0, shadowColor: 'rgba(0,0,0,0.88)', shadowBlur: 14, shadowOffsetX: 4, shadowOffsetY: 6 },
  },
  {
    id: 'outline',
    name: 'Outline',
    patch: { color: '#ffffff', strokeColor: '#111113', strokeWidth: 8, shadowBlur: 4 },
  },
  {
    id: 'gold',
    name: 'Gold',
    patch: { color: '#fde047', strokeColor: '#854d0e', strokeWidth: 4, shadowColor: 'rgba(234,179,8,0.65)', shadowBlur: 16, shadowOffsetX: 0, shadowOffsetY: 3 },
  },
]

interface AssetSidebarProps {
  media: MediaAsset[]
  project?: Project
  selectedClip: Clip | null
  uiPrefs?: UiPreferences
  embedded?: boolean
  renderMode?: 'full' | 'rail-only' | 'drawer-only'
  drawerOpen?: boolean
  activeTab?: SidebarTab
  onToggleDrawer?: (open: boolean) => void
  onTabChange?: (tab: SidebarTab) => void
  onOpenShortcuts?: () => void
  onImportFiles: (files: FileList) => void
  maxUploadMb?: number
  onRetryMedia?: (assetId: string) => void
  onDeleteMediaAsset?: (assetId: string) => void
  onRelinkMedia?: (assetId: string, file: File) => void
  onAddMediaAsset: (asset: MediaAsset) => void
  onInsertMediaToTimeline: (asset: MediaAsset) => void
  onAddColorClip: (name: string, color: string) => void
  onAddTextClip: (preset?: CatalogTextPreset, customContent?: string, effectPatch?: Partial<TextStyleConfig>, fontSize?: number) => void
  onApplyTextEffect: (preset: TextEffectPreset) => void
  onAddTtsClip: (text: string, audioAsset: MediaAsset) => void
  onImportSrt: (captionText: string, filename?: string) => void
  onExportCaptions: (format: 'srt' | 'vtt') => void
  onAddManualCaption?: (start: number, duration: number, content: string) => void
  onSplitCaptionClip?: (clipId: string) => void
  onMergeCaptionClips?: (firstId: string, secondId: string) => void
  onUpdateClip?: (clipId: string, patch: Partial<Clip>) => void
  onAddStickerClip: (name: string, svg: string, id: string) => void
  onApplyFilter: (filterId: string, name: string) => void
  onUpdateFilterIntensity?: (intensity: number) => void
  onApplyEffect: (effect: CatalogEffect, asTrackClip: boolean) => void
  onApplyTransition: (transitionId: string, name: string) => void
  onStartTransitionDrag?: (transition: CatalogEffect | null) => void
  onRunAiTool: (tool: 'chroma' | 'cutout' | 'reframe' | 'enhance' | 'vocal' | 'beats' | 'autocaptions') => void
  onLoadTemplate?: (templateId: string) => void
  onExtractTranscript?: (language: string) => void
  onSeekTo?: (time: number) => void
  onToggleTranscriptWordCut?: (wordId: string) => void
  onCommitTranscriptCuts?: () => void
  onAddBrandColor?: (hex: string) => void
}

export const CAPCUT_SIDEBAR_TABS: { id: SidebarTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'media', label: 'Phương tiện', icon: Film },
  { id: 'templates', label: 'Mẫu', icon: LayoutTemplate },
  { id: 'elements', label: 'Yếu tố', icon: Shapes },
  { id: 'audio', label: 'Âm thanh', icon: AudioLines },
  { id: 'text', label: 'Văn bản', icon: Type },
  { id: 'captions', label: 'Phụ đề', icon: Captions },
  { id: 'transcript', label: 'Bản chép lời', icon: FileText },
  { id: 'effects', label: 'Hiệu ứng', icon: Sparkles },
  { id: 'transitions', label: 'Chuyển tiếp', icon: Layers },
  { id: 'filters', label: 'Bộ lọc', icon: Filter },
  { id: 'brand', label: 'Thương hiệu', icon: Briefcase },
]

export const SIDEBAR_TABS: { id: SidebarTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'media', label: 'Media', icon: Film },
  { id: 'audio', label: 'Audio', icon: AudioLines },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'stickers', label: 'Stickers', icon: Sticker },
  { id: 'effects', label: 'Effects', icon: Sparkles },
  { id: 'transitions', label: 'Transitions', icon: Layers },
  { id: 'filters', label: 'Filters', icon: Filter },
  { id: 'captions', label: 'Captions', icon: Captions },
  { id: 'ai', label: 'AI Tools', icon: Wand2 },
]

function getTransitionIcon(id: string) {
  const lower = id.toLowerCase()
  if (lower.includes('whip-left')) return ArrowLeft
  if (lower.includes('whip-right')) return ArrowRight
  if (lower.includes('flash')) return Zap
  if (lower.includes('zoom')) return ZoomIn
  if (lower.includes('clock')) return Disc
  if (lower.includes('spin')) return RotateCw
  return Layers
}

const LOCAL_TEMPLATES = [
  { id: 'tpl-vlog-916', title: 'Vlog buổi sáng (9:16)', duration: '5.0s', category: 'Dành cho bạn', ratio: '9:16' },
  { id: 'tpl-product-11', title: 'Giới thiệu sản phẩm (1:1)', duration: '6.0s', category: 'Thương mại', ratio: '1:1' },
  { id: 'tpl-travel-169', title: 'Nhật ký hành trình (16:9)', duration: '10.0s', category: 'Biên tập chọn', ratio: '16:9' },
]

export const AssetSidebar: React.FC<AssetSidebarProps> = ({
  media,
  project,
  selectedClip,
  uiPrefs,
  embedded = false,
  renderMode = 'full',
  drawerOpen = true,
  activeTab: controlledTab,
  onToggleDrawer,
  onTabChange,
  onOpenShortcuts,
  onImportFiles,
  maxUploadMb,
  onRetryMedia,
  onDeleteMediaAsset,
  onRelinkMedia,
  onAddMediaAsset,
  onInsertMediaToTimeline,
  onAddColorClip,
  onAddTextClip,
  onApplyTextEffect,
  onAddTtsClip,
  onImportSrt,
  onExportCaptions,
  onAddManualCaption,
  onSplitCaptionClip,
  onMergeCaptionClips,
  onUpdateClip,
  onAddStickerClip,
  onApplyFilter,
  onUpdateFilterIntensity,
  onApplyEffect,
  onApplyTransition,
  onStartTransitionDrag,
  onRunAiTool,
  onLoadTemplate,
  onExtractTranscript,
  onSeekTo,
  onToggleTranscriptWordCut,
  onCommitTranscriptCuts,
  onAddBrandColor,
}) => {
  const isLegacy = uiPrefs?.uiMode === 'legacy'
  const [internalTab, setInternalTab] = useState<SidebarTab>('media')
  const activeTab = controlledTab ?? internalTab
  const setActiveTab = (tab: SidebarTab) => {
    setInternalTab(tab)
    onTabChange?.(tab)
  }

  const [search, setSearch] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [mediaSubTab, setMediaSubTab] = useState<'uploaded' | 'generated'>('uploaded')
  const [audioSubTab, setAudioSubTab] = useState<'music' | 'sfx'>('music')
  const [legacyAudioSubTab, setLegacyAudioSubTab] = useState<'all' | 'music' | 'sfx'>('all')
  const [textSubTab, setTextSubTab] = useState<'add' | 'templates' | 'effects' | 'tts'>('add')
  const [captionSubTab, setCaptionSubTab] = useState<'auto' | 'manual' | 'file' | 'lyrics'>('auto')
  const [effectGroup, setEffectGroup] = useState<'video' | 'body'>('video')
  const [effectCategory, setEffectCategory] = useState('All')
  const [filterGroup, setFilterGroup] = useState<'all' | 'featured' | 'seasonal'>('all')
  const [transitionGroup, setTransitionGroup] = useState<string>('Tất cả')
  const [templateFilter, setTemplateFilter] = useState<string>('Tất cả')
  const [transcriptLang, setTranscriptLang] = useState<'vi-VN' | 'en-US'>('vi-VN')
  const [brandSpace, setBrandSpace] = useState('Không gian cá nhân')
  const [brandColorPick, setBrandColorPick] = useState('#00C4CC')

  const [manualCapText, setManualCapText] = useState('')
  const [manualCapStart, setManualCapStart] = useState(0)
  const [manualCapDur, setManualCapDur] = useState(2.5)
  const [previewAudioId, setPreviewAudioId] = useState<string | null>(null)
  const previewAudioRef = useRef<HTMLAudioElement | null>(null)

  const [recording, setRecording] = useState(false)
  const [micWarning, setMicWarning] = useState<string | null>(null)
  const [dictating, setDictating] = useState(false)
  const [dictationLog, setDictationLog] = useState('')
  const [ttsText, setTtsText] = useState('Xin chào! Đây là giọng đọc thử nghiệm tiếng Việt.')
  const [ttsBusy, setTtsBusy] = useState(false)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const speechRecRef = useRef<any>(null)

  useEffect(() => {
    return () => {
      try {
        previewAudioRef.current?.pause()
      } catch {}
    }
  }, [])

  const usedMediaIds = useMemo(() => {
    const ids = new Set<string>()
    for (const tr of project?.tracks || []) {
      for (const c of tr.clips) {
        if (c.mediaId) ids.add(c.mediaId)
      }
    }
    return ids
  }, [project?.tracks])

  const captionClips = useMemo(() => {
    return (project?.tracks || [])
      .filter((t) => t.type === 'text')
      .flatMap((t) => t.clips)
      .sort((a, b) => a.start - b.start)
  }, [project?.tracks])

  const effectCategories = useMemo(() => {
    const cats = new Set<string>(['All'])
    VIDEO_EFFECT_PRESETS.forEach((e) => cats.add(e.category))
    return Array.from(cats)
  }, [])

  const filteredEffects = useMemo(() => {
    return VIDEO_EFFECT_PRESETS.filter((e) => {
      if (!isLegacy && effectGroup === 'body' && !/glow|neon|halo|spark|blur|glitch/i.test(e.name + e.category)) {
        return false
      }
      if (effectCategory !== 'All' && e.category !== effectCategory) return false
      if (search && !e.name.toLowerCase().includes(search.toLowerCase()) && !e.category.toLowerCase().includes(search.toLowerCase())) {
        return false
      }
      return true
    })
  }, [search, effectCategory, effectGroup, isLegacy])

  const filteredFilters = useMemo(() => {
    return FILTER_PRESETS.filter((f) => {
      if (!isLegacy && filterGroup === 'featured' && f.order > 12) return false
      if (!isLegacy && filterGroup === 'seasonal' && !/warm|cool|autumn|summer|winter|retro|vintage/i.test(f.name + f.category)) {
        return false
      }
      return !search || f.name.toLowerCase().includes(search.toLowerCase()) || f.category.toLowerCase().includes(search.toLowerCase())
    })
  }, [search, filterGroup, isLegacy])

  const filteredSfx = useMemo(() => {
    return SFX_CATALOG.filter((s) => {
      if (isLegacy) {
        if (legacyAudioSubTab === 'music' && s.category !== 'Music') return false
        if (legacyAudioSubTab === 'sfx' && s.category === 'Music') return false
      } else {
        if (audioSubTab === 'music' && s.category !== 'Music') return false
        if (audioSubTab === 'sfx' && s.category === 'Music') return false
      }
      if (search && !s.name.toLowerCase().includes(search.toLowerCase()) && !s.category.toLowerCase().includes(search.toLowerCase())) {
        return false
      }
      return true
    })
  }, [search, audioSubTab, legacyAudioSubTab, isLegacy])

  const handlePreviewAudio = (id: string) => {
    if (previewAudioId === id) {
      previewAudioRef.current?.pause()
      setPreviewAudioId(null)
      return
    }
    try {
      previewAudioRef.current?.pause()
      const { url } = generateSfxUrl(id)
      const audio = new Audio(url)
      audio.onended = () => setPreviewAudioId(null)
      previewAudioRef.current = audio
      setPreviewAudioId(id)
      audio.play().catch(() => {})
    } catch {
      setPreviewAudioId(null)
    }
  }

  const handleGenerateSample = (theme: ProceduralVideoTheme, label: string) => {
    const url = generateProceduralVideoImage(theme, 1280, 720)
    const asset: MediaAsset = {
      id: `sample-${theme}-${Date.now()}`,
      name: label,
      kind: 'image',
      src: url,
      duration: 5,
      width: 1280,
      height: 720,
      thumbnail: url,
      origin: 'generated',
      status: 'ready',
      createdAt: new Date().toISOString(),
    }
    onAddMediaAsset(asset)
    onInsertMediaToTimeline(asset)
  }

  const handleAddSfx = (id: string, name: string) => {
    const { url, waveform, duration } = generateSfxUrl(id)
    const asset: MediaAsset = {
      id: `${id}-${Date.now()}`,
      name,
      kind: 'audio',
      src: url,
      duration,
      waveform,
      origin: 'generated',
      status: 'ready',
      createdAt: new Date().toISOString(),
    }
    onAddMediaAsset(asset)
    onInsertMediaToTimeline(asset)
  }

  const toggleVoiceoverRecord = async () => {
    setMicWarning(null)
    if (recording && recorderRef.current) {
      recorderRef.current.stop()
      setRecording(false)
      return
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMicWarning('Trình duyệt hiện tại không hỗ trợ thu âm micro. Bạn vẫn có thể tiếp tục dựng video bình thường.')
        return
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      chunksRef.current = []
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data)
      }
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' })
        const file = new File([blob], `thu-am-${Date.now()}.webm`, { type: 'audio/webm' })
        const uploaded = await uploadMediaLocally(file)
        let dur = 4
        try {
          const probed = await probeMediaMetadata('audio', uploaded.url, file)
          if (probed.verified && probed.duration && probed.duration > 0) {
            dur = probed.duration
          }
        } catch {}
        const peaks = await extractAudioWaveformPeaks(uploaded.url, 48)
        const asset: MediaAsset = {
          id: `voiceover-${Date.now()}`,
          name: `Thu âm ${new Date().toLocaleTimeString()}`,
          kind: 'audio',
          src: uploaded.url,
          duration: dur,
          waveform: peaks || Array.from({ length: 36 }, (_, i) => 0.2 + Math.abs(Math.sin(i * 0.7)) * 0.7),
          storedLocally: uploaded.storedLocally,
          uploadStatus: uploaded.storedLocally ? 'synced' : 'local-only',
          origin: 'uploaded',
          status: 'ready',
          createdAt: new Date().toISOString(),
        }
        onAddMediaAsset(asset)
        onInsertMediaToTimeline(asset)
      }
      recorderRef.current = rec
      rec.start()
      setRecording(true)
    } catch {
      setMicWarning('Không được cấp quyền micro. Trình biên tập vẫn hoạt động bình thường.')
    }
  }

  const handleTtsSpeakAndAdd = async () => {
    const clean = ttsText.trim()
    if (!clean || ttsBusy) return
    setTtsBusy(true)
    try {
      const serverTts = await requestServerTts(clean, 0)
      if (serverTts) {
        onAddTtsClip(clean, serverTts.asset)
        return
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(clean)
        window.speechSynthesis.cancel()
        window.speechSynthesis.speak(utter)
      }
      const fallback = generateSpeechCadenceWav(clean)
      const asset: MediaAsset = {
        id: `tts-local-${Date.now()}`,
        name: `TTS: ${clean.slice(0, 22)}`,
        kind: 'audio',
        src: fallback.url,
        duration: fallback.duration,
        waveform: fallback.waveform,
        origin: 'generated',
        status: 'ready',
        createdAt: new Date().toISOString(),
      }
      onAddTtsClip(clean, asset)
    } finally {
      setTtsBusy(false)
    }
  }

  const toggleLiveDictation = () => {
    if (dictating && speechRecRef.current) {
      speechRecRef.current.stop()
      setDictating(false)
      return
    }
    const win = window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any }
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition
    if (!Rec) {
      setDictationLog('Trình duyệt không hỗ trợ SpeechRecognition trực tiếp — hãy dùng Phụ đề tự động (Audio VAD) hoặc tải tệp .SRT/.VTT/.ASS/.LRC.')
      return
    }
    const rec = new Rec()
    rec.lang = 'vi-VN'
    rec.continuous = true
    rec.interimResults = false
    rec.onresult = (ev: any) => {
      const last = ev.results[ev.results.length - 1]
      const transcript = last?.[0]?.transcript?.trim()
      if (transcript) {
        setDictationLog(transcript)
        onAddTextClip(undefined, transcript)
      }
    }
    rec.onerror = () => setDictating(false)
    rec.onend = () => setDictating(false)
    speechRecRef.current = rec
    rec.start()
    setDictating(true)
  }

  // ==================== LEGACY SIDEBAR (ROLLBACK & LEGACY TESTS) ====================
  if (isLegacy) {
    return (
      <aside className={embedded ? 'w-full h-full bg-[#141418] flex overflow-hidden select-none' : 'w-[344px] shrink-0 bg-[#18181c] border-r border-white/[0.08] flex h-full overflow-hidden select-none'}>
        {!embedded && (
          <nav className="w-[74px] shrink-0 bg-[#111113] border-r border-white/[0.08] flex flex-col items-center py-2 px-1 gap-1 overflow-y-auto">
            {SIDEBAR_TABS.map((tab) => {
              const Icon = tab.icon
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  onClick={() => { setActiveTab(tab.id); setSearch('') }}
                  className={`cursor-pointer w-full py-1.5 px-1 rounded-lg flex flex-col items-center justify-center gap-1 ${active ? 'bg-[#00C4CC]/15 text-[#00E5FF] border border-[#00C4CC]/35' : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#222227] border border-transparent'}`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="text-[10px] font-medium leading-none whitespace-nowrap">{tab.label}</span>
                </button>
              )
            })}
          </nav>
        )}
        <div className={`flex-1 flex flex-col min-w-0 overflow-hidden ${embedded ? 'bg-[#141418]' : 'bg-[#18181c]'}`}>
          <div className="p-2.5 border-b border-white/[0.08] flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${activeTab}...`} className="w-full bg-[#111113] text-xs text-zinc-100 pl-8 pr-2.5 py-1.5 rounded-md border border-white/[0.08]" />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
            {activeTab === 'media' && (
              <>
                <label className="cursor-pointer block w-full border border-dashed rounded-xl p-4 text-center border-[#00C4CC]/40 bg-[#00C4CC]/5">
                  <Upload className="w-5 h-5 text-[#00E5FF] mx-auto mb-1.5" />
                  <div className="text-xs font-semibold text-white">Import or Drop Media</div>
                  <input type="file" multiple accept="video/*,audio/*,image/*" className="hidden" onChange={(e) => { if (e.target.files?.length) onImportFiles(e.target.files); e.target.value = '' }} />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {media.map((asset) => (
                    <div key={asset.id} className="rounded-lg bg-[#222227] border border-white/[0.08] p-1.5 flex items-center justify-between gap-1">
                      <span className="text-[11px] text-zinc-200 truncate">{asset.name}</span>
                      {asset.uploadStatus === 'local-only' && onRetryMedia && (
                        <button type="button" onClick={() => onRetryMedia(asset.id)} title={asset.errorMessage} className="text-xs text-amber-300">Retry</button>
                      )}
                      <button onClick={() => onInsertMediaToTimeline(asset)} disabled={asset.status === 'error' || asset.status === 'reading'} className="cursor-pointer disabled:opacity-35 w-5 h-5 rounded bg-[#00E5FF] text-[#111113] flex items-center justify-center"><Plus className="w-3.5 h-3.5" /></button>
                    </div>
                  ))}
                </div>
              </>
            )}
            {activeTab === 'effects' && filteredEffects.map((eff) => (
              <div key={eff.id} className="p-2 rounded-lg bg-[#222227] border border-white/[0.08] flex items-center justify-between">
                <span className="text-xs text-zinc-100">{eff.name}</span>
                <button onClick={() => onApplyEffect(eff, true)} className="cursor-pointer px-2 py-1 rounded bg-white/10 text-[10px]">+</button>
              </div>
            ))}
            {activeTab === 'filters' && (
              <div className="grid grid-cols-2 gap-1.5">
                {filteredFilters.map((flt) => (
                  <button key={flt.id} onClick={() => onApplyFilter(flt.id, flt.name)} className="cursor-pointer p-2 rounded-lg bg-[#222227] border border-white/[0.08] text-left text-xs text-zinc-200">{flt.name}</button>
                ))}
              </div>
            )}
            {activeTab === 'transitions' && (
              <div className="grid grid-cols-2 gap-1.5">
                {TRANSITION_PRESETS.map((tr) => (
                  <button key={tr.id} onClick={() => onApplyTransition(tr.id, tr.name)} className="cursor-pointer p-2 rounded-lg bg-[#222227] border border-white/[0.08] text-left text-xs text-zinc-100">{tr.name}</button>
                ))}
              </div>
            )}
            {activeTab === 'captions' && (
              <div className="space-y-2">
                <button onClick={() => onRunAiTool('autocaptions')} className="cursor-pointer w-full py-2.5 rounded-xl bg-gradient-to-r from-[#00C4CC] to-[#00E5FF] text-[#111113] font-bold text-xs">Auto Captions (Audio VAD)</button>
                <div className="grid grid-cols-2 gap-1.5">
                  <button onClick={() => onExportCaptions('srt')} className="cursor-pointer py-1.5 rounded-lg bg-[#111113] border border-white/[0.08] text-xs text-[#00E5FF]">Export .SRT</button>
                  <button onClick={() => onExportCaptions('vtt')} className="cursor-pointer py-1.5 rounded-lg bg-[#111113] border border-white/[0.08] text-xs text-[#00E5FF]">Export .VTT</button>
                </div>
              </div>
            )}
            {activeTab === 'ai' && (
              <div className="space-y-2">
                <button onClick={() => onRunAiTool('chroma')} className="cursor-pointer w-full p-2.5 rounded-lg bg-[#222227] text-left text-xs text-white">Chroma Key (Green Screen)</button>
                <button onClick={() => onRunAiTool('autocaptions')} className="cursor-pointer w-full p-2.5 rounded-lg bg-[#222227] text-left text-xs text-white">Auto Captions Generator</button>
              </div>
            )}
            {activeTab === 'audio' && (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-1">
                  {(['all', 'music', 'sfx'] as const).map((id) => (
                    <button key={id} onClick={() => setLegacyAudioSubTab(id)} className="cursor-pointer py-1 rounded text-[11px] bg-[#222227] text-zinc-300">{id}</button>
                  ))}
                </div>
                {filteredSfx.map((s) => (
                  <button key={s.id} onClick={() => handleAddSfx(s.id, s.name)} className="cursor-pointer w-full p-2 rounded-lg bg-[#222227] text-left text-xs text-zinc-100">{s.name}</button>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>
    )
  }

  // ==================== TARGET CAPCUT WEB 11-TAB RAIL + 328px DRAWER ====================
  const activeMeta = CAPCUT_SIDEBAR_TABS.find((t) => t.id === activeTab) || CAPCUT_SIDEBAR_TABS[0]
  const uploadedMedia = media.filter((m) => (m.origin || 'uploaded') === 'uploaded')
  const generatedMedia = media.filter((m) => m.origin === 'generated' || m.origin === 'demo')

  const showRail = !embedded && renderMode !== 'drawer-only'
  const showDrawer = (embedded || drawerOpen) && renderMode !== 'rail-only'

  return (
    <div className={embedded ? 'w-full h-full flex overflow-hidden select-none' : 'flex h-full shrink-0 overflow-hidden select-none z-20'}>
      {/* Left Vertical Rail (76px fixed, full height, Section 2.1 & 3.2) */}
      {showRail && (
        <nav
          aria-label="Thanh công cụ tài nguyên"
          style={{
            backgroundColor: 'var(--cc-surface)',
            borderColor: 'var(--cc-border)',
          }}
          className="w-[76px] shrink-0 border-r flex flex-col justify-between h-full overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto no-scrollbar py-2 px-1 flex flex-col items-center gap-0.5">
            {CAPCUT_SIDEBAR_TABS.map((tab) => {
              const Icon = tab.icon
              const active = drawerOpen && activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (activeTab === tab.id && drawerOpen) {
                      onToggleDrawer?.(false)
                    } else {
                      setActiveTab(tab.id)
                      onToggleDrawer?.(true)
                      setSearch('')
                    }
                  }}
                  style={{
                    color: active ? 'var(--cc-text-primary)' : 'var(--cc-text-rail)',
                    backgroundColor: active ? 'var(--cc-surface-muted)' : 'transparent',
                  }}
                  className={`cursor-pointer w-full py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors ${
                    active ? 'font-semibold ring-1 ring-[#00C4CC]/35' : 'font-medium hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-[#00C4CC]' : ''}`} />
                  <span className="text-[11px] leading-[1.15] text-center break-words w-full">{tab.label}</span>
                </button>
              )
            })}
          </div>

          {/* G10: Keyboard Shortcuts button pinned at foot of left rail */}
          {onOpenShortcuts && (
            <div className="p-1.5 border-t shrink-0" style={{ borderColor: 'var(--cc-border)' }}>
              <button
                type="button"
                onClick={onOpenShortcuts}
                title="Phím tắt bàn phím"
                aria-label="Phím tắt"
                style={{ color: 'var(--cc-text-rail)' }}
                className="cursor-pointer w-full py-1.5 px-1 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 flex flex-col items-center justify-center gap-0.5"
              >
                <Keyboard className="w-4 h-4" />
                <span className="text-[10px] font-medium">Phím tắt</span>
              </button>
            </div>
          )}
        </nav>
      )}

      {/* Collapsible Asset Drawer (328px outside 76px rail, Section 2.3) */}
      {showDrawer && (
        <aside
          aria-label={`Bảng ${activeMeta.label}`}
          style={{
            backgroundColor: 'var(--cc-surface)',
            borderColor: 'var(--cc-border)',
            color: 'var(--cc-text-primary)',
          }}
          className={embedded ? 'flex-1 flex flex-col min-w-0 overflow-hidden' : 'w-[328px] shrink-0 border-r flex flex-col h-full overflow-hidden'}
        >
          {/* Drawer Header + Search */}
          <div className="p-2.5 border-b space-y-2 shrink-0" style={{ borderColor: 'var(--cc-border)' }}>
            {!embedded && (
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">{activeMeta.label}</span>
                {onToggleDrawer && (
                  <button
                    type="button"
                    aria-label="Thu gọn bảng"
                    onClick={() => onToggleDrawer(false)}
                    className="cursor-pointer p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 opacity-65 hover:opacity-100"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
            <div className="relative">
              <Search className="w-3.5 h-3.5 opacity-45 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Tìm kiếm ${activeMeta.label.toLowerCase()}...`}
                style={{
                  backgroundColor: 'var(--cc-surface-muted)',
                  borderColor: 'var(--cc-border)',
                  color: 'var(--cc-text-primary)',
                }}
                className="w-full text-xs pl-8 pr-2.5 py-1.5 rounded-lg border focus:border-[#00C4CC] outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {/* 01. PHƯƠNG TIỆN */}
            {activeTab === 'media' && (
              <>
                <div className="flex items-center justify-between gap-2 border-b pb-2" style={{ borderColor: 'var(--cc-border)' }}>
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => setMediaSubTab('uploaded')}
                      className={`cursor-pointer pb-1 border-b-2 transition-colors ${
                        mediaSubTab === 'uploaded'
                          ? 'font-extrabold border-[#00C4CC]'
                          : 'font-medium border-transparent opacity-65'
                      }`}
                    >
                      Đã tải lên ({uploadedMedia.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaSubTab('generated')}
                      className={`cursor-pointer pb-1 border-b-2 transition-colors ${
                        mediaSubTab === 'generated'
                          ? 'font-extrabold border-[#00C4CC]'
                          : 'font-medium border-transparent opacity-65'
                      }`}
                    >
                      Đã tạo ({generatedMedia.length})
                    </button>
                  </div>
                  <label className="cursor-pointer px-2.5 py-1 rounded-lg bg-[#090C14] dark:bg-white text-white dark:text-[#090C14] text-[11px] font-bold flex items-center gap-1 hover:opacity-90">
                    <Upload className="w-3 h-3" /> Tải lên
                    <input
                      type="file"
                      multiple
                      accept="video/*,audio/*,image/*"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.length) onImportFiles(e.target.files)
                        e.target.value = ''
                      }}
                    />
                  </label>
                </div>

                <label
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDragOver(false)
                    if (e.dataTransfer.files?.length) onImportFiles(e.dataTransfer.files)
                  }}
                  style={{
                    backgroundColor: dragOver ? 'rgba(0,196,204,0.12)' : 'var(--cc-surface-muted)',
                    borderColor: dragOver ? 'var(--cc-accent)' : 'var(--cc-border)',
                  }}
                  className="cursor-pointer block w-full border border-dashed rounded-xl p-4 text-center transition-colors"
                >
                  <Upload className="w-5 h-5 text-[#00C4CC] mx-auto mb-1" />
                  <div className="text-xs font-semibold">Thả tệp hoặc nhấn để tải lên</div>
                  <div className="text-[10px] opacity-65 mt-0.5">Video, âm thanh, hình ảnh{maxUploadMb ? ` · Tối đa ${maxUploadMb} MB/tệp` : ''}</div>
                  <input
                    type="file"
                    multiple
                    accept="video/*,audio/*,image/*"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) onImportFiles(e.target.files)
                      e.target.value = ''
                    }}
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  {(mediaSubTab === 'uploaded' ? uploadedMedia : generatedMedia)
                    .filter((m) => !search || m.name.toLowerCase().includes(search.toLowerCase()))
                    .map((asset) => {
                      const isAdded = usedMediaIds.has(asset.id)
                      const isError = asset.status === 'error'
                      return (
                        <div
                          key={asset.id}
                          style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: isError ? '#f43f5e' : 'var(--cc-border)' }}
                          className="group relative rounded-[8px] border overflow-hidden hover:border-[#00C4CC] transition-colors"
                        >
                          <div className="w-full h-[83px] bg-black/85 flex items-center justify-center overflow-hidden relative">
                            {asset.status === 'reading' || isError ? null : asset.thumbnail || asset.kind === 'image' ? (
                              <img src={asset.thumbnail || asset.src} alt={asset.name} className="w-full h-full object-cover" />
                            ) : asset.kind === 'video' ? (
                              <video src={asset.src} preload="metadata" className="w-full h-full object-cover" muted />
                            ) : (
                              <Volume2 className="w-5 h-5 text-[#00C4CC]" />
                            )}

                            {isAdded && (
                              <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-[#00C4CC] text-white text-[9px] font-bold flex items-center gap-0.5">
                                <Check className="w-2.5 h-2.5" /> Đã thêm
                              </span>
                            )}
                            {asset.status === 'reading' && (
                              <span className="absolute inset-0 bg-black/60 text-white text-[10px] flex items-center justify-center">
                                Đang đọc...
                              </span>
                            )}
                            {asset.status === 'ready' && asset.uploadStatus === 'uploading' && (
                              <span
                                title="Đang đồng bộ lên máy chủ ở chế độ nền — bạn vẫn có thể chỉnh sửa ngay"
                                className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/75 text-[#5ce8ee] text-[9px] font-semibold"
                              >
                                {typeof asset.uploadProgress === 'number' && asset.uploadProgress > 0
                                  ? `Đồng bộ ${asset.uploadProgress}%`
                                  : 'Đồng bộ...'}
                              </span>
                            )}
                            {asset.status === 'ready' && asset.uploadStatus === 'local-only' && (
                              <span
                                title={asset.errorMessage || 'Chưa đồng bộ lên máy chủ'}
                                className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/70 text-zinc-200 text-[9px]"
                              >
                                Chưa đồng bộ
                              </span>
                            )}
                            {isError && (
                              <span className="absolute inset-0 bg-rose-950/80 text-rose-200 text-[10px] flex flex-col items-center justify-center p-1 text-center gap-1">
                                <span>{asset.errorMessage || 'Lỗi nguồn'}</span>
                                {onRelinkMedia && (
                                  <label className="cursor-pointer px-1.5 py-0.5 rounded bg-white text-black text-[9px] font-bold flex items-center gap-0.5">
                                    <Link2 className="w-2.5 h-2.5" /> Liên kết lại
                                    <input
                                      type="file"
                                      className="hidden"
                                      onChange={(e) => {
                                        const f = e.target.files?.[0]
                                        if (f) onRelinkMedia(asset.id, f)
                                        e.target.value = ''
                                      }}
                                    />
                                  </label>
                                )}
                              </span>
                            )}
                            <span className="absolute bottom-1 left-1 px-1 py-0.2 rounded bg-black/75 text-[9px] font-mono text-white">
                              {asset.status === 'reading' ? '...' : formatAssetDurationBadge(asset.duration)}
                            </span>
                            {onDeleteMediaAsset && (
                              <button
                                type="button"
                                onClick={() => onDeleteMediaAsset(asset.id)}
                                title="Xóa khỏi thư viện"
                                className="cursor-pointer opacity-0 group-hover:opacity-100 absolute top-1 right-1 p-1 rounded bg-black/70 text-white hover:bg-rose-600 transition-opacity"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                          <div className="p-1.5 flex items-center justify-between gap-1">
                            <span className="text-[11px] truncate" title={asset.name}>{asset.name}</span>
                            <div className="flex items-center gap-1 shrink-0">
                              {asset.uploadStatus === 'local-only' && onRetryMedia && (
                                <button type="button" onClick={() => onRetryMedia(asset.id)} title={asset.errorMessage || "Thử lại"} aria-label={`Thử lại đồng bộ ${asset.name}`} className="cursor-pointer p-1 rounded bg-amber-500/20 text-amber-600">
                                  <RefreshCw className="w-3 h-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onInsertMediaToTimeline(asset)}
                                disabled={isError || asset.status === 'reading'}
                                aria-label={`Thêm ${asset.name} vào timeline`}
                                title={asset.status === 'reading' ? 'Đang đọc thời lượng tệp...' : 'Thêm vào timeline'}
                                className="cursor-pointer disabled:opacity-35 w-5 h-5 rounded bg-[#00C4CC] text-white flex items-center justify-center hover:brightness-110"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                </div>

                {mediaSubTab === 'generated' && generatedMedia.length === 0 && (
                  <div className="space-y-2 pt-2">
                    <div className="text-[11px] font-semibold opacity-70">Tạo cảnh thử nhanh</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          ['cyber-grid', 'Khung lưới Cyber'],
                          ['sunset-aurora', 'Hoàng hôn'],
                          ['green-screen', 'Phông xanh mẫu'],
                          ['countdown', 'Đếm ngược 03'],
                        ] as [ProceduralVideoTheme, string][]
                      ).map(([theme, label]) => (
                        <button
                          key={theme}
                          type="button"
                          onClick={() => handleGenerateSample(theme, label)}
                          style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                          className="cursor-pointer px-2 py-2 rounded-lg border text-left text-[11px] font-medium flex items-center justify-between hover:border-[#00C4CC]"
                        >
                          <span className="truncate">{label}</span>
                          <Plus className="w-3 h-3 text-[#00C4CC] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* 02. MẪU (P2) */}
            {activeTab === 'templates' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1">
                  {['Tất cả', 'Dành cho bạn', 'Thương mại', 'Biên tập chọn'].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setTemplateFilter(cat)}
                      className={`cursor-pointer px-2 py-1 rounded-lg text-[10px] font-semibold ${
                        templateFilter === cat ? 'bg-[#00C4CC] text-white' : 'opacity-75'
                      }`}
                      style={templateFilter === cat ? undefined : { backgroundColor: 'var(--cc-surface-muted)' }}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                <div className="space-y-2">
                  {LOCAL_TEMPLATES.filter((t) => (templateFilter === 'Tất cả' || t.category === templateFilter) && (!search || t.title.toLowerCase().includes(search.toLowerCase()))).map((tpl) => (
                    <div key={tpl.id} style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }} className="p-2.5 rounded-xl border flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold">{tpl.title}</div>
                        <div className="text-[10px] opacity-65">{tpl.category} · {tpl.duration} · {tpl.ratio}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onLoadTemplate?.(tpl.id)}
                        className="cursor-pointer px-2.5 py-1 rounded-lg bg-[#090C14] dark:bg-white text-white dark:text-[#090C14] text-[11px] font-semibold"
                      >
                        Dùng mẫu
                      </button>
                    </div>
                  ))}
                </div>
                <div className="p-2.5 rounded-xl border text-[10px] opacity-75" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}>
                  Kho mẫu trực tuyến CapCut cần kết nối dịch vụ đám mây ngoài. Các mẫu ở trên chạy hoàn toàn cục bộ.
                </div>
              </div>
            )}

            {/* 03. YẾU TỐ */}
            {activeTab === 'elements' && (
              <div className="space-y-3">
                <div className="text-[11px] font-semibold opacity-75">Nhãn dán & Khung đồ họa</div>
                <div className="grid grid-cols-2 gap-2">
                  {STICKER_PRESETS.filter((s) => !search || s.name.toLowerCase().includes(search.toLowerCase())).map((stk) => (
                    <button
                      key={stk.id}
                      type="button"
                      onClick={() => onAddStickerClip(stk.name, stk.svg, stk.id)}
                      style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                      className="cursor-pointer p-2.5 rounded-xl border hover:border-[#00C4CC] flex flex-col items-center gap-1.5 transition-colors"
                    >
                      <img src={`data:image/svg+xml;utf8,${encodeURIComponent(stk.svg)}`} alt={stk.name} className="h-11 w-full object-contain" />
                      <span className="text-[11px] font-medium">{stk.name}</span>
                    </button>
                  ))}
                </div>

                <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--cc-border)' }}>
                  <div className="text-[11px] font-semibold opacity-75">Kho hình ảnh & Nền dựng</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['cyber-grid', 'Cyber Studio'],
                        ['sunset-aurora', 'Hoàng hôn Aurora'],
                        ['green-screen', 'Phông xanh lá'],
                        ['countdown', 'Đếm ngược'],
                      ] as [ProceduralVideoTheme, string][]
                    ).map(([theme, label]) => (
                      <button
                        key={theme}
                        type="button"
                        onClick={() => handleGenerateSample(theme, label)}
                        style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                        className="cursor-pointer px-2 py-2 rounded-lg border text-left text-[11px] font-medium flex items-center justify-between hover:border-[#00C4CC]"
                      >
                        <span className="truncate">{label}</span>
                        <Plus className="w-3 h-3 text-[#00C4CC]" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 04. ÂM THANH (2 tabs + Preview Play without adding!) */}
            {activeTab === 'audio' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg" style={{ backgroundColor: 'var(--cc-surface-muted)' }}>
                  <button
                    type="button"
                    onClick={() => setAudioSubTab('music')}
                    className={`cursor-pointer py-1.5 rounded-md text-[11px] font-semibold ${audioSubTab === 'music' ? 'bg-[#00C4CC] text-white' : 'opacity-70'}`}
                  >
                    Âm nhạc
                  </button>
                  <button
                    type="button"
                    onClick={() => setAudioSubTab('sfx')}
                    className={`cursor-pointer py-1.5 rounded-md text-[11px] font-semibold ${audioSubTab === 'sfx' ? 'bg-[#00C4CC] text-white' : 'opacity-70'}`}
                  >
                    Hiệu ứng âm thanh
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={toggleVoiceoverRecord}
                    style={{ borderColor: 'var(--cc-border)', backgroundColor: recording ? '#f43f5e' : 'var(--cc-surface-muted)' }}
                    className={`cursor-pointer py-2 px-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 ${recording ? 'text-white' : ''}`}
                  >
                    {recording ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-[#00C4CC]" />}
                    {recording ? 'Dừng thu' : 'Thu giọng nói'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunAiTool('beats')}
                    style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}
                    className="cursor-pointer py-2 px-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1"
                  >
                    <Activity className="w-3.5 h-3.5 text-[#00C4CC]" /> Đánh nhịp
                  </button>
                </div>

                {micWarning && (
                  <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-[11px] text-amber-700 dark:text-amber-300">
                    {micWarning}
                  </div>
                )}

                <div className="space-y-1.5">
                  {filteredSfx.map((sfx) => {
                    const isPreviewing = previewAudioId === sfx.id
                    return (
                      <div
                        key={sfx.id}
                        style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                        className="flex items-center justify-between p-2 rounded-lg border"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <button
                            type="button"
                            onClick={() => handlePreviewAudio(sfx.id)}
                            aria-label={`Nghe thử ${sfx.name}`}
                            title="Nghe thử (không tự thêm vào timeline)"
                            className="cursor-pointer w-7 h-7 rounded-full bg-black/10 dark:bg-white/10 flex items-center justify-center shrink-0 hover:bg-[#00C4CC]/20"
                          >
                            {isPreviewing ? <Pause className="w-3.5 h-3.5 text-[#00C4CC]" /> : <Play className="w-3.5 h-3.5 text-[#00C4CC] ml-0.5" />}
                          </button>
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate">{sfx.name}</div>
                            <div className="text-[10px] opacity-65">{sfx.category} · {sfx.duration}s</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAddSfx(sfx.id, sfx.name)}
                          className="cursor-pointer px-2 py-1 rounded-lg bg-[#00C4CC]/15 hover:bg-[#00C4CC]/25 text-[#00A8B0] text-[11px] font-semibold flex items-center gap-1 shrink-0"
                        >
                          <Plus className="w-3 h-3" /> Thêm
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* 05. VĂN BẢN */}
            {activeTab === 'text' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onAddTextClip(undefined, 'Tiêu đề của bạn', { fontWeight: 800 }, 76)}
                    className="cursor-pointer py-2 px-2.5 rounded-lg bg-[#090C14] dark:bg-white text-white dark:text-[#090C14] font-bold text-xs flex items-center justify-center gap-1 hover:opacity-90"
                  >
                    <Plus className="w-3.5 h-3.5" /> Thêm tiêu đề
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddTextClip(undefined, 'Nội dung văn bản', { fontWeight: 500 }, 48)}
                    style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                    className="cursor-pointer py-2 px-2.5 rounded-lg border font-semibold text-xs flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#00C4CC]" /> Thêm nội dung
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg" style={{ backgroundColor: 'var(--cc-surface-muted)' }}>
                  {([
                    ['add', 'Mặc định'],
                    ['templates', 'Mẫu'],
                    ['effects', 'Hiệu ứng'],
                    ['tts', 'Đọc chữ'],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTextSubTab(id)}
                      className={`cursor-pointer py-1 rounded-md text-[10px] font-semibold ${textSubTab === id ? 'bg-[#00C4CC] text-white' : 'opacity-70'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {textSubTab === 'add' && (
                  <div className="space-y-2">
                    <div className="text-[11px] opacity-70">Chọn Thêm tiêu đề hoặc Thêm nội dung chính để sửa trực tiếp trong khung xem.</div>
                    <button
                      type="button"
                      onClick={() => onRunAiTool('autocaptions')}
                      style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                      className="cursor-pointer w-full py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Captions className="w-3.5 h-3.5 text-[#00C4CC]" /> Mở tạo phụ đề tự động
                    </button>
                  </div>
                )}

                {textSubTab === 'effects' && (
                  <div className="grid grid-cols-3 gap-1.5">
                    {TEXT_EFFECT_PRESETS.map((eff) => (
                      <button
                        key={eff.id}
                        type="button"
                        onClick={() => onApplyTextEffect(eff)}
                        style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                        className="cursor-pointer py-2 px-1 rounded-lg border text-center hover:border-[#00C4CC]"
                      >
                        <div className="text-sm font-extrabold" style={{ color: eff.patch.color || '#fff' }}>Aa</div>
                        <div className="text-[10px] opacity-75 mt-0.5">{eff.name}</div>
                      </button>
                    ))}
                  </div>
                )}

                {textSubTab === 'templates' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {CONCAT_TEXT_PRESETS.filter((p) => !search || p.name.toLowerCase().includes(search.toLowerCase())).slice(0, 24).map((preset) => {
                      const st = preset.style || {}
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => onAddTextClip(preset)}
                          style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                          className="cursor-pointer p-2 rounded-lg border text-left hover:border-[#00C4CC]"
                        >
                          <div className="text-xs font-bold truncate" style={{ color: (st.color as string) || 'inherit' }}>
                            {(st.content as string) || preset.name}
                          </div>
                          <div className="text-[10px] opacity-65 truncate">{preset.name}</div>
                        </button>
                      )
                    })}
                  </div>
                )}

                {textSubTab === 'tts' && (
                  <div className="p-2.5 rounded-xl border space-y-2" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
                    <div className="text-[11px] font-semibold">Chuyển văn bản thành giọng nói</div>
                    <textarea
                      rows={3}
                      value={ttsText}
                      onChange={(e) => setTtsText(e.target.value)}
                      style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }}
                      className="w-full text-xs p-2 rounded-lg border outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleTtsSpeakAndAdd}
                      disabled={ttsBusy}
                      className="cursor-pointer w-full py-1.5 rounded-lg bg-[#00C4CC] text-white text-xs font-semibold"
                    >
                      {ttsBusy ? 'Đang tạo giọng nói...' : 'Tạo giọng nói + chữ'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 06. PHỤ ĐỀ (4 tabs: Tự động, Thủ công, Tải tệp SRT/VTT/ASS/LRC, Lời bài hát) */}
            {activeTab === 'captions' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg" style={{ backgroundColor: 'var(--cc-surface-muted)' }}>
                  {([
                    ['auto', 'Tự động'],
                    ['manual', 'Thủ công'],
                    ['file', 'Tải tệp'],
                    ['lyrics', 'Lời bài hát'],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setCaptionSubTab(id)}
                      className={`cursor-pointer py-1 rounded-md text-[10px] font-semibold ${captionSubTab === id ? 'bg-[#00C4CC] text-white' : 'opacity-70'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {captionSubTab === 'auto' && (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => onRunAiTool('autocaptions')}
                      className="cursor-pointer w-full py-2.5 px-3 rounded-xl bg-[#090C14] dark:bg-white text-white dark:text-[#090C14] font-bold text-xs flex items-center justify-center gap-2"
                    >
                      <Captions className="w-4 h-4" /> Tạo phụ đề từ đoạn có tiếng (VAD)
                    </button>
                    <button
                      type="button"
                      onClick={toggleLiveDictation}
                      style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                      className="cursor-pointer w-full py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      {dictating ? <MicOff className="w-3.5 h-3.5 text-rose-500" /> : <Mic className="w-3.5 h-3.5 text-[#00C4CC]" />}
                      {dictating ? 'Dừng đọc chính tả' : 'Đọc trực tiếp thành phụ đề'}
                    </button>
                    {dictationLog && (
                      <div className="p-2 rounded-lg border text-[11px]" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}>
                        {dictationLog}
                      </div>
                    )}
                    <div className="text-[10px] opacity-65 leading-relaxed">
                      Phát hiện đoạn có tiếng (Audio VAD) xác định mốc thời gian nói cục bộ; nhận dạng câu chữ tự động hoàn chỉnh cần dịch vụ ASR ngoài.
                    </div>
                  </div>
                )}

                {captionSubTab === 'manual' && (
                  <div className="space-y-2.5">
                    <div className="p-2.5 rounded-xl border space-y-2" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
                      <div className="text-[11px] font-semibold">Thêm câu phụ đề mới</div>
                      <input
                        value={manualCapText}
                        onChange={(e) => setManualCapText(e.target.value)}
                        placeholder="Nhập câu phụ đề tiếng Việt..."
                        style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }}
                        className="w-full text-xs px-2 py-1.5 rounded-lg border outline-none"
                      />
                      <div className="grid grid-cols-2 gap-2 text-[10px]">
                        <label className="space-y-0.5">
                          <span>Bắt đầu (giây)</span>
                          <input type="number" step={0.1} min={0} value={manualCapStart} onChange={(e) => setManualCapStart(Math.max(0, Number(e.target.value) || 0))} style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }} className="w-full px-2 py-1 rounded border" />
                        </label>
                        <label className="space-y-0.5">
                          <span>Thời lượng (giây)</span>
                          <input type="number" step={0.1} min={0.2} value={manualCapDur} onChange={(e) => setManualCapDur(Math.max(0.2, Number(e.target.value) || 0.2))} style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }} className="w-full px-2 py-1 rounded border" />
                        </label>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (!manualCapText.trim()) return
                          onAddManualCaption?.(manualCapStart, manualCapDur, manualCapText.trim())
                          setManualCapStart(Number((manualCapStart + manualCapDur).toFixed(2)))
                          setManualCapText('')
                        }}
                        className="cursor-pointer w-full py-1.5 rounded-lg bg-[#00C4CC] text-white text-xs font-semibold"
                      >
                        Thêm phụ đề
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {captionClips.map((cap, idx) => (
                        <div key={cap.id} style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }} className="p-2 rounded-lg border space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono opacity-70">
                            <span>{cap.start.toFixed(2)}s → {(cap.start + cap.duration).toFixed(2)}s</span>
                            <div className="flex items-center gap-1">
                              {onSplitCaptionClip && (
                                <button type="button" onClick={() => onSplitCaptionClip(cap.id)} className="cursor-pointer px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 hover:text-[#00C4CC]">Tách</button>
                              )}
                              {onMergeCaptionClips && idx < captionClips.length - 1 && (
                                <button type="button" onClick={() => onMergeCaptionClips(cap.id, captionClips[idx + 1].id)} className="cursor-pointer px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 hover:text-[#00C4CC]">Ghép</button>
                              )}
                            </div>
                          </div>
                          <input
                            value={cap.text?.content || ''}
                            onChange={(e) => onUpdateClip?.(cap.id, { name: e.target.value.slice(0, 22) || 'Phụ đề', text: { ...(cap.text!), content: e.target.value } })}
                            style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }}
                            className="w-full text-xs px-2 py-1 rounded border"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {captionSubTab === 'file' && (
                  <div className="space-y-2.5 p-2.5 rounded-xl border" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
                    <div className="text-xs font-semibold">Tải lên tệp phụ đề</div>
                    <div className="text-[10px] opacity-70">Hỗ trợ SRT, VTT, ASS và LRC (UTF-8 tiếng Việt).</div>
                    <label className="cursor-pointer w-full py-2 px-3 rounded-lg bg-[#090C14] dark:bg-white text-white dark:text-[#090C14] text-xs font-semibold flex items-center justify-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" /> Tải tệp .SRT / .VTT / .ASS / .LRC
                      <input
                        type="file"
                        accept=".srt,.vtt,.ass,.lrc,.txt"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0]
                          if (f) onImportSrt(await f.text(), f.name)
                          e.target.value = ''
                        }}
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      <button type="button" onClick={() => onExportCaptions('srt')} style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }} className="cursor-pointer py-1.5 rounded-lg border text-[11px] font-semibold text-[#00A8B0] flex items-center justify-center gap-1">
                        <Download className="w-3 h-3" /> Xuất .SRT
                      </button>
                      <button type="button" onClick={() => onExportCaptions('vtt')} style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }} className="cursor-pointer py-1.5 rounded-lg border text-[11px] font-semibold text-[#00A8B0] flex items-center justify-center gap-1">
                        <Download className="w-3 h-3" /> Xuất .VTT
                      </button>
                    </div>
                  </div>
                )}

                {captionSubTab === 'lyrics' && (
                  <div className="space-y-2 p-2.5 rounded-xl border text-xs" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
                    <div className="font-semibold">Lời bài hát tự động</div>
                    <p className="text-[11px] opacity-75">Nhập tệp lời bài hát .LRC có mốc thời gian để đồng bộ theo nhạc nền.</p>
                    <label className="cursor-pointer w-full py-2 px-3 rounded-lg bg-[#00C4CC] text-white text-xs font-semibold flex items-center justify-center gap-1.5">
                      <Music2 className="w-3.5 h-3.5" /> Chọn tệp .LRC
                      <input
                        type="file"
                        accept=".lrc,.txt"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0]
                          if (f) onImportSrt(await f.text(), f.name)
                          e.target.value = ''
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>
            )}

            {/* 07. BẢN CHÉP LỜI (Transcript, P2) */}
            {activeTab === 'transcript' && (
              <div className="space-y-3">
                <div className="p-2.5 rounded-xl border space-y-2" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">Ngôn ngữ nói</span>
                    <select
                      value={transcriptLang}
                      onChange={(e) => setTranscriptLang(e.target.value as 'vi-VN' | 'en-US')}
                      style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }}
                      className="text-[11px] px-2 py-1 rounded border"
                    >
                      <option value="vi-VN">Tiếng Việt</option>
                      <option value="en-US">English</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => onExtractTranscript?.(transcriptLang)}
                    className="cursor-pointer w-full py-2 rounded-lg bg-[#090C14] dark:bg-white text-white dark:text-[#090C14] text-xs font-bold"
                  >
                    Tạo bản chép lời từ phụ đề / âm thanh
                  </button>
                  <div className="text-[10px] opacity-65">
                    Chọn từ để tua đến đúng thời điểm. Đánh dấu từ rồi bấm Xác nhận cắt để xóa đoạn tương ứng (có Hoàn tác).
                  </div>
                </div>

                {(project?.transcript || []).length > 0 ? (
                  <>
                    <div className="p-2.5 rounded-xl border flex flex-wrap gap-1.5 leading-relaxed" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
                      {(project?.transcript || []).map((w: TranscriptWord) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => onSeekTo?.(w.start)}
                          onDoubleClick={() => onToggleTranscriptWordCut?.(w.id)}
                          title={`${w.start.toFixed(2)}s – ${w.end.toFixed(2)}s (Nháy đúp để đánh dấu cắt)`}
                          className={`cursor-pointer px-1.5 py-0.5 rounded text-xs transition-colors ${
                            w.markedForCut
                              ? 'bg-rose-500/20 text-rose-600 line-through'
                              : 'hover:bg-[#00C4CC]/20'
                          }`}
                        >
                          {w.text}
                        </button>
                      ))}
                    </div>
                    {(project?.transcript || []).some((w) => w.markedForCut) && onCommitTranscriptCuts && (
                      <button
                        type="button"
                        onClick={onCommitTranscriptCuts}
                        className="cursor-pointer w-full py-2 rounded-lg bg-rose-600 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <Scissors className="w-3.5 h-3.5" /> Xác nhận cắt các từ đã chọn
                      </button>
                    )}
                  </>
                ) : (
                  <div className="text-[11px] opacity-65 text-center py-4">
                    Chưa có bản chép lời. Hãy tạo từ phụ đề hoặc phân tích âm thanh ở trên.
                  </div>
                )}
              </div>
            )}

            {/* 08. HIỆU ỨNG */}
            {activeTab === 'effects' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg" style={{ backgroundColor: 'var(--cc-surface-muted)' }}>
                  <button
                    type="button"
                    onClick={() => setEffectGroup('video')}
                    className={`cursor-pointer py-1 rounded-md text-[11px] font-semibold ${effectGroup === 'video' ? 'bg-[#00C4CC] text-white' : 'opacity-70'}`}
                  >
                    Hiệu ứng video
                  </button>
                  <button
                    type="button"
                    onClick={() => setEffectGroup('body')}
                    className={`cursor-pointer py-1 rounded-md text-[11px] font-semibold ${effectGroup === 'body' ? 'bg-[#00C4CC] text-white' : 'opacity-70'}`}
                  >
                    Hiệu ứng cơ thể
                  </button>
                </div>

                <div className="flex flex-wrap gap-1">
                  {effectCategories.slice(0, 7).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setEffectCategory(cat)}
                      className={`cursor-pointer px-2 py-0.5 rounded text-[10px] font-semibold ${effectCategory === cat ? 'bg-[#00C4CC] text-white' : 'opacity-75'}`}
                      style={effectCategory === cat ? undefined : { backgroundColor: 'var(--cc-surface-muted)' }}
                    >
                      {cat === 'All' ? 'Tất cả' : cat}
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5">
                  {filteredEffects.map((eff) => (
                    <div key={eff.id} style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }} className="p-2 rounded-lg border flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-md bg-gradient-to-br from-[#00C4CC]/30 via-purple-500/25 to-rose-500/25 flex items-center justify-center shrink-0">
                          <Sparkles className="w-3.5 h-3.5 text-[#00C4CC]" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{eff.name}</div>
                          <div className="text-[10px] opacity-65 truncate">{eff.category}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {selectedClip && (
                          <button type="button" onClick={() => onApplyEffect(eff, false)} className="cursor-pointer px-2 py-1 rounded bg-[#00C4CC]/15 text-[#00A8B0] text-[10px] font-semibold">
                            Clip
                          </button>
                        )}
                        <button type="button" onClick={() => onApplyEffect(eff, true)} className="cursor-pointer p-1 rounded bg-black/5 dark:bg-white/10" title="Thêm vào hàng hiệu ứng">
                          <SquarePlus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 09. CHUYỂN TIẾP (Draggable to A|B junction + click fallback, Section 4.4) */}
            {activeTab === 'transitions' && (
              <div className="space-y-3">
                <div className="p-2.5 rounded-xl border text-[11px] leading-relaxed" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
                  Kéo thẻ chuyển tiếp thả vào điểm nối giữa 2 clip liền nhau trên timeline, hoặc nhấn trực tiếp để áp vào điểm nối kế tiếp của clip đang chọn.
                </div>
                <div className="flex flex-wrap gap-1">
                  {['Tất cả', 'Basic', 'Movement', 'Light', 'Glitch', 'Wipe'].map((grp) => (
                    <button
                      key={grp}
                      type="button"
                      onClick={() => setTransitionGroup(grp)}
                      className={`cursor-pointer px-2 py-0.5 rounded text-[10px] font-semibold ${transitionGroup === grp ? 'bg-[#00C4CC] text-white' : 'opacity-75'}`}
                      style={transitionGroup === grp ? undefined : { backgroundColor: 'var(--cc-surface-muted)' }}
                    >
                      {grp}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {TRANSITION_PRESETS.filter(
                    (t) =>
                      (transitionGroup === 'Tất cả' || t.category === transitionGroup) &&
                      (!search || t.name.toLowerCase().includes(search.toLowerCase()))
                  ).map((tr) => {
                    const TIcon = getTransitionIcon(tr.id)
                    return (
                      <button
                        key={tr.id}
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/x-capcut-transition', JSON.stringify({ id: tr.id, name: tr.name }))
                          e.dataTransfer.effectAllowed = 'copy'
                          onStartTransitionDrag?.(tr)
                        }}
                        onDragEnd={() => onStartTransitionDrag?.(null)}
                        onClick={() => onApplyTransition(tr.id, tr.name)}
                        style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                        className="cursor-grab active:cursor-grabbing p-2.5 rounded-lg border hover:border-[#00C4CC] text-left flex items-center gap-2 transition-colors"
                      >
                        <div className="w-7 h-7 rounded bg-black/5 dark:bg-white/10 flex items-center justify-center shrink-0">
                          <TIcon className="w-3.5 h-3.5 text-[#00C4CC]" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{tr.name}</div>
                          <div className="text-[10px] opacity-65 truncate">{tr.category}</div>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* 10. BỘ LỌC */}
            {activeTab === 'filters' && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg" style={{ backgroundColor: 'var(--cc-surface-muted)' }}>
                  {([
                    ['all', 'Xem tất cả'],
                    ['featured', 'Nổi bật'],
                    ['seasonal', 'Theo mùa'],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setFilterGroup(id)}
                      className={`cursor-pointer py-1 rounded-md text-[10px] font-semibold ${filterGroup === id ? 'bg-[#00C4CC] text-white' : 'opacity-70'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {selectedClip?.filterId && onUpdateFilterIntensity && (
                  <div className="p-2 rounded-lg border space-y-1" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
                    <div className="flex justify-between text-[11px]">
                      <span>Cường độ bộ lọc</span>
                      <span className="font-mono">{selectedClip.filterIntensity}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={selectedClip.filterIntensity}
                      onChange={(e) => onUpdateFilterIntensity(Number(e.target.value))}
                      className="w-full accent-[#00C4CC] h-1.5"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onApplyFilter('', 'Gốc')}
                    style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                    className="cursor-pointer p-2 rounded-lg border text-left hover:border-[#00C4CC]"
                  >
                    <div className="h-10 rounded mb-1.5 bg-gradient-to-br from-sky-500 via-amber-400 to-rose-500" />
                    <div className="text-xs font-semibold">Gốc</div>
                    <div className="text-[10px] opacity-65">Xóa bộ lọc</div>
                  </button>
                  {filteredFilters.map((flt) => (
                    <button
                      key={flt.id}
                      type="button"
                      onClick={() => onApplyFilter(flt.id, flt.name)}
                      style={{
                        backgroundColor: selectedClip?.filterId === flt.id ? 'rgba(0,196,204,0.14)' : 'var(--cc-surface-muted)',
                        borderColor: selectedClip?.filterId === flt.id ? 'var(--cc-accent)' : 'var(--cc-border)',
                      }}
                      className="cursor-pointer p-2 rounded-lg border text-left transition-colors"
                    >
                      <div className="h-10 rounded mb-1.5 bg-gradient-to-br from-sky-500 via-amber-400 to-rose-500" style={{ filter: getFilterCss(flt.id, 100) }} />
                      <div className="text-xs font-medium truncate">{flt.name}</div>
                      <div className="text-[10px] opacity-65 truncate">{flt.category}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 11. BỘ CÔNG CỤ THƯƠNG HIỆU (P2) */}
            {activeTab === 'brand' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={brandSpace}
                    onChange={(e) => setBrandSpace(e.target.value)}
                    style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                    className="flex-1 text-xs px-2 py-1.5 rounded-lg border"
                  >
                    <option value="Không gian cá nhân">Không gian cá nhân</option>
                    <option value="Thương hiệu mẫu">Thương hiệu mẫu (Chỉ đọc)</option>
                  </select>
                  <button
                    type="button"
                    disabled={brandSpace !== 'Không gian cá nhân'}
                    onClick={() => onAddBrandColor?.(brandColorPick)}
                    className="cursor-pointer disabled:opacity-40 px-2.5 py-1.5 rounded-lg bg-[#090C14] dark:bg-white text-white dark:text-[#090C14] text-xs font-bold"
                  >
                    Tạo
                  </button>
                </div>

                <div className="p-2.5 rounded-xl border space-y-2" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
                  <div className="text-xs font-semibold">Bảng màu thương hiệu</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(project?.brandColors || ['#090C14', '#00C4CC', '#F2F5F7']).map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => onAddColorClip(`Màu thương hiệu ${hex}`, hex)}
                        title={`Thêm nền ${hex}`}
                        style={{ backgroundColor: hex }}
                        className="cursor-pointer w-8 h-8 rounded-lg border border-black/15"
                      />
                    ))}
                    <input type="color" value={brandColorPick} onChange={(e) => setBrandColorPick(e.target.value)} className="w-8 h-8 rounded cursor-pointer bg-transparent" />
                  </div>
                </div>

                <div className="p-2.5 rounded-xl border text-[10px] opacity-75" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
                  Đồng bộ bộ thương hiệu nhóm cần tài khoản đám mây. Các màu đã tạo ở trên được lưu cục bộ theo dự án.
                </div>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  )
}
