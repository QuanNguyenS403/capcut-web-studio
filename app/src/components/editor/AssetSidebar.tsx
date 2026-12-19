import React, { useMemo, useRef, useState } from 'react'
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  AudioLines,
  Captions,
  Disc,
  Download,
  Film,
  Filter,
  Layers,
  Mic,
  MicOff,
  Music2,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  SquarePlus,
  Sticker,
  Type,
  Upload,
  Volume2,
  Wand2,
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
import type { Clip, MediaAsset, TextStyleConfig } from '../../types/editor'

export type SidebarTab =
  | 'media'
  | 'audio'
  | 'text'
  | 'stickers'
  | 'effects'
  | 'transitions'
  | 'filters'
  | 'captions'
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
  selectedClip: Clip | null
  embedded?: boolean
  activeTab?: SidebarTab
  onTabChange?: (tab: SidebarTab) => void
  onImportFiles: (files: FileList) => void
  onAddMediaAsset: (asset: MediaAsset) => void
  onInsertMediaToTimeline: (asset: MediaAsset) => void
  onAddColorClip: (name: string, color: string) => void
  onAddTextClip: (preset?: CatalogTextPreset, customContent?: string, effectPatch?: Partial<TextStyleConfig>) => void
  onApplyTextEffect: (preset: TextEffectPreset) => void
  onAddTtsClip: (text: string, audioAsset: MediaAsset) => void
  onImportSrt: (captionText: string) => void
  onExportCaptions: (format: 'srt' | 'vtt') => void
  onAddStickerClip: (name: string, svg: string, id: string) => void
  onApplyFilter: (filterId: string, name: string) => void
  onApplyEffect: (effect: CatalogEffect, asTrackClip: boolean) => void
  onApplyTransition: (transitionId: string, name: string) => void
  onRunAiTool: (tool: 'chroma' | 'cutout' | 'reframe' | 'enhance' | 'vocal' | 'beats' | 'autocaptions') => void
}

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
const TABS = SIDEBAR_TABS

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

