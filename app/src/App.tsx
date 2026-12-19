import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Sliders } from 'lucide-react'
import { Toaster, toast } from 'sonner'
import {
  AssetSidebar,
  SIDEBAR_TABS,
  type SidebarTab,
  type TextEffectPreset,
} from './components/editor/AssetSidebar'
import { ExportModal } from './components/editor/ExportModal'
import { HomeView } from './components/editor/HomeView'
import { InspectorPanel } from './components/editor/InspectorPanel'
import { PreviewCanvas } from './components/editor/PreviewCanvas'
import { ProjectsModal, ShortcutsModal } from './components/editor/StudioDialogs'
import { Timeline } from './components/editor/Timeline'
import { TopBar } from './components/editor/TopBar'
import {
  detectBeatsFromProjectAudio,
  detectSpeechSegmentsFromProjectAudio,
  extractAudioWaveformPeaks,
} from './engine/audioEngine'
import type { CatalogEffect, CatalogTextPreset } from './engine/catalog'
import { createMediaCache, renderProjectFrame } from './engine/compositor'
import {
  apiFetch,
  checkServerHealth,
  deleteProjectLocally,
  loadProjectsLocally,
  requestServerTts,
  saveProjectLocally,
  uploadMediaLocally,
} from './engine/db'
import {
  addAdjustmentLayerClip,
  addTrackToProject,
  compoundClipsInProject,
  computeStaggeredOverlayPosition,
  createStarterProject,
  deleteClipFromProject,
  deleteLeftOfPlayhead,
  deleteRightOfPlayhead,
  detachAudioFromClip,
  duplicateClipInProject,
  duplicateProjectRecord,
  exportProjectCaptions,
  findClip,
  findNonOverlappingTrack,
  getProjectDuration,
  parseSrtCaptions,
  splitClipAtTime,
  uncompoundClipInProject,
  updateClipInProject,
} from './engine/projectUtils'
import { generateSpeechCadenceWav } from './engine/sampleGenerator'
import { trackClipMotion } from './engine/tracker'
import {
  ASPECT_RATIOS,
  createDefaultClip,
  DEFAULT_TEXT_STYLE,
  type AspectRatio,
  type Clip,
  type KeyframeProperty,
  type MediaAsset,
  type Project,
  type TextStyleConfig,
  type TrackType,
} from './types/editor'

async function sampleVideoThumbnail(src: string, dur: number): Promise<string | undefined> {
  if (typeof document === 'undefined') return undefined
  return new Promise((resolve) => {
    const v = document.createElement('video')
    v.src = src
    v.crossOrigin = 'anonymous'
    v.muted = true
    v.preload = 'auto'
    const timer = setTimeout(() => resolve(undefined), 1500)
    v.onloadeddata = () => {
      try {
        v.currentTime = Math.min(0.5, Math.max(0, dur * 0.25))
      } catch {
        clearTimeout(timer)
        resolve(undefined)
      }
    }
    v.onseeked = () => {
      clearTimeout(timer)
      try {
        const c = document.createElement('canvas')
        c.width = 320
        c.height = 180
        const ctx = c.getContext('2d')
        if (!ctx) return resolve(undefined)
        ctx.drawImage(v, 0, 0, 320, 180)
        resolve(c.toDataURL('image/jpeg', 0.72))
      } catch {
        resolve(undefined)
      }
    }
    v.onerror = () => {
      clearTimeout(timer)
      resolve(undefined)
    }
  })
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  )

  useEffect(() => {
    if (typeof window === 'undefined') return
    const update = () => setIsMobile(window.innerWidth < 1024)
    update()
    window.addEventListener('resize', update)
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 1023px)') : null
    mq?.addEventListener?.('change', update)
    return () => {
      window.removeEventListener('resize', update)
      mq?.removeEventListener?.('change', update)
    }
  }, [])

  return isMobile
}