export const AssetSidebar: React.FC<AssetSidebarProps> = ({
  media,
  selectedClip,
  embedded = false,
  activeTab: controlledTab,
  onTabChange,
  onImportFiles,
  onAddMediaAsset,
  onInsertMediaToTimeline,
  onAddColorClip,
  onAddTextClip,
  onApplyTextEffect,
  onAddTtsClip,
  onImportSrt,
  onExportCaptions,
  onAddStickerClip,
  onApplyFilter,
  onApplyEffect,
  onApplyTransition,
  onRunAiTool,
}) => {
  const [internalTab, setInternalTab] = useState<SidebarTab>('media')
  const activeTab = controlledTab ?? internalTab
  const setActiveTab = (tab: SidebarTab) => {
    setInternalTab(tab)
    onTabChange?.(tab)
  }
  const [search, setSearch] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [audioSubTab, setAudioSubTab] = useState<'all' | 'music' | 'sfx'>('all')
  const [textCategory, setTextCategory] = useState('All')
  const [effectCategory, setEffectCategory] = useState('All')
  const [recording, setRecording] = useState(false)
  const [dictating, setDictating] = useState(false)
  const [dictationLog, setDictationLog] = useState('')
  const [ttsText, setTtsText] = useState('Welcome to CapCut Web Studio with all Pro tools unlocked!')
  const [ttsBusy, setTtsBusy] = useState(false)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const speechRecRef = useRef<any>(null)

  const effectCategories = useMemo(() => {
    const cats = new Set<string>(['All'])
    VIDEO_EFFECT_PRESETS.forEach((e) => cats.add(e.category))
    return Array.from(cats)
  }, [])

  const textCategories = useMemo(() => {
    const cats = new Set<string>(['All'])
    CONCAT_TEXT_PRESETS.forEach((p) => cats.add(p.language))
    return Array.from(cats)
  }, [])

  const filteredEffects = useMemo(() => {
    return VIDEO_EFFECT_PRESETS.filter((e) => {
      if (effectCategory !== 'All' && e.category !== effectCategory) return false
      if (search && !e.name.toLowerCase().includes(search.toLowerCase()) && !e.category.toLowerCase().includes(search.toLowerCase())) {
        return false
      }
      return true
    })
  }, [search, effectCategory])

  const filteredFilters = useMemo(() => {
    return FILTER_PRESETS.filter((f) =>
      !search || f.name.toLowerCase().includes(search.toLowerCase()) || f.category.toLowerCase().includes(search.toLowerCase())
    )
  }, [search])

  const filteredTextPresets = useMemo(() => {
    return CONCAT_TEXT_PRESETS.filter((p) => {
      if (textCategory !== 'All' && p.language !== textCategory) return false
      if (search && !p.name.toLowerCase().includes(search.toLowerCase()) && !p.language.toLowerCase().includes(search.toLowerCase())) {
        return false
      }
      return true
    })
  }, [search, textCategory])

  const filteredSfx = useMemo(() => {
    return SFX_CATALOG.filter((s) => {
      if (audioSubTab === 'music' && s.category !== 'Music') return false
      if (audioSubTab === 'sfx' && s.category === 'Music') return false
      if (search && !s.name.toLowerCase().includes(search.toLowerCase()) && !s.category.toLowerCase().includes(search.toLowerCase())) {
        return false
      }
      return true
    })
  }, [search, audioSubTab])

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
      createdAt: new Date().toISOString(),
    }
    onAddMediaAsset(asset)
    onInsertMediaToTimeline(asset)
  }

  const toggleVoiceoverRecord = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop()
      setRecording(false)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      chunksRef.current = []
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data)
      }
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' })
        const file = new File([blob], `voiceover-${Date.now()}.webm`, { type: 'audio/webm' })
        const uploaded = await uploadMediaLocally(file)
        let dur = 4
        try {
          dur = await new Promise<number>((resolve) => {
            const a = document.createElement('audio')
            a.src = uploaded.url
            a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) && a.duration > 0 ? Number(a.duration.toFixed(2)) : 4)
            a.onerror = () => resolve(4)
          })
        } catch {}
        const peaks = await extractAudioWaveformPeaks(uploaded.url, 48)
        const asset: MediaAsset = {
          id: `voiceover-${Date.now()}`,
          name: `Voiceover ${new Date().toLocaleTimeString()}`,
          kind: 'audio',
          src: uploaded.url,
          duration: dur,
          waveform: peaks || Array.from({ length: 36 }, (_, i) => 0.2 + Math.abs(Math.sin(i * 0.7)) * 0.7),
          storedLocally: uploaded.storedLocally,
          createdAt: new Date().toISOString(),
        }
        onAddMediaAsset(asset)
        onInsertMediaToTimeline(asset)
      }
      recorderRef.current = rec
      rec.start()
      setRecording(true)
    } catch {
      handleAddSfx('sfx-bell', 'Voiceover Marker Tone')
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
      // Fallback: browser SpeechSynthesis + local WebAudio WAV data URI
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
      setDictationLog('Browser live SpeechRecognition unavailable — use Auto Captions (Audio VAD) or Import .SRT/.VTT.')
      return
    }
    const rec = new Rec()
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

  return (
    <aside
      className={
        embedded
          ? 'w-full h-full bg-[#141418] flex overflow-hidden select-none'
          : 'w-[344px] shrink-0 bg-[#18181c] border-r border-white/[0.08] flex h-full overflow-hidden select-none'
      }
    >
      {/* Official CapCut Left Icon Rail (hidden in mobile embedded bottom-sheet mode) */}
      {!embedded && (
        <nav className="w-[74px] shrink-0 bg-[#111113] border-r border-white/[0.08] flex flex-col items-center py-2 px-1 gap-1 overflow-y-auto">
          {TABS.map((tab) => {
            const Icon = tab.icon
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id)
                  setSearch('')
                }}
                className={`cursor-pointer w-full py-1.5 px-1 rounded-lg flex flex-col items-center justify-center gap-1 transition-colors ${
                  active
                    ? 'bg-[#00C4CC]/15 text-[#00E5FF] border border-[#00C4CC]/35'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#222227] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="text-[10px] font-medium leading-none whitespace-nowrap">{tab.label}</span>
              </button>
            )
          })}
        </nav>
      )}

      {/* Drawer Content */}
      <div className={`flex-1 flex flex-col min-w-0 overflow-hidden ${embedded ? 'bg-[#141418]' : 'bg-[#18181c]'}`}>
        <div className="p-2.5 border-b border-white/[0.08] flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${activeTab}...`}
              className="w-full bg-[#111113] text-xs text-zinc-100 placeholder:text-zinc-500 pl-8 pr-2.5 py-1.5 rounded-md border border-white/[0.08] focus:border-[#00E5FF] outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
          {activeTab === 'media' && (
            <>
              <label
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragOver(true)
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragOver(false)
                  if (e.dataTransfer.files?.length) onImportFiles(e.dataTransfer.files)
                }}
                className={`cursor-pointer block w-full border border-dashed rounded-xl p-4 text-center transition-colors ${
                  dragOver
                    ? 'border-[#00E5FF] bg-[#00C4CC]/15'
                    : 'border-[#00C4CC]/40 hover:border-[#00E5FF] bg-[#00C4CC]/5 hover:bg-[#00C4CC]/10'
                }`}
              >
                <Upload className="w-5 h-5 text-[#00E5FF] mx-auto mb-1.5" />
                <div className="text-xs font-semibold text-white">Import or Drop Media</div>
                <div className="text-[11px] text-zinc-400 mt-0.5">Video, Audio & Images (Workspace Isolated)</div>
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

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Project Media ({media.length})
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {media
                    .filter((m) => !search || m.name.toLowerCase().includes(search.toLowerCase()))
                    .map((asset) => (
                      <div
                        key={asset.id}
                        className="group relative rounded-lg bg-[#222227] border border-white/[0.08] overflow-hidden hover:border-[#00E5FF]/50 transition-colors"
                      >
                        <div className="aspect-video bg-[#111113] flex items-center justify-center overflow-hidden relative">
                          {asset.thumbnail ? (
                            <img src={asset.thumbnail} alt={asset.name} className="w-full h-full object-cover" />
                          ) : asset.kind === 'video' ? (
                            <video src={asset.src} className="w-full h-full object-cover" muted />
                          ) : (
                            <Volume2 className="w-5 h-5 text-[#00E5FF]" />
                          )}
                          <span className="absolute bottom-1 left-1 px-1 py-0.2 rounded bg-black/70 text-[9px] font-mono text-zinc-200">
                            {asset.duration.toFixed(1)}s
                          </span>
                        </div>
                        <div className="p-1.5 flex items-center justify-between gap-1">
                          <span className="text-[11px] text-zinc-200 truncate">{asset.name}</span>
                          <button
                            onClick={() => onInsertMediaToTimeline(asset)}
                            aria-label={`Add ${asset.name} to timeline`}
                            title="Add to Timeline"
                            className="cursor-pointer shrink-0 w-5 h-5 rounded bg-[#00E5FF] text-[#111113] flex items-center justify-center hover:brightness-110"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Stock & Canvas Backgrounds
                </div>
                <div className="grid grid-cols-2 gap-1.5 mb-2">
                  {(
                    [
                      ['cyber-grid', 'Cyber Studio 4K'],
                      ['sunset-aurora', 'Sunset Aurora'],
                      ['green-screen', 'Green Screen Demo'],
                      ['countdown', 'Countdown Intro'],
                    ] as [ProceduralVideoTheme, string][]
                  ).map(([theme, label]) => (
                    <button
                      key={theme}
                      onClick={() => handleGenerateSample(theme, label)}
                      className="cursor-pointer px-2 py-2 rounded-lg bg-[#222227] hover:bg-zinc-700/70 border border-white/[0.08] text-left text-[11px] font-medium text-zinc-200 flex items-center justify-between"
                    >
                      <span className="truncate">{label}</span>
                      <Plus className="w-3 h-3 text-[#00E5FF] shrink-0" />
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    ['Obsidian', '#111113'],
                    ['Pure Black', '#000000'],
                    ['CapCut Cyan', '#00C4CC'],
                    ['Studio White', '#ffffff'],
                  ].map(([name, hex]) => (
                    <button
                      key={name}
                      onClick={() => onAddColorClip(`${name} Matte`, hex)}
                      title={`Add ${name} solid background`}
                      className="cursor-pointer rounded-lg p-1 bg-[#222227] border border-white/[0.08] hover:border-[#00E5FF]/50 flex flex-col items-center gap-1"
                    >
                      <span className="w-full h-5 rounded" style={{ backgroundColor: hex }} />
                      <span className="text-[9px] text-zinc-300 truncate w-full text-center">{name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'audio' && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={toggleVoiceoverRecord}
                  className={`cursor-pointer py-2 px-2.5 rounded-lg font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors ${
                    recording
                      ? 'bg-rose-500 text-white animate-pulse'
                      : 'bg-[#222227] hover:bg-zinc-700/70 text-[#00E5FF] border border-[#00C4CC]/35'
                  }`}
                >
                  {recording ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  {recording ? 'Stop Rec' : 'Voiceover'}
                </button>
                <button
                  onClick={() => onRunAiTool('beats')}
                  className="cursor-pointer py-2 px-2.5 rounded-lg bg-[#222227] hover:bg-zinc-700/70 text-amber-300 border border-amber-400/30 font-semibold text-xs flex items-center justify-center gap-1.5"
                >
                  <Activity className="w-3.5 h-3.5" /> Beat Marker
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1 bg-[#111113] p-1 rounded-lg">
                {(
                  [
                    ['all', 'All'],
                    ['music', 'Music'],
                    ['sfx', 'Sound Effects'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => setAudioSubTab(id)}
                    className={`cursor-pointer py-1 rounded text-[11px] font-medium ${
                      audioSubTab === id ? 'bg-[#00C4CC] text-[#111113] font-semibold' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                {filteredSfx.map((sfx) => (
                  <div
                    key={sfx.id}
                    className="flex items-center justify-between p-2 rounded-lg bg-[#222227] border border-white/[0.08] hover:border-[#00E5FF]/40"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded bg-[#111113] flex items-center justify-center shrink-0">
                        {sfx.category === 'Music' ? (
                          <Music2 className="w-3.5 h-3.5 text-[#00E5FF]" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-zinc-100 truncate">{sfx.name}</div>
                        <div className="text-[10px] text-zinc-400">{sfx.category} · {sfx.duration}s</div>
                      </div>
                    </div>
                    <button
                      onClick={() => handleAddSfx(sfx.id, sfx.name)}
                      className="cursor-pointer px-2 py-1 rounded bg-[#00C4CC]/15 hover:bg-[#00C4CC]/30 text-[#00E5FF] text-[11px] font-medium flex items-center gap-1 shrink-0"
                    >
                      <Plus className="w-3 h-3" /> Add
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {activeTab === 'text' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => onAddTextClip()}
                  className="cursor-pointer py-2 px-2.5 rounded-lg bg-gradient-to-r from-[#00C4CC] to-[#00E5FF] text-[#111113] font-bold text-xs flex items-center justify-center gap-1.5 hover:brightness-110"
                >
                  <Plus className="w-3.5 h-3.5" /> Default Text
                </button>
                <button
                  onClick={() => onRunAiTool('autocaptions')}
                  className="cursor-pointer py-2 px-2.5 rounded-lg bg-[#222227] text-zinc-100 border border-white/10 font-medium text-xs flex items-center justify-center gap-1.5 hover:bg-zinc-700/70"
                >
                  <Captions className="w-3.5 h-3.5 text-[#00E5FF]" /> Auto Captions
                </button>
              </div>

              {/* Text-to-Speech Generator (Text + Audible WAV) */}
              <div className="p-2.5 rounded-xl bg-[#222227] border border-white/[0.08] space-y-2">
                <div className="text-[11px] font-semibold text-zinc-200 flex items-center justify-between">
                  <span>Text-to-Speech (Audio + Subtitle)</span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#00C4CC]/15 text-[#00E5FF]">LOCAL WAV</span>
                </div>
                <textarea
                  rows={2}
                  value={ttsText}
                  onChange={(e) => setTtsText(e.target.value)}
                  className="w-full bg-[#111113] text-xs text-zinc-100 p-2 rounded border border-white/[0.08] outline-none focus:border-[#00E5FF]"
                />
                <button
                  onClick={handleTtsSpeakAndAdd}
                  disabled={ttsBusy}
                  className="cursor-pointer w-full py-1.5 rounded-lg bg-[#00C4CC]/20 hover:bg-[#00C4CC]/30 border border-[#00C4CC]/40 text-xs font-semibold text-[#00E5FF]"
                >
                  {ttsBusy ? 'Synthesizing Speech...' : 'Speak & Add Text + Audio'}
                </button>
              </div>

              {/* Text Effects Presets */}
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Text Effects
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {TEXT_EFFECT_PRESETS.map((eff) => (
                    <button
                      key={eff.id}
                      onClick={() => onApplyTextEffect(eff)}
                      className="cursor-pointer py-1.5 px-1 rounded-lg bg-[#111113] hover:bg-[#222227] border border-white/[0.08] text-center"
                      title={`Apply ${eff.name} text style`}
                    >
                      <div
                        className="text-xs font-extrabold"
                        style={{
                          color: eff.patch.color || '#ffffff',
                          textShadow: eff.patch.shadowColor ? `0 0 6px ${eff.patch.shadowColor}` : undefined,
                          WebkitTextStroke: eff.patch.strokeWidth ? `0.7px ${eff.patch.strokeColor || '#000'}` : undefined,
                        }}
                      >
                        Aa
                      </div>
                      <div className="text-[9px] text-zinc-400 mt-0.5">{eff.name}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Categorized Text Templates */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Text Templates ({filteredTextPresets.length})
                </div>
                <div className="flex flex-wrap gap-1">
                  {textCategories.slice(0, 7).map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setTextCategory(cat)}
                      className={`cursor-pointer px-2 py-0.5 rounded text-[10px] font-medium ${
                        textCategory === cat ? 'bg-[#00C4CC] text-[#111113] font-semibold' : 'bg-[#222227] text-zinc-400 hover:text-white'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {filteredTextPresets.map((preset) => {
                    const st = preset.style || {}
                    return (
                      <button
                        key={preset.id}
                        onClick={() => onAddTextClip(preset)}
                        className="cursor-pointer p-2 rounded-lg bg-[#222227] hover:bg-zinc-700/70 border border-white/[0.08] hover:border-[#00E5FF]/40 text-left transition-colors"
                      >
                        <div
                          className="text-xs truncate"
                          style={{
                            fontFamily: (st.fontFamily as string) || 'Inter Variable, sans-serif',
                            fontWeight: Number(st.fontWeight) || 700,
                            color: (st.color as string) || '#ffffff',
                            WebkitTextStroke: st.strokeWidth ? `0.6px ${(st.strokeColor as string) || '#000000'}` : undefined,
                          }}
                        >
                          {(st.content as string) || preset.name}
                        </div>
                        <div className="text-[10px] text-zinc-400 truncate mt-0.5">{preset.name} · {preset.language}</div>
                      </button>
                    )
                  })}
                </div>
              </div>
            </>
          )}

          {activeTab === 'stickers' && (
            <div className="grid grid-cols-2 gap-2">
              {STICKER_PRESETS.filter((s) => !search || s.name.toLowerCase().includes(search.toLowerCase())).map((stk) => (
                <button
                  key={stk.id}
                  onClick={() => onAddStickerClip(stk.name, stk.svg, stk.id)}
                  className="cursor-pointer p-2.5 rounded-xl bg-[#222227] hover:bg-zinc-700/70 border border-white/[0.08] hover:border-[#00E5FF]/40 flex flex-col items-center gap-1.5 transition-colors"
                >
                  <img
                    src={`data:image/svg+xml;utf8,${encodeURIComponent(stk.svg)}`}
                    alt={stk.name}
                    className="h-12 w-full object-contain"
                  />
                  <span className="text-[11px] font-medium text-zinc-200">{stk.name}</span>
                </button>
              ))}
            </div>
          )}

          {activeTab === 'effects' && (
            <>
              <div className="flex flex-wrap gap-1">
                {effectCategories.slice(0, 8).map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setEffectCategory(cat)}
                    className={`cursor-pointer px-2 py-1 rounded text-[10px] font-medium transition-colors ${
                      effectCategory === cat
                        ? 'bg-[#00C4CC] text-[#111113] font-semibold'
                        : 'bg-[#222227] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                {filteredEffects.map((eff) => (
                  <div
                    key={eff.id}
                    className="p-2 rounded-lg bg-[#222227] border border-white/[0.08] hover:border-[#00E5FF]/40 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-md bg-gradient-to-br from-[#00C4CC]/30 via-purple-500/30 to-rose-500/30 border border-white/10 flex items-center justify-center shrink-0">
                        <Sparkles className="w-3.5 h-3.5 text-[#00E5FF]" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-zinc-100 truncate">{eff.name}</div>
                        <div className="text-[10px] text-zinc-400 truncate">
                          <span className="px-1 py-0.2 rounded bg-white/5 text-zinc-300 mr-1">{eff.category}</span>
                          {eff.description}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {selectedClip && (
                        <button
                          onClick={() => onApplyEffect(eff, false)}
                          className="cursor-pointer px-2 py-1 rounded bg-[#00C4CC]/20 hover:bg-[#00C4CC]/30 text-[#00E5FF] text-[10px] font-semibold"
                          title="Apply to selected clip"
                        >
                          Clip
                        </button>
                      )}
                      <button
                        onClick={() => onApplyEffect(eff, true)}
                        className="cursor-pointer px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-zinc-200 text-[10px] font-semibold"
                        title="Add to Effects Track"
                      >
                        <SquarePlus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {activeTab === 'transitions' && (
            <>
              <div className="text-[11px] text-zinc-400 bg-[#222227] p-2 rounded border border-white/[0.08]">
                Select any timeline clip and click a transition to apply it to its entrance.
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {TRANSITION_PRESETS.filter((t) => !search || t.name.toLowerCase().includes(search.toLowerCase())).map((tr) => {
                  const TIcon = getTransitionIcon(tr.id)
                  return (
                    <button
                      key={tr.id}
                      onClick={() => onApplyTransition(tr.id, tr.name)}
                      className="cursor-pointer p-2.5 rounded-lg bg-[#222227] hover:bg-zinc-700/70 border border-white/[0.08] hover:border-[#00E5FF]/40 text-left transition-colors flex items-center gap-2"
                    >
                      <div className="w-7 h-7 rounded bg-[#111113] border border-white/10 flex items-center justify-center shrink-0">
                        <TIcon className="w-3.5 h-3.5 text-[#00E5FF]" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-100 truncate">{tr.name}</div>
                        <div className="text-[10px] text-zinc-400 truncate">{tr.category}</div>
                      </div>
                    </button>
                  )
                })}
              </div>
            </>
          )}

          {activeTab === 'filters' && (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => onApplyFilter('', 'Original')}
                className="cursor-pointer p-2 rounded-lg bg-[#222227] hover:bg-zinc-700/70 border border-white/10 text-left"
              >
                <div className="h-10 rounded mb-1.5 bg-gradient-to-br from-sky-500 via-amber-400 to-rose-500" />
                <div className="text-xs font-semibold text-zinc-200">Original</div>
                <div className="text-[10px] text-zinc-400">Clear Filter</div>
              </button>
              {filteredFilters.map((flt) => (
                <button
                  key={flt.id}
                  onClick={() => onApplyFilter(flt.id, flt.name)}
                  className={`cursor-pointer p-2 rounded-lg border text-left transition-colors ${
                    selectedClip?.filterId === flt.id
                      ? 'bg-[#00C4CC]/15 border-[#00E5FF] text-[#00E5FF]'
                      : 'bg-[#222227] hover:bg-zinc-700/70 border-white/[0.08] text-zinc-200'
                  }`}
                >
                  <div
                    className="h-10 rounded mb-1.5 bg-gradient-to-br from-sky-500 via-amber-400 to-rose-500"
                    style={{ filter: getFilterCss(flt.id, 100) }}
                  />
                  <div className="text-xs font-medium truncate">{flt.name}</div>
                  <div className="text-[10px] text-zinc-400 truncate">{flt.category}</div>
                </button>
              ))}
            </div>
          )}

          {activeTab === 'captions' && (
            <div className="space-y-3">
              <button
                onClick={() => onRunAiTool('autocaptions')}
                className="cursor-pointer w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#00C4CC] to-[#00E5FF] text-[#111113] font-bold text-xs flex items-center justify-center gap-2 hover:brightness-110"
              >
                <Captions className="w-4 h-4" /> Auto Captions (Audio VAD)
              </button>

              <button
                onClick={toggleLiveDictation}
                className={`cursor-pointer w-full py-2 px-3 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 border ${
                  dictating
                    ? 'bg-rose-500 text-white border-rose-400 animate-pulse'
                    : 'bg-[#222227] hover:bg-zinc-700/70 text-zinc-100 border-white/[0.08]'
                }`}
              >
                {dictating ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-[#00E5FF]" />}
                {dictating ? 'Stop Live Dictation' : 'Live Speech Dictation'}
              </button>

              {dictationLog && (
                <div className="p-2 rounded-lg bg-[#111113] border border-white/[0.08] text-[11px] text-zinc-300">
                  {dictationLog}
                </div>
              )}

              <div className="p-2.5 rounded-xl bg-[#222227] border border-white/[0.08] space-y-2">
                <div className="text-[11px] font-semibold text-zinc-200">Import & Export Subtitles</div>
                <label className="cursor-pointer w-full py-2 px-3 rounded-lg bg-[#111113] hover:bg-zinc-900 border border-white/[0.08] text-xs font-medium text-zinc-200 flex items-center justify-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-[#00E5FF]" /> Import .SRT / .VTT
                  <input
                    type="file"
                    accept=".srt,.vtt,.txt"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0]
                      if (f) onImportSrt(await f.text())
                      e.target.value = ''
                    }}
                  />
                </label>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => onExportCaptions('srt')}
                    className="cursor-pointer py-1.5 px-2 rounded-lg bg-[#111113] hover:bg-zinc-900 border border-white/[0.08] text-[11px] font-medium text-[#00E5FF] flex items-center justify-center gap-1"
                  >
                    <Download className="w-3 h-3" /> Export .SRT
                  </button>
                  <button
                    onClick={() => onExportCaptions('vtt')}
                    className="cursor-pointer py-1.5 px-2 rounded-lg bg-[#111113] hover:bg-zinc-900 border border-white/[0.08] text-[11px] font-medium text-[#00E5FF] flex items-center justify-center gap-1"
                  >
                    <Download className="w-3 h-3" /> Export .VTT
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'ai' && (
            <div className="space-y-2">
              <div className="p-2.5 rounded-xl bg-gradient-to-br from-[#00C4CC]/15 to-purple-500/15 border border-[#00C4CC]/30 text-xs text-cyan-100">
                All CapCut AI Tools are unlocked & run locally with zero watermark or registration.
              </div>
              {(
                [
                  ['chroma', 'Chroma Key (Green Screen)', 'Remove green/blue backdrop in real time'],
                  ['cutout', 'Smart Cutout / BG Remove', 'Multi-pass edge-aware foreground isolation'],
                  ['reframe', 'Auto Reframe (9:16 Reels)', 'Switch canvas to vertical TikTok/Shorts'],
                  ['enhance', 'AI Upscale & Image Enhance', 'Boost clarity, contrast & sharpness'],
                  ['vocal', 'Vocal Isolation & Denoise', 'Isolate speech and reduce room noise'],
                  ['beats', 'Auto Beat Detection', 'Analyze audio flux & emit timeline markers'],
                  ['autocaptions', 'Auto Captions Generator', 'Detect speech segments & create captions'],
                ] as const
              ).map(([key, title, desc]) => (
                <button
                  key={key}
                  onClick={() => onRunAiTool(key)}
                  className="cursor-pointer w-full p-2.5 rounded-lg bg-[#222227] hover:bg-zinc-700/70 border border-white/[0.08] hover:border-[#00E5FF]/50 text-left transition-colors"
                >
                  <div className="text-xs font-semibold text-white flex items-center justify-between">
                    <span>{title}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#00C4CC]/20 text-[#00E5FF]">UNLOCKED</span>
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">{desc}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  )
}