export function App() {
  const isMobile = useIsMobile()
  const [projectsList, setProjectsList] = useState<Project[]>(() => [createStarterProject()])
  const [project, setProject] = useState<Project>(() => projectsList[0])
  const [viewMode, setViewMode] = useState<'editor' | 'home'>('editor')
  const [mobileSheet, setMobileSheet] = useState<'edit' | 'assets' | null>(null)
  const [activeAssetTab, setActiveAssetTab] = useState<SidebarTab>('media')
  const [past, setPast] = useState<Project[]>([])
  const [future, setFuture] = useState<Project[]>([])
  const [selectedClipId, setSelectedClipId] = useState<string | null>('clip-demo-bg')
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>(['clip-demo-bg'])
  const [currentTime, setCurrentTime] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [snapEnabled, setSnapEnabled] = useState(true)
  const [magnetEnabled, setMagnetEnabled] = useState(true)
  const [showSafeZones, setShowSafeZones] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [projectsOpen, setProjectsOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [serverOnline, setServerOnline] = useState(false)
  const [ffmpegAvailable, setFfmpegAvailable] = useState(false)
  const [savedAtLabel, setSavedAtLabel] = useState('Saved locally')
  const [trackingBusy, setTrackingBusy] = useState(false)

  const mediaCacheRef = useRef(createMediaCache())
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const duration = useMemo(() => getProjectDuration(project), [project])
  const selectedMatch = useMemo(() => findClip(project, selectedClipId), [project, selectedClipId])
  const selectedClip = selectedMatch?.clip ?? null

  // Boot: check isolated workspace server & load saved projects
  useEffect(() => {
    let mounted = true
    checkServerHealth().then((h) => {
      if (!mounted) return
      setServerOnline(h.online)
      setFfmpegAvailable(h.ffmpegAvailable)
    })
    loadProjectsLocally().then((saved) => {
      if (!mounted || saved.length === 0) return
      setProjectsList(saved)
      setProject(saved[0])
      const firstId = saved[0].tracks.flatMap((t) => t.clips)[0]?.id ?? null
      setSelectedClipId(firstId)
      setSelectedClipIds(firstId ? [firstId] : [])
    })
    return () => {
      mounted = false
    }
  }, [])

  // Auto-save active project locally (debounced)
  useEffect(() => {
    setSavedAtLabel('Saving...')
    const timer = setTimeout(() => {
      saveProjectLocally(project).then(() => {
        setSavedAtLabel('Saved locally')
      })
      setProjectsList((prev) => {
        const idx = prev.findIndex((p) => p.id === project.id)
        if (idx >= 0) {
          const next = [...prev]
          next[idx] = project
          return next
        }
        return [project, ...prev]
      })
    }, 500)
    return () => clearTimeout(timer)
  }, [project])

  const commitProject = useCallback((nextOrUpdater: Project | ((prev: Project) => Project)) => {
    setProject((prev) => {
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater
      if (next === prev) return prev
      setPast((h) => [...h.slice(-39), prev])
      setFuture([])
      return next
    })
  }, [])

  const selectSingleClip = useCallback((clipId: string | null) => {
    setSelectedClipId(clipId)
    setSelectedClipIds(clipId ? [clipId] : [])
  }, [])

  const handleSelectClip = useCallback(
    (clipId: string | null, additive = false) => {
      if (!clipId) {
        selectSingleClip(null)
        return
      }
      if (!additive) {
        selectSingleClip(clipId)
        return
      }
      setSelectedClipId(clipId)
      setSelectedClipIds((prev) => (prev.includes(clipId) ? prev : [...prev, clipId]))
    },
    [selectSingleClip]
  )

  const handleUndo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast
      const previous = prevPast[prevPast.length - 1]
      setFuture((f) => [project, ...f])
      setProject(previous)
      return prevPast.slice(0, -1)
    })
  }, [project])

  const handleRedo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture
      const next = prevFuture[0]
      setPast((p) => [...p, project])
      setProject(next)
      return prevFuture.slice(1)
    })
  }, [project])

  // Real-time RAF playback loop
  useEffect(() => {
    if (!isPlaying) return
    let last = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      setCurrentTime((t) => {
        const next = t + dt
        if (next >= duration) {
          setIsPlaying(false)
          return 0
        }
        return next
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [isPlaying, duration])

  const handleUpdateClip = useCallback((clipId: string, patch: Partial<Clip>) => {
    setProject((prev) => updateClipInProject(prev, clipId, (c) => ({ ...c, ...patch })))
  }, [])

  const handleSplitClip = useCallback(() => {
    if (!selectedClipId) return
    const res = splitClipAtTime(project, selectedClipId, currentTime)
    if (res.rightClipId) {
      commitProject(res.project)
      selectSingleClip(res.rightClipId)
      toast.success('Clip split at playhead')
    } else {
      toast.info('Move playhead inside the selected clip to split')
    }
  }, [project, selectedClipId, currentTime, commitProject, selectSingleClip])

  const handleDeleteLeft = useCallback(() => {
    if (!selectedClipId) return
    const next = deleteLeftOfPlayhead(project, selectedClipId, currentTime)
    if (next !== project) {
      commitProject(next)
      toast.success('Trimmed left of playhead')
    } else {
      toast.info('Position playhead inside selected clip to trim left')
    }
  }, [project, selectedClipId, currentTime, commitProject])

  const handleDeleteRight = useCallback(() => {
    if (!selectedClipId) return
    const next = deleteRightOfPlayhead(project, selectedClipId, currentTime)
    if (next !== project) {
      commitProject(next)
      toast.success('Trimmed right of playhead')
    } else {
      toast.info('Position playhead inside selected clip to trim right')
    }
  }, [project, selectedClipId, currentTime, commitProject])

  const handleDuplicateClip = useCallback(() => {
    if (!selectedClipId) return
    const res = duplicateClipInProject(project, selectedClipId)
    if (res.newClipId) {
      commitProject(res.project)
      selectSingleClip(res.newClipId)
      toast.success('Clip duplicated')
    }
  }, [project, selectedClipId, commitProject, selectSingleClip])

  const handleDeleteClip = useCallback(
    (ripple = false) => {
      if (!selectedClipId) return
      const shouldRipple = ripple || (magnetEnabled && selectedMatch?.track.type === 'video')
      commitProject((prev) => deleteClipFromProject(prev, selectedClipId, shouldRipple))
      selectSingleClip(null)
    },
    [selectedClipId, magnetEnabled, selectedMatch?.track.type, commitProject, selectSingleClip]
  )

  const handleReverseClip = useCallback(() => {
    if (!selectedClip) return
    commitProject((prev) =>
      updateClipInProject(prev, selectedClip.id, (c) => ({
        ...c,
        speed: { ...c.speed, reverse: !c.speed.reverse },
      }))
    )
    toast.success(selectedClip.speed.reverse ? 'Forward playback restored' : 'Reversed clip playback')
  }, [selectedClip, commitProject])

  const handleMirrorClip = useCallback(() => {
    if (!selectedClip) return
    commitProject((prev) =>
      updateClipInProject(prev, selectedClip.id, (c) => ({ ...c, flipH: !c.flipH }))
    )
  }, [selectedClip, commitProject])

  const handleDetachAudio = useCallback(() => {
    if (!selectedClipId) return
    const res = detachAudioFromClip(project, selectedClipId)
    if (res.audioClipId) {
      commitProject(res.project)
      selectSingleClip(res.audioClipId)
      toast.success('Detached audio into Audio track')
    } else {
      toast.info('Select an unlocked video clip to detach audio')
    }
  }, [project, selectedClipId, commitProject, selectSingleClip])

  const handleCompoundToggle = useCallback(() => {
    if (selectedClip?.compoundChildren?.length) {
      const res = uncompoundClipInProject(project, selectedClip.id)
      if (res.restoredIds.length > 0) {
        commitProject(res.project)
        selectSingleClip(res.restoredIds[0])
        toast.success(`Uncompounded ${res.restoredIds.length} clips`)
      }
      return
    }
    const targetIds = selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : []
    if (targetIds.length === 0) return
    const res = compoundClipsInProject(project, targetIds)
    if (res.compoundClipId) {
      commitProject(res.project)
      selectSingleClip(res.compoundClipId)
      toast.success('Created Compound Clip')
    }
  }, [project, selectedClip, selectedClipId, selectedClipIds, commitProject, selectSingleClip])

  const handleAddAdjustmentLayer = useCallback(() => {
    const res = addAdjustmentLayerClip(project, currentTime, 4)
    commitProject(res.project)
    selectSingleClip(res.clipId)
    toast.success('Added Global Adjustment Layer')
  }, [project, currentTime, commitProject, selectSingleClip])

  const handleFreezeFrame = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (ctx) renderProjectFrame(ctx, project, currentTime, mediaCacheRef.current, null)
    const snapUrl = canvas.toDataURL('image/png')
    const start = Number(currentTime.toFixed(3))
    const clipDuration = 2.0
    const { project: withTrack, trackId } = findNonOverlappingTrack(project, 'overlay', start, clipDuration)
    const clip = createDefaultClip({
      id: `freeze-${Date.now()}`,
      trackId,
      name: 'Freeze Frame',
      kind: 'image',
      src: snapUrl,
      start,
      duration: clipDuration,
    })
    commitProject({
      ...withTrack,
      tracks: withTrack.tracks.map((tr) => (tr.id === trackId ? { ...tr, clips: [...tr.clips, clip] } : tr)),
    })
    selectSingleClip(clip.id)
    toast.success('Inserted 2.0s Freeze Frame')
  }, [project, currentTime, commitProject, selectSingleClip])

  const handleAddMarker = useCallback(() => {
    commitProject((prev) => ({
      ...prev,
      markers: [
        ...prev.markers,
        {
          id: `mk-${Date.now()}`,
          time: Number(currentTime.toFixed(2)),
          label: `Beat ${prev.markers.length + 1}`,
          color: '#00E5FF',
        },
      ],
    }))
    toast.success(`Marker added at ${currentTime.toFixed(2)}s`)
  }, [currentTime, commitProject])

  const handleDetectBeats = useCallback(
    async (targetClip?: Clip) => {
      const realMarkers = await detectBeatsFromProjectAudio(project, targetClip)
      if (realMarkers.length > 0) {
        commitProject((prev) => ({ ...prev, markers: realMarkers }))
        toast.success(`Detected ${realMarkers.length} real audio beat markers`)
      } else {
        const fallback = Array.from({ length: 6 }, (_, i) => ({
          id: `beat-${Date.now()}-${i}`,
          time: Number(((i + 1) * 1.0).toFixed(2)),
          label: `Beat ${i + 1}`,
          color: '#00E5FF',
        }))
        commitProject((prev) => ({ ...prev, markers: fallback }))
        toast.info('No decodable audio transients found — added 6 evenly spaced markers')
      }
    },
    [project, commitProject]
  )

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (viewMode !== 'editor') return
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

      if (e.code === 'Space') {
        e.preventDefault()
        setIsPlaying((p) => !p)
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        handleUndo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        handleRedo()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        handleSplitClip()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        handleDuplicateClip()
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        handleDeleteClip(false)
      } else if (e.key.toLowerCase() === 'm') {
        handleAddMarker()
      } else if (e.key.toLowerCase() === 'f') {
        handleFreezeFrame()
      } else if (e.key === 'ArrowLeft') {
        setCurrentTime((t) => Math.max(0, t - 1 / project.fps))
      } else if (e.key === 'ArrowRight') {
        setCurrentTime((t) => Math.min(duration, t + 1 / project.fps))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    viewMode,
    handleUndo,
    handleRedo,
    handleSplitClip,
    handleDuplicateClip,
    handleDeleteClip,
    handleAddMarker,
    handleFreezeFrame,
    project.fps,
    duration,
  ])

  const handleImportFiles = async (files: FileList) => {
    for (const file of Array.from(files)) {
      const kind: MediaAsset['kind'] = file.type.startsWith('audio/')
        ? 'audio'
        : file.type.startsWith('image/')
          ? 'image'
          : 'video'
      const uploaded = await uploadMediaLocally(file)

      let dur = 5
      if (kind === 'video' || kind === 'audio') {
        dur = await new Promise<number>((resolve) => {
          const el = document.createElement(kind)
          el.src = uploaded.url
          el.onloadedmetadata = () => resolve(Number.isFinite(el.duration) && el.duration > 0 ? Number(el.duration.toFixed(2)) : 5)
          el.onerror = () => resolve(5)
        })
      }

      const thumbnail =
        kind === 'image'
          ? uploaded.url
          : kind === 'video'
            ? await sampleVideoThumbnail(uploaded.url, dur)
            : undefined

      const waveform =
        kind === 'audio' || kind === 'video'
          ? (await extractAudioWaveformPeaks(uploaded.url, 48)) ||
            (kind === 'audio' ? Array.from({ length: 48 }, () => 0.25 + Math.random() * 0.65) : undefined)
          : undefined

      const asset: MediaAsset = {
        id: `media-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        kind,
        src: uploaded.url,
        duration: dur,
        thumbnail,
        waveform,
        storedLocally: uploaded.storedLocally,
        createdAt: new Date().toISOString(),
      }

      commitProject((prev) => ({ ...prev, media: [asset, ...prev.media] }))
      toast.success(`Imported ${file.name}`)
    }
  }

  const handleInsertMediaToTimeline = (asset: MediaAsset) => {
    const targetType: TrackType = asset.kind === 'audio' ? 'audio' : 'video'
    let track = project.tracks.find((t) => t.type === targetType)
    if (!track) {
      const withTrack = addTrackToProject(project, targetType)
      track = withTrack.tracks[withTrack.tracks.length - 1]
    }
    const lastEnd = track.clips.reduce((acc, c) => Math.max(acc, c.start + c.duration), 0)
    const clip = createDefaultClip({
      id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      trackId: track.id,
      name: asset.name,
      kind: asset.kind,
      mediaId: asset.id,
      src: asset.src,
      start: Number(lastEnd.toFixed(2)),
      duration: asset.duration || 5,
      waveform: asset.waveform,
    })

    commitProject((prev) => {
      const hasTrack = prev.tracks.some((t) => t.id === track!.id)
      const tracks = hasTrack ? prev.tracks : [...prev.tracks, track!]
      return {
        ...prev,
        tracks: tracks.map((t) => (t.id === track!.id ? { ...t, clips: [...t.clips, clip] } : t)),
      }
    })
    selectSingleClip(clip.id)
    toast.success(`Added ${asset.name} to timeline`)
  }

  const handleAddColorClip = (name: string, color: string) => {
    const start = Number(currentTime.toFixed(2))
    const dur = 4
    const { project: withTrack, trackId } = findNonOverlappingTrack(project, 'video', start, dur)
    const clip = createDefaultClip({
      id: `color-${Date.now()}`,
      trackId,
      name,
      kind: 'color',
      color,
      start,
      duration: dur,
    })
    commitProject({
      ...withTrack,
      tracks: withTrack.tracks.map((tr) => (tr.id === trackId ? { ...tr, clips: [...tr.clips, clip] } : tr)),
    })
    selectSingleClip(clip.id)
    toast.success(`Added ${name}`)
  }

  const handleAddTextClip = (
    preset?: CatalogTextPreset,
    customContent?: string,
    effectPatch?: Partial<TextStyleConfig>
  ) => {
    const start = Number(currentTime.toFixed(2))
    const clipDuration = 3.5
    const style = preset?.style || {}
    const { x, y } = computeStaggeredOverlayPosition(project, 'text', start, clipDuration)
    const { project: withTrack, trackId } = findNonOverlappingTrack(project, 'text', start, clipDuration)
    const clip = createDefaultClip({
      id: `text-${Date.now()}`,
      trackId,
      name: preset ? `Text: ${preset.name}` : 'Text Layer',
      kind: 'text',
      start,
      duration: clipDuration,
      x,
      y,
      text: {
        ...DEFAULT_TEXT_STYLE,
        content: customContent || (style.content as string) || 'CapCut Pro Text',
        fontFamily: (style.fontFamily as string) || DEFAULT_TEXT_STYLE.fontFamily,
        fontWeight: Number(style.fontWeight) || 800,
        color: (style.color as string) || '#ffffff',
        strokeColor: (style.strokeColor as string) || '#000000',
        strokeWidth: style.strokeWidth ? Math.max(2, Math.round(Number(style.strokeWidth) * 350)) : 4,
        ...(effectPatch || {}),
      },
    })
    commitProject({
      ...withTrack,
      tracks: withTrack.tracks.map((tr) => (tr.id === trackId ? { ...tr, clips: [...tr.clips, clip] } : tr)),
    })
    selectSingleClip(clip.id)
    toast.success(`Added ${clip.name}`)
  }

  const handleApplyTextEffect = (preset: TextEffectPreset) => {
    if (selectedClip?.kind === 'text') {
      const base = selectedClip.text ?? DEFAULT_TEXT_STYLE
      commitProject((prev) =>
        updateClipInProject(prev, selectedClip.id, (c) => ({
          ...c,
          text: { ...base, ...preset.patch },
        }))
      )
      toast.success(`Applied ${preset.name} text effect`)
    } else {
      handleAddTextClip(undefined, `${preset.name} Title`, preset.patch)
    }
  }

  const handleAddTtsClip = (text: string, audioAsset: MediaAsset) => {
    const start = Number(currentTime.toFixed(2))
    const clipDur = Math.max(1.0, audioAsset.duration || 2.5)
    const { x, y } = computeStaggeredOverlayPosition(project, 'text', start, clipDur)
    const resText = findNonOverlappingTrack(project, 'text', start, clipDur)
    const resAudio = findNonOverlappingTrack(resText.project, 'audio', start, clipDur)

    const textClip = createDefaultClip({
      id: `tts-txt-${Date.now()}`,
      trackId: resText.trackId,
      name: `TTS: ${text.slice(0, 18)}`,
      kind: 'text',
      start,
      duration: clipDur,
      x,
      y: y || 56,
      text: {
        ...DEFAULT_TEXT_STYLE,
        content: text,
        fontSize: 44,
        bgEnabled: true,
        bgColor: '#000000',
        bgOpacity: 70,
        strokeWidth: 2,
      },
    })

    const audioClip = createDefaultClip({
      id: `tts-aud-${Date.now()}`,
      trackId: resAudio.trackId,
      name: `Voice: ${text.slice(0, 18)}`,
      kind: 'audio',
      mediaId: audioAsset.id,
      src: audioAsset.src,
      start,
      duration: clipDur,
      waveform: audioAsset.waveform,
    })

    commitProject({
      ...resAudio.project,
      media: [audioAsset, ...resAudio.project.media],
      tracks: resAudio.project.tracks.map((tr) => {
        if (tr.id === resText.trackId) return { ...tr, clips: [...tr.clips, textClip] }
        if (tr.id === resAudio.trackId) return { ...tr, clips: [...tr.clips, audioClip] }
        return tr
      }),
    })
    selectSingleClip(textClip.id)
    toast.success('Generated TTS audio & subtitle clips')
  }

  const handleSpeakExistingTextClip = async (clip: Clip) => {
    const content = clip.text?.content?.trim()
    if (!content) return
    const serverTts = await requestServerTts(content, 0)
    const asset: MediaAsset = serverTts
      ? serverTts.asset
      : (() => {
          const fb = generateSpeechCadenceWav(content)
          return {
            id: `tts-local-${Date.now()}`,
            name: `TTS: ${content.slice(0, 22)}`,
            kind: 'audio' as const,
            src: fb.url,
            duration: fb.duration,
            waveform: fb.waveform,
            createdAt: new Date().toISOString(),
          }
        })()

    const { project: withTrack, trackId } = findNonOverlappingTrack(project, 'audio', clip.start, asset.duration)
    const audioClip = createDefaultClip({
      id: `tts-aud-${Date.now()}`,
      trackId,
      name: asset.name,
      kind: 'audio',
      mediaId: asset.id,
      src: asset.src,
      start: clip.start,
      duration: asset.duration,
      waveform: asset.waveform,
    })
    commitProject({
      ...withTrack,
      media: [asset, ...withTrack.media],
      tracks: withTrack.tracks.map((tr) => (tr.id === trackId ? { ...tr, clips: [...tr.clips, audioClip] } : tr)),
    })
    toast.success('Generated audible TTS audio track for text clip')
  }

  const handleImportSrt = (srtText: string) => {
    const parsed = parseSrtCaptions(srtText, 'tmp')
    if (parsed.length === 0) {
      toast.error('No valid SRT/VTT cue blocks found')
      return
    }
    const minStart = Math.min(...parsed.map((c) => c.start))
    const maxEnd = Math.max(...parsed.map((c) => c.start + c.duration))
    const { project: withTrack, trackId } = findNonOverlappingTrack(
      project,
      'text',
      minStart,
      Math.max(0.4, maxEnd - minStart)
    )
    const captions = parsed.map((c) => ({ ...c, trackId }))
    commitProject({
      ...withTrack,
      tracks: withTrack.tracks.map((tr) => (tr.id === trackId ? { ...tr, clips: [...tr.clips, ...captions] } : tr)),
    })
    selectSingleClip(captions[0].id)
    toast.success(`Imported ${captions.length} captions`)
  }

  const handleExportCaptions = (format: 'srt' | 'vtt') => {
    const content = exportProjectCaptions(project, format)
    if (!content.trim() || content.trim() === 'WEBVTT') {
      toast.info('Add text or caption clips first to export subtitles')
      return
    }
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${project.name.replace(/\s+/g, '_')}.${format}`
    a.click()
    URL.revokeObjectURL(url)
    toast.success(`Exported .${format.toUpperCase()} captions`)
  }

  const handleAddStickerClip = (name: string, svg: string, id: string) => {
    const start = Number(currentTime.toFixed(2))
    const clipDuration = 3
    const { x, y } = computeStaggeredOverlayPosition(project, 'sticker', start, clipDuration)
    const { project: withTrack, trackId } = findNonOverlappingTrack(project, 'sticker', start, clipDuration)
    const src = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
    const clip = createDefaultClip({
      id: `stk-${Date.now()}`,
      trackId,
      name,
      kind: 'sticker',
      stickerId: id,
      stickerSvg: svg,
      src,
      start,
      duration: clipDuration,
      x,
      y,
      scale: 80,
      animation: { inId: 'pop-bounce', inDuration: 0.4, outId: 'fade-out', outDuration: 0.3, comboId: 'none' },
    })
    commitProject({
      ...withTrack,
      tracks: withTrack.tracks.map((tr) => (tr.id === trackId ? { ...tr, clips: [...tr.clips, clip] } : tr)),
    })
    selectSingleClip(clip.id)
    toast.success(`Added ${name} sticker`)
  }

  const handleApplyFilter = (filterId: string, name: string) => {
    if (!selectedClip) {
      toast.info('Select a video, image, or adjustment clip first')
      return
    }
    commitProject((prev) =>
      updateClipInProject(prev, selectedClip.id, (c) => ({ ...c, filterId: filterId || undefined }))
    )
    toast.success(filterId ? `Applied filter: ${name}` : 'Filter cleared')
  }

  const handleApplyEffect = (effect: CatalogEffect, asTrackClip: boolean) => {
    if (asTrackClip || !selectedClip) {
      const track = project.tracks.find((t) => t.type === 'effect')
      if (!track) return
      const clip = createDefaultClip({
        id: `eff-${Date.now()}`,
        trackId: track.id,
        name: effect.name,
        kind: 'effect',
        start: Number(currentTime.toFixed(2)),
        duration: 3,
        effects: [
          {
            instanceId: `inst-${Date.now()}`,
            effectId: effect.id,
            name: effect.name,
            kind: 'effect',
            intensity: 80,
            params: {},
          },
        ],
      })
      commitProject((prev) => ({
        ...prev,
        tracks: prev.tracks.map((tr) => (tr.id === track.id ? { ...tr, clips: [...tr.clips, clip] } : tr)),
      }))
      selectSingleClip(clip.id)
      toast.success(`Added ${effect.name} to Effects Track`)
    } else {
      commitProject((prev) =>
        updateClipInProject(prev, selectedClip.id, (c) => ({
          ...c,
          effects: [
            ...c.effects,
            {
              instanceId: `inst-${Date.now()}`,
              effectId: effect.id,
              name: effect.name,
              kind: 'effect',
              intensity: 80,
              params: {},
            },
          ],
        }))
      )
      toast.success(`Applied ${effect.name} to ${selectedClip.name}`)
    }
  }

  const handleApplyTransition = (transitionId: string, name: string) => {
    if (!selectedClip) {
      toast.info('Select a clip on the timeline to apply a transition')
      return
    }
    commitProject((prev) =>
      updateClipInProject(prev, selectedClip.id, (c) => ({
        ...c,
        transitionIn: { id: transitionId, name, duration: 0.7 },
      }))
    )
    toast.success(`Applied ${name} transition`)
  }

  const handleRunAiTool = async (
    tool: 'chroma' | 'cutout' | 'reframe' | 'enhance' | 'vocal' | 'beats' | 'autocaptions'
  ) => {
    if (tool === 'reframe') {
      const ratio: AspectRatio = '9:16'
      commitProject((prev) => ({
        ...prev,
        aspectRatio: ratio,
        width: ASPECT_RATIOS[ratio].width,
        height: ASPECT_RATIOS[ratio].height,
      }))
      toast.success('Auto Reframed to 9:16 Vertical (TikTok / Reels)')
      return
    }
    if (tool === 'beats') {
      await handleDetectBeats()
      return
    }
    if (tool === 'autocaptions') {
      const segs = await detectSpeechSegmentsFromProjectAudio(project)
      if (segs.length > 0) {
        const formatSrtTime = (s: number) => {
          const m = Math.floor(s / 60)
          const sec = Math.floor(s % 60)
          const ms = Math.round((s % 1) * 1000)
          return `00:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms).padStart(3, '0')}`
        }
        const srt = segs
          .map((seg, i) => `${i + 1}\n${formatSrtTime(seg.start)} --> ${formatSrtTime(seg.end)}\n[Speech Segment ${i + 1}]`)
          .join('\n\n')
        handleImportSrt(srt)
        return
      }
      const srt = `1\n00:00:00,300 --> 00:00:02,200\nWelcome to CapCut Web Studio\n\n2\n00:00:02,400 --> 00:00:04,500\nAll Pro Effects & 4K Export Unlocked`
      handleImportSrt(srt)
      return
    }
    if (!selectedClip) {
      toast.info('Select a clip first to apply this AI tool')
      return
    }
    if (tool === 'chroma') {
      commitProject((prev) =>
        updateClipInProject(prev, selectedClip.id, (c) => ({
          ...c,
          chromaKey: { ...c.chromaKey, enabled: true },
        }))
      )
      toast.success('Chroma Key enabled on selected clip')
    } else if (tool === 'cutout') {
      commitProject((prev) =>
        updateClipInProject(prev, selectedClip.id, (c) => ({ ...c, smartCutout: true }))
      )
      toast.success('Edge-aware Smart Cutout enabled')
    } else if (tool === 'enhance') {
      commitProject((prev) =>
        updateClipInProject(prev, selectedClip.id, (c) => ({
          ...c,
          beautySmooth: 45,
          adjustments: { ...c.adjustments, contrast: 14, saturation: 12, sharpen: 35 },
        }))
      )
      toast.success('AI Enhance & Sharpen applied')
    } else if (tool === 'vocal') {
      commitProject((prev) =>
        updateClipInProject(prev, selectedClip.id, (c) => ({
          ...c,
          noiseReduction: true,
          voiceIsolation: true,
        }))
      )
      toast.success('AI Vocal Isolation & Denoise enabled')
    }
  }

  const handleTrackClipMotion = async (clipId: string, targetX: number, targetY: number, boxSize: number) => {
    const found = findClip(project, clipId)
    if (!found || trackingBusy) return
    setTrackingBusy(true)
    try {
      const kfs = await trackClipMotion(found.clip, project, mediaCacheRef.current, {
        targetX,
        targetY,
        boxSize,
        sampleCount: 10,
      })
      commitProject((prev) =>
        updateClipInProject(prev, clipId, (c) => ({
          ...c,
          keyframes: [...c.keyframes.filter((k) => k.property !== 'x' && k.property !== 'y'), ...kfs],
          motionTrack: { targetX, targetY, boxSize, tracked: true, keyframeCount: kfs.length },
        }))
      )
      toast.success(`Motion tracking wrote ${kfs.length} X/Y keyframes`)
    } finally {
      setTrackingBusy(false)
    }
  }

  const handleClearMotionTrack = (clipId: string) => {
    commitProject((prev) =>
      updateClipInProject(prev, clipId, (c) => ({
        ...c,
        keyframes: c.keyframes.filter((k) => k.property !== 'x' && k.property !== 'y'),
        motionTrack: undefined,
      }))
    )
    toast.success('Cleared motion track keyframes')
  }

  const handleToggleKeyframe = (clipId: string, property: KeyframeProperty, value: number) => {
    const found = findClip(project, clipId)
    if (!found) return
    const localTime = Number(Math.max(0, currentTime - found.clip.start).toFixed(3))
    commitProject((prev) =>
      updateClipInProject(prev, clipId, (c) => {
        const exists = c.keyframes.find((k) => k.property === property && Math.abs(k.time - localTime) < 0.08)
        if (exists) {
          return { ...c, keyframes: c.keyframes.filter((k) => k.id !== exists.id) }
        }
        return {
          ...c,
          keyframes: [
            ...c.keyframes,
            { id: `kf-${Date.now()}`, time: localTime, property, value, easing: 'ease-in-out' },
          ],
        }
      })
    )
  }

  const handleImportCapCutDraft = async (file: File) => {
    try {
      const json = JSON.parse(await file.text())
      const res = await apiFetch('/api/import/capcut-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: file.name.replace(/\.json$/i, ''), draft: json }),
      })
      if (res.ok) {
        const data = await res.json()
        const imported: Project = {
          ...data.project,
          media: [],
          markers: [],
          tracks: (data.project.tracks || []).map((tr: any) => ({
            ...tr,
            clips: (tr.clips || []).map((c: any) =>
              createDefaultClip({
                ...c,
                trackId: tr.id,
                speed: { rate: c.speed || 1, curveId: 'none', points: [{ x: 0, y: 1 }, { x: 1, y: 1 }], reverse: false },
                text: c.kind === 'text' ? { ...DEFAULT_TEXT_STYLE, content: c.textContent || 'Text' } : undefined,
              })
            ),
          })),
        }
        commitProject(imported)
        setProjectsList((prev) => [imported, ...prev.filter((p) => p.id !== imported.id)])
        setViewMode('editor')
        toast.success('CapCut Draft imported cleanly into workspace!')
        return
      }
      toast.error('Server unavailable for draft conversion')
    } catch {
      toast.error('Invalid CapCut draft JSON file')
    }
  }

  const handleExportProjectBundle = (target: Project = project) => {
    const blob = new Blob([JSON.stringify(target, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${target.name.replace(/\s+/g, '_')}.capcut.json`
    a.click()
    URL.revokeObjectURL(url)
    toast.success('Exported project bundle (.json)')
  }

  const handleImportProjectBundle = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text())
      if (!parsed || !Array.isArray(parsed.tracks)) {
        toast.error('Not a valid CapCut Web Studio project bundle')
        return
      }
      const imported: Project = {
        ...parsed,
        id: crypto.randomUUID ? crypto.randomUUID() : `proj-${Date.now()}`,
        updatedAt: new Date().toISOString(),
      }
      setProject(imported)
      setProjectsList((prev) => [imported, ...prev.filter((p) => p.id !== imported.id)])
      setPast([])
      setFuture([])
      setCurrentTime(0)
      selectSingleClip(imported.tracks.flatMap((t) => t.clips)[0]?.id ?? null)
      setViewMode('editor')
      toast.success(`Imported project: ${imported.name}`)
    } catch {
      toast.error('Invalid JSON project bundle')
    }
  }

  const handleCreateProject = (ratio: AspectRatio = '16:9') => {
    const fresh = createStarterProject(ratio)
    setProject(fresh)
    setProjectsList((prev) => [fresh, ...prev.filter((p) => p.id !== fresh.id)])
    setPast([])
    setFuture([])
    setCurrentTime(0)
    selectSingleClip('clip-demo-bg')
    setViewMode('editor')
  }

  const handleDeleteProjectById = (id: string) => {
    const remaining = projectsList.filter((p) => p.id !== id)
    setProjectsList(remaining)
    if (project.id === id && remaining.length > 0) {
      const nextProj = remaining[0]
      setProject(nextProj)
      setPast([])
      setFuture([])
      setCurrentTime(0)
      selectSingleClip(nextProj.tracks.flatMap((t) => t.clips)[0]?.id ?? null)
    }
    void deleteProjectLocally(id)
  }

  if (viewMode === 'home') {
    return (
      <>
        <Toaster theme="dark" position="top-center" richColors />
        <HomeView
          projects={projectsList}
          activeProjectId={project.id}
          onOpenProject={(proj) => {
            setProject(proj)
            setPast([])
            setFuture([])
            setCurrentTime(0)
            selectSingleClip(proj.tracks.flatMap((t) => t.clips)[0]?.id ?? null)
            setViewMode('editor')
          }}
          onCreateProject={handleCreateProject}
          onRenameProject={(id, name) => {
            setProjectsList((prev) =>
              prev.map((p) => {
                if (p.id !== id) return p
                const updated = { ...p, name, updatedAt: new Date().toISOString() }
                saveProjectLocally(updated)
                return updated
              })
            )
            if (project.id === id) setProject((p) => ({ ...p, name }))
          }}
          onDuplicateProject={(proj) => {
            const copy = duplicateProjectRecord(proj)
            saveProjectLocally(copy)
            setProjectsList((prev) => [copy, ...prev])
            toast.success(`Duplicated "${proj.name}"`)
          }}
          onDeleteProject={handleDeleteProjectById}
          onExportBundle={handleExportProjectBundle}
          onImportBundle={handleImportProjectBundle}
          onImportCapCutDraft={handleImportCapCutDraft}
          onBackToEditor={() => setViewMode('editor')}
        />
      </>
    )
  }

  const activeTabMeta = SIDEBAR_TABS.find((t) => t.id === activeAssetTab) || SIDEBAR_TABS[0]

  return (
    <div className="h-[100dvh] w-screen bg-[#111113] text-zinc-100 flex flex-col overflow-hidden">
      <Toaster theme="dark" position="top-center" richColors />

      <TopBar
        project={project}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        hasSelection={Boolean(selectedClipId)}
        snapEnabled={snapEnabled}
        magnetEnabled={magnetEnabled}
        showSafeZones={showSafeZones}
        serverOnline={serverOnline}
        ffmpegAvailable={ffmpegAvailable}
        savedAtLabel={savedAtLabel}
        onRename={(name) => commitProject((p) => ({ ...p, name }))}
        onOpenHome={() => {
          setMobileSheet(null)
          setViewMode('home')
        }}
        onNewProject={() => handleCreateProject('16:9')}
        onImportFiles={handleImportFiles}
        onImportCapCutDraft={handleImportCapCutDraft}
        onImportProjectBundle={handleImportProjectBundle}
        onExportProjectBundle={() => handleExportProjectBundle(project)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onSplitClip={handleSplitClip}
        onDuplicateClip={handleDuplicateClip}
        onDeleteClip={() => handleDeleteClip(false)}
        onToggleSafeZones={() => setShowSafeZones((s) => !s)}
        onToggleSnap={() => setSnapEnabled((s) => !s)}
        onToggleMagnet={() => setMagnetEnabled((m) => !m)}
        onOpenExport={() => setExportOpen(true)}
        onOpenProjects={() => setProjectsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <div
        className={
          isMobile
            ? 'h-[34dvh] min-h-[205px] max-h-[340px] shrink-0 flex overflow-hidden'
            : 'flex-1 min-h-0 flex overflow-hidden'
        }
      >
        {!isMobile && (
          <AssetSidebar
            media={project.media}
            selectedClip={selectedClip}
            activeTab={activeAssetTab}
            onTabChange={setActiveAssetTab}
            onImportFiles={handleImportFiles}
            onAddMediaAsset={(asset) => commitProject((p) => ({ ...p, media: [asset, ...p.media] }))}
            onInsertMediaToTimeline={handleInsertMediaToTimeline}
            onAddColorClip={handleAddColorClip}
            onAddTextClip={handleAddTextClip}
            onApplyTextEffect={handleApplyTextEffect}
            onAddTtsClip={handleAddTtsClip}
            onImportSrt={handleImportSrt}
            onExportCaptions={handleExportCaptions}
            onAddStickerClip={handleAddStickerClip}
            onApplyFilter={handleApplyFilter}
            onApplyEffect={handleApplyEffect}
            onApplyTransition={handleApplyTransition}
            onRunAiTool={handleRunAiTool}
          />
        )}

        <PreviewCanvas
          project={project}
          currentTime={currentTime}
          duration={duration}
          isPlaying={isPlaying}
          muted={muted}
          showSafeZones={showSafeZones}
          selectedClip={selectedClip}
          mediaCache={mediaCacheRef.current}
          canvasRef={canvasRef}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onSeek={(t) => setCurrentTime(Math.max(0, Math.min(duration, t)))}
          onToggleMute={() => setMuted((m) => !m)}
          onToggleSafeZones={() => setShowSafeZones((s) => !s)}
          onAspectRatioChange={(ratio) =>
            commitProject((p) => ({
              ...p,
              aspectRatio: ratio,
              width: ASPECT_RATIOS[ratio].width,
              height: ASPECT_RATIOS[ratio].height,
            }))
          }
          onCaptureCover={(dataUrl) => {
            commitProject((p) => ({ ...p, thumbnail: dataUrl }))
            toast.success('Captured cover thumbnail for Home Space')
          }}
          onBeginUndoStep={() => {
            setPast((h) => [...h.slice(-39), project])
            setFuture([])
          }}
          onUpdateClip={handleUpdateClip}
          onSelectClip={selectSingleClip}
        />

        {!isMobile && (
          <InspectorPanel
            clip={selectedClip}
            project={project}
            playheadTime={currentTime}
            trackingBusy={trackingBusy}
            onUpdateClip={handleUpdateClip}
            onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }))}
            onToggleKeyframe={handleToggleKeyframe}
            onRemoveEffect={(clipId, instanceId) =>
              commitProject((prev) =>
                updateClipInProject(prev, clipId, (c) => ({
                  ...c,
                  effects: c.effects.filter((e) => e.instanceId !== instanceId),
                }))
              )
            }
            onTrackClipMotion={handleTrackClipMotion}
            onClearMotionTrack={handleClearMotionTrack}
            onAnalyzeClipBeats={(clip) => handleDetectBeats(clip)}
            onSpeakTextClip={handleSpeakExistingTextClip}
          />
        )}
      </div>

      <Timeline
        project={project}
        currentTime={currentTime}
        duration={duration}
        selectedClipId={selectedClipId}
        selectedClipIds={selectedClipIds}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        snapEnabled={snapEnabled}
        magnetEnabled={magnetEnabled}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onToggleSnap={() => setSnapEnabled((s) => !s)}
        onToggleMagnet={() => setMagnetEnabled((m) => !m)}
        onSeek={(t) => setCurrentTime(Math.max(0, Math.min(duration, t)))}
        onSelectClip={handleSelectClip}
        onSplitClip={handleSplitClip}
        onDeleteLeft={handleDeleteLeft}
        onDeleteRight={handleDeleteRight}
        onDuplicateClip={handleDuplicateClip}
        onDeleteClip={handleDeleteClip}
        onFreezeFrame={handleFreezeFrame}
        onReverseClip={handleReverseClip}
        onMirrorClip={handleMirrorClip}
        onDetachAudio={handleDetachAudio}
        onCompoundToggle={handleCompoundToggle}
        onAddAdjustmentLayer={handleAddAdjustmentLayer}
        onDetectBeats={() => handleDetectBeats()}
        onAddMarker={handleAddMarker}
        onAddTrack={(type) => commitProject((p) => addTrackToProject(p, type))}
        onToggleTrackProp={(trackId, prop) =>
          commitProject((prev) => ({
            ...prev,
            tracks: prev.tracks.map((tr) => (tr.id === trackId ? { ...tr, [prop]: !tr[prop] } : tr)),
          }))
        }
        onBeginUndoStep={() => {
          setPast((h) => [...h.slice(-39), project])
          setFuture([])
        }}
        onMoveOrTrimClip={(clipId, nextStart, nextDuration) =>
          setProject((prev) =>
            updateClipInProject(prev, clipId, (c) => ({ ...c, start: nextStart, duration: nextDuration }))
          )
        }
      />

      {/* Mobile Slide-Up Half-Sheet Drawer */}
      {isMobile && mobileSheet && (
        <>
          <div
            className="lg:hidden fixed inset-0 bottom-14 z-30 bg-black/45"
            onClick={() => setMobileSheet(null)}
            aria-hidden="true"
          />
          <div
            role="region"
            aria-label={mobileSheet === 'edit' ? 'Inspector Sheet' : `${activeTabMeta.label} Sheet`}
            className="lg:hidden fixed inset-x-0 bottom-14 z-40 h-[52dvh] max-h-[480px] bg-[#141418] border-t border-white/15 rounded-t-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#18181c] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                {mobileSheet === 'edit' ? (
                  <>
                    <Sliders className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
                    <span className="text-xs font-bold text-white truncate">
                      {selectedClip ? selectedClip.name : 'Project Details'}
                    </span>
                    {selectedClip && (
                      <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-[#222227] text-[#00E5FF] shrink-0">
                        {selectedClip.kind}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <activeTabMeta.icon className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
                    <span className="text-xs font-bold text-white truncate">{activeTabMeta.label}</span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMobileSheet(null)}
                className="cursor-pointer px-3 py-1 rounded-full bg-[#00C4CC]/20 hover:bg-[#00C4CC]/30 border border-[#00C4CC]/40 text-[#00E5FF] text-xs font-semibold shrink-0"
              >
                Done
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-hidden">
              {mobileSheet === 'assets' ? (
                <AssetSidebar
                  embedded
                  media={project.media}
                  selectedClip={selectedClip}
                  activeTab={activeAssetTab}
                  onTabChange={setActiveAssetTab}
                  onImportFiles={handleImportFiles}
                  onAddMediaAsset={(asset) => commitProject((p) => ({ ...p, media: [asset, ...p.media] }))}
                  onInsertMediaToTimeline={handleInsertMediaToTimeline}
                  onAddColorClip={handleAddColorClip}
                  onAddTextClip={handleAddTextClip}
                  onApplyTextEffect={handleApplyTextEffect}
                  onAddTtsClip={handleAddTtsClip}
                  onImportSrt={handleImportSrt}
                  onExportCaptions={handleExportCaptions}
                  onAddStickerClip={handleAddStickerClip}
                  onApplyFilter={handleApplyFilter}
                  onApplyEffect={handleApplyEffect}
                  onApplyTransition={handleApplyTransition}
                  onRunAiTool={handleRunAiTool}
                />
              ) : (
                <InspectorPanel
                  embedded
                  clip={selectedClip}
                  project={project}
                  playheadTime={currentTime}
                  trackingBusy={trackingBusy}
                  onUpdateClip={handleUpdateClip}
                  onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }))}
                  onToggleKeyframe={handleToggleKeyframe}
                  onRemoveEffect={(clipId, instanceId) =>
                    commitProject((prev) =>
                      updateClipInProject(prev, clipId, (c) => ({
                        ...c,
                        effects: c.effects.filter((e) => e.instanceId !== instanceId),
                      }))
                    )
                  }
                  onTrackClipMotion={handleTrackClipMotion}
                  onClearMotionTrack={handleClearMotionTrack}
                  onAnalyzeClipBeats={(clip) => handleDetectBeats(clip)}
                  onSpeakTextClip={handleSpeakExistingTextClip}
                />
              )}
            </div>
          </div>
        </>
      )}

      {/* Mobile Bottom Dock (< 1024px) */}
      {isMobile && (
        <nav
          aria-label="Mobile Tool Dock"
          className="lg:hidden h-14 shrink-0 bg-[#18181c] border-t border-white/[0.08] px-2 flex items-center gap-1 overflow-x-auto no-scrollbar select-none z-30"
        >
          <button
            type="button"
            onClick={() => setMobileSheet((prev) => (prev === 'edit' ? null : 'edit'))}
            className={`cursor-pointer relative shrink-0 min-w-[54px] h-11 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors ${
              mobileSheet === 'edit'
                ? 'bg-[#00C4CC]/20 text-[#00E5FF] border border-[#00C4CC]/40'
                : 'text-zinc-200 hover:bg-[#222227] border border-transparent'
            }`}
          >
            <Sliders className="w-4 h-4 shrink-0" />
            <span className="text-[10px] font-semibold leading-none whitespace-nowrap">Edit</span>
            {selectedClip && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-2 w-1.5 h-1.5 rounded-full bg-[#00E5FF]"
              />
            )}
          </button>

          <div className="w-px h-7 bg-white/10 mx-0.5 shrink-0" />

          {SIDEBAR_TABS.map((tab) => {
            const Icon = tab.icon
            const active = mobileSheet === 'assets' && activeAssetTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (mobileSheet === 'assets' && activeAssetTab === tab.id) {
                    setMobileSheet(null)
                  } else {
                    setActiveAssetTab(tab.id)
                    setMobileSheet('assets')
                  }
                }}
                className={`cursor-pointer shrink-0 min-w-[54px] h-11 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active
                    ? 'bg-[#00C4CC]/20 text-[#00E5FF] border border-[#00C4CC]/40'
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

      <ExportModal
        open={exportOpen}
        project={project}
        duration={duration}
        mediaCache={mediaCacheRef.current}
        ffmpegAvailable={ffmpegAvailable}
        onClose={() => setExportOpen(false)}
      />

      <ProjectsModal
        open={projectsOpen}
        projects={projectsList}
        activeId={project.id}
        onClose={() => setProjectsOpen(false)}
        onSelectProject={(proj) => {
          setProject(proj)
          setPast([])
          setFuture([])
          setCurrentTime(0)
          selectSingleClip(proj.tracks.flatMap((t) => t.clips)[0]?.id ?? null)
        }}
        onNewProject={() => handleCreateProject('16:9')}
        onDeleteProject={handleDeleteProjectById}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  )
}

export default App
