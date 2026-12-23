import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Sliders } from 'lucide-react'
import { Toaster, toast } from 'sonner'
import {
  AssetSidebar,
  CAPCUT_SIDEBAR_TABS,
  SIDEBAR_TABS,
  type SidebarTab,
  type TextEffectPreset,
} from './components/editor/AssetSidebar'
import { ExportModal } from './components/editor/ExportModal'
import { HomeView } from './components/editor/HomeView'
import { InspectorPanel, type CapCutPropertyGroup } from './components/editor/InspectorPanel'
import { PreviewCanvas } from './components/editor/PreviewCanvas'
import { DiagnosticsModal, FixturesModal, ProjectsModal, ShortcutsModal } from './components/editor/StudioDialogs'
import { Timeline } from './components/editor/Timeline'
import { TopBar, type CanvasZoomMode, type SaveStatus } from './components/editor/TopBar'
import {
  detectBeatsFromProjectAudio,
  detectSpeechSegmentsFromProjectAudio,
  extractAudioWaveformPeaks,
} from './engine/audioEngine'
import type { CatalogEffect, CatalogTextPreset } from './engine/catalog'
import { createMediaCache, renderProjectFrame } from './engine/compositor'
import {
  createMediaUrl, createTaskQueue, forgetPendingFile, mediaFileError, pendingFile, restoreDraftMedia, updateAsset,
} from './engine/mediaFiles'
import { probeMediaMetadata } from './engine/mediaProbe'
import {
  apiFetch,
  checkServerHealth,
  deleteProjectLocally,
  loadProjectsLocally,
  loadRecoverySnapshot,
  loadUiPreferences,
  resolveFastMediaSrc,
  requestServerTts,
  saveProjectLocally,
  saveUiPreferences,
  uploadMediaWithProgress,
} from './engine/db'
import {
  addAdjustmentLayerClip,
  addTrackToProject,
  applyTransitionToJunction,
  compoundClipsInProject,
  computeStaggeredOverlayPosition,
  createBlankProject,
  createStarterProject,
  deleteClipFromProject,
  deleteLeftOfPlayhead,
  deleteRightOfPlayhead,
  detachAudioFromClip,
  duplicateClipInProject,
  duplicateProjectRecord,
  exportProjectCaptions,
  extendClipDurationInProject,
  findClip,
  findNonOverlappingTrack,
  findTrackJunctions,
  getProjectDuration,
  mergeAdjacentTextClips,
  migrateProjectToV2,
  parseCaptionsFile,
  relinkMediaAsset,
  removeJunctionTransition,
  replaceClipMediaInProject,
  splitClipAtTime,
  syncMediaAssetMetadata,
  toggleClipOverlayTrack,
  translateClipCaptionsInProject,
  uncompoundClipInProject,
  updateClipInProject,
  updateJunctionTransition,
} from './engine/projectUtils'
import { generateSpeechCadenceWav } from './engine/sampleGenerator'
import {
  createMigratedFixtureF5,
  createTestFixtureF0,
  createTestFixtureF1,
  createTestFixtureF2,
  createTestFixtureF3,
} from './engine/testFixtures'
import { trackClipMotion } from './engine/tracker'
import { analyzeClipStabilize, getStabilizeCacheKey, hydrateStabilizeCacheForProject } from './engine/stabilizer'
import {
  ASPECT_RATIOS,
  createDefaultClip,
  DEFAULT_STABILIZE_CONFIG,
  DEFAULT_TEXT_STYLE,
  type AspectRatio,
  type Clip,
  type KeyframeProperty,
  type MediaAsset,
  type Project,
  type StabilizeLevel,
  type TextStyleConfig,
  type TrackType,
  type TranscriptWord,
  type UiPreferences,
} from './types/editor'

const queueUpload = createTaskQueue(2)
const queueProbe = createTaskQueue(3)

function resolveMediaKind(file: File): MediaAsset['kind'] {
  if (file.type.startsWith('audio/')) return 'audio'
  if (file.type.startsWith('image/')) return 'image'
  if (file.type.startsWith('video/')) return 'video'
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'].includes(ext)) return 'audio'
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'].includes(ext)) return 'image'
  return 'video'
}

async function sampleVideoThumbnail(src: string, _dur?: number): Promise<{ thumb?: string; width?: number; height?: number }> {
  if (typeof document === 'undefined') return {}
  return new Promise((resolve) => {
    const v = document.createElement('video')
    let done = false
    const finish = (result: { thumb?: string; width?: number; height?: number }) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try {
        v.onloadeddata = null
        v.onseeked = null
        v.onerror = null
        v.removeAttribute('src')
        v.load?.()
      } catch {
        // ignore cleanup
      }
      resolve(result)
    }
    if (!src.startsWith('blob:')) {
      v.crossOrigin = 'anonymous'
    }
    v.src = src
    v.muted = true
    v.playsInline = true
    v.preload = 'auto'
    const timer = setTimeout(() => finish({ width: v.videoWidth || undefined, height: v.videoHeight || undefined }), 900)
    const captureFrame = () => {
      try {
        const vw = v.videoWidth || 0
        const vh = v.videoHeight || 0
        const tw = 240
        const th = vw > 0 && vh > 0 ? Math.max(80, Math.min(426, Math.round((tw * vh) / vw))) : 135
        const c = document.createElement('canvas')
        c.width = tw
        c.height = th
        const ctx = c.getContext('2d')
        if (!ctx) return finish({ width: vw || undefined, height: vh || undefined })
        ctx.drawImage(v, 0, 0, tw, th)
        finish({
          thumb: c.toDataURL('image/jpeg', 0.68),
          width: vw || undefined,
          height: vh || undefined,
        })
      } catch {
        finish({ width: v.videoWidth || undefined, height: v.videoHeight || undefined })
      }
    }
    v.onloadeddata = captureFrame
    v.onseeked = captureFrame
    v.onerror = () => finish({})
  })
}

async function probeImageSize(src: string): Promise<{ width?: number; height?: number }> {
  if (typeof Image === 'undefined') return {}
  return new Promise((resolve, reject) => {
    const img = new Image()
    const timer = setTimeout(() => resolve({}), 1000)
    img.onload = () => {
      clearTimeout(timer)
      resolve({ width: img.naturalWidth || undefined, height: img.naturalHeight || undefined })
    }
    img.onerror = () => {
      clearTimeout(timer)
      reject(new Error('Không đọc được ảnh'))
    }
    img.src = src
  })
}

function useViewportSize() {
  const [width, setWidth] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1440))
  useEffect(() => {
    if (typeof window === 'undefined') return
    const update = () => setWidth(window.innerWidth)
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return { width, isMobile: width < 768, isNarrowDesktop: width >= 768 && width < 1180 }
}

export function App() {
  const { isMobile, isNarrowDesktop } = useViewportSize()
  const [uiPrefs, setUiPrefs] = useState<UiPreferences>(() => loadUiPreferences())
  const isLegacy = uiPrefs.uiMode === 'legacy'

  // Section 3.1 G12: Start with a genuine blank project (F0), separate from Demo template
  const [projectsList, setProjectsList] = useState<Project[]>(() => [createBlankProject('16:9', 'Dự án mới')])
  const [project, setProject] = useState<Project>(() => projectsList[0])
  const [viewMode, setViewMode] = useState<'editor' | 'home'>('editor')
  const [mobileSheet, setMobileSheet] = useState<'edit' | 'assets' | null>(null)
  const [activeAssetTab, setActiveAssetTab] = useState<SidebarTab>('media')
  const [assetDrawerOpen, setAssetDrawerOpen] = useState<boolean>(() => !uiPrefs.sidebarCollapsed)
  const [inspectorGroup, setInspectorGroup] = useState<CapCutPropertyGroup | null>(null)
  const [focusToolId, setFocusToolId] = useState<string | null>(null)

  const [past, setPast] = useState<Project[]>([])
  const [future, setFuture] = useState<Project[]>([])
  const [clipboardClips, setClipboardClips] = useState<Clip[]>([])
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null)
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([])
  const [currentTime, setCurrentTime] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [snapEnabled, setSnapEnabled] = useState(true)
  const [magnetEnabled, setMagnetEnabled] = useState(true)
  const [showSafeZones, setShowSafeZones] = useState(false)
  const [canvasTool, setCanvasTool] = useState<'select' | 'hand'>('select')
  const [canvasZoom, setCanvasZoom] = useState<CanvasZoomMode>('fit')
  const [timelinePxPerSec, setTimelinePxPerSec] = useState(63)
  const [draggingTransition, setDraggingTransition] = useState<CatalogEffect | null>(null)

  const [exportOpen, setExportOpen] = useState(false)
  const [projectsOpen, setProjectsOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false)
  const [fixturesOpen, setFixturesOpen] = useState(false)

  const [serverOnline, setServerOnline] = useState(false)
  const [ffmpegAvailable, setFfmpegAvailable] = useState(false)
  const [storageInfo, setStorageInfo] = useState<{ metadata: string; objects: string; persistent: boolean } | undefined>(undefined)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved')
  const [saveStorage, setSaveStorage] = useState<'server' | 'local' | 'both' | 'none'>('local')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedAtLabel, setSavedAtLabel] = useState('Đã lưu')
  const [trackingBusy, setTrackingBusy] = useState(false)
  const [compareRetouchOriginal, setCompareRetouchOriginal] = useState(false)
  const [brokenMediaIds, setBrokenMediaIds] = useState<string[]>([])

  const mediaCacheRef = useRef(createMediaCache())
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const editorContainerRef = useRef<HTMLDivElement | null>(null)
  const activeProject = useRef(project)
  activeProject.current = project
  const lastProject = useRef(project)
  const revisions = useRef(new Map<string, number>())
  const writes = useRef(new Map<string, Promise<void>>())
  const [maxUploadMb, setMaxUploadMb] = useState<number>()
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({})
  const sidebarMedia = useMemo(() => project.media.map(m =>
    m.uploadStatus === 'uploading' && uploadProgress[m.id] !== undefined
      ? { ...m, uploadProgress: uploadProgress[m.id] } : m
  ), [project.media, uploadProgress])
  const stabilizeReqRef = useRef<Record<string, number>>({})
  const stabilizeAbortRef = useRef<Record<string, AbortController>>({})

  const duration = useMemo(() => getProjectDuration(project), [project])
  const selectedMatch = useMemo(() => findClip(project, selectedClipId), [project, selectedClipId])
  const selectedClip = selectedMatch?.clip ?? null

  const updateUiPrefs = useCallback((patch: Partial<UiPreferences>) => {
    setUiPrefs((prev) => {
      const next = { ...prev, ...patch }
      saveUiPreferences(next)
      return next
    })
  }, [])

  // Boot: check isolated workspace server & load saved projects
  useEffect(() => {
    let mounted = true
    const initial = activeProject.current
    checkServerHealth().then((h) => {
      if (!mounted) return
      setMaxUploadMb(h.maxUploadMb)
      setServerOnline(h.online)
      setFfmpegAvailable(h.ffmpegAvailable)
      setStorageInfo(h.storage)
    })
    loadProjectsLocally().then((saved) => {
      if (!mounted || saved.length === 0) return
      // A cold server can reply after the user has already started editing.
      if (activeProject.current !== initial) {
        setProjectsList(prev => [...prev, ...saved.filter(p => !prev.some(current => current.id === p.id))])
        return
      }
      lastProject.current = saved[0]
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

  // Hydrate persisted stabilize trajectories from IndexedDB into memory cache on project load/switch
  useEffect(() => {
    let cancelled = false
    void hydrateStabilizeCacheForProject(project).then((hydrated) => {
      if (cancelled || !hydrated) return
      const canvas = canvasRef.current
      const ctx = canvas?.getContext('2d')
      if (ctx) {
        renderProjectFrame(ctx, project, currentTime, mediaCacheRef.current, selectedClipId, undefined, {
          compareBeforeClipId: compareRetouchOriginal ? selectedClipId : null,
        })
      }
    })
    return () => {
      cancelled = true
    }
  }, [project.id])

  // Only probe workspace media, and only when source links change.
  const mediaLinks = useMemo(() => JSON.stringify(project.media.map(m =>
    [m.id, m.src?.startsWith('/api/media/') ? m.src : '', m.status === 'error']
  )), [project.media])
  useEffect(() => {
    const controller = new AbortController()
    const links: [string, string, boolean][] = JSON.parse(mediaLinks)
    const check = createTaskQueue(4)
    void Promise.all(links.map(([id, src, error]) => check(async () => {
      if (error) return id
      if (!src?.startsWith('/api/media/') || controller.signal.aborted) return null
      try {
        const res = await apiFetch(src, { method: 'HEAD', signal: controller.signal })
        return res.status === 404 || res.status === 410 ? id : null
      } catch { return null }
    }))).then(ids => {
      if (!controller.signal.aborted) setBrokenMediaIds(ids.filter((id): id is string => !!id))
    })
    return () => controller.abort()
  }, [mediaLinks])

  // Serialize writes per project. A slow response must never mark a newer edit as saved.
  const executeSave = useCallback((target: Project, forceOverwrite = false) => {
    const id = target.id
    if (activeProject.current === target) {
      setSaveStatus('saving')
      setSavedAtLabel(isLegacy ? 'Saving...' : 'Đang lưu...')
      setSaveError(null)
    }
    const task = (writes.current.get(id) ?? Promise.resolve()).then(async () => {
      const res = await saveProjectLocally(target, {
        expectedRevision: revisions.current.get(id) ?? target.revision,
        forceOverwrite,
      })
      if (res.ok) revisions.current.set(id, res.revision)
      if (activeProject.current !== target) return
      if (!res.ok) {
        setSaveStatus(res.conflict ? 'conflict' : 'error')
        setSaveError(res.error || 'Lưu thất bại')
        setSavedAtLabel(res.conflict ? 'Xung đột' : 'Lỗi lưu')
        return
      }
      setSaveStorage(res.storage)
      setSaveStatus('saved')
      setSavedAtLabel(res.storage === 'local' ? 'Đã lưu trên thiết bị' : 'Đã lưu')
    }).catch(() => {
      if (activeProject.current === target) setSaveStatus('error')
    }).finally(() => {
      if (writes.current.get(id) === task) writes.current.delete(id)
    })
    writes.current.set(id, task)
    return task
  }, [isLegacy])

  const pendingSave = useRef<Project | null>(null)
  useEffect(() => {
    if (pendingSave.current && pendingSave.current.id !== project.id) {
      void executeSave(pendingSave.current)
      pendingSave.current = null
    }
    if (lastProject.current === project && pendingSave.current !== project) return
    lastProject.current = project
    pendingSave.current = project
    setProjectsList(prev => [project, ...prev.filter(p => p.id !== project.id)])
    setSaveStatus('unsaved')
    setSavedAtLabel(isLegacy ? 'Saving...' : 'Chưa lưu')
    const timer = setTimeout(() => {
      pendingSave.current = null
      void executeSave(project)
    }, 450)
    return () => clearTimeout(timer)
  }, [project, executeSave, isLegacy])

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (saveStatus !== 'saved' || writes.current.size > 0) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    const onOnline = () => {
      if (saveStatus === 'saved' && saveStorage === 'local' && !project.media.some(m => m.src?.startsWith('blob:'))) {
        void executeSave(project)
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('online', onOnline)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('online', onOnline)
    }
  }, [saveStatus, saveStorage, project, executeSave])

  // On narrow desktops (<1180px), keep stage roomy when opening left vs right drawer
  // On mobile (<768px), open the mobile bottom sheets instead of hidden desktop drawers
  const handleToggleAssetDrawer = useCallback(
    (open: boolean) => {
      if (isMobile) {
        setMobileSheet(open ? 'assets' : null)
        return
      }
      setAssetDrawerOpen(open)
      if (open && isNarrowDesktop) {
        setInspectorGroup(null)
      }
    },
    [isMobile, isNarrowDesktop]
  )

  const handleChangeInspectorGroup = useCallback(
    (group: CapCutPropertyGroup | null) => {
      setInspectorGroup(group)
      if (group !== 'smart') setCompareRetouchOriginal(false)
      if (isMobile && group) {
        setMobileSheet('edit')
        return
      }
      if (group && isNarrowDesktop) {
        setAssetDrawerOpen(false)
      }
    },
    [isMobile, isNarrowDesktop]
  )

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
    setCompareRetouchOriginal(false)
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
      if (selectedClipId && !findClip(previous, selectedClipId)) {
        selectSingleClip(null)
      }
      return prevPast.slice(0, -1)
    })
  }, [project, selectedClipId, selectSingleClip])

  const handleRedo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture
      const next = prevFuture[0]
      setPast((p) => [...p, project])
      setProject(next)
      if (selectedClipId && !findClip(next, selectedClipId)) {
        selectSingleClip(null)
      }
      return prevFuture.slice(1)
    })
  }, [project, selectedClipId, selectSingleClip])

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
      toast.success('Đã tách clip tại đầu phát')
    } else {
      toast.info('Đặt đầu phát vào bên trong clip đang chọn để tách')
    }
  }, [project, selectedClipId, currentTime, commitProject, selectSingleClip])

  const handleDeleteLeft = useCallback(() => {
    if (!selectedClipId) return
    const next = deleteLeftOfPlayhead(project, selectedClipId, currentTime)
    if (next !== project) {
      commitProject(next)
      toast.success('Đã xóa phần bên trái đầu phát')
    } else {
      toast.info('Đặt đầu phát vào bên trong clip để cắt trái')
    }
  }, [project, selectedClipId, currentTime, commitProject])

  const handleDeleteRight = useCallback(() => {
    if (!selectedClipId) return
    const next = deleteRightOfPlayhead(project, selectedClipId, currentTime)
    if (next !== project) {
      commitProject(next)
      toast.success('Đã xóa phần bên phải đầu phát')
    } else {
      toast.info('Đặt đầu phát vào bên trong clip để cắt phải')
    }
  }, [project, selectedClipId, currentTime, commitProject])

  const handleDuplicateClip = useCallback(() => {
    if (!selectedClipId) return
    const res = duplicateClipInProject(project, selectedClipId)
    if (res.newClipId) {
      commitProject(res.project)
      selectSingleClip(res.newClipId)
      toast.success('Đã nhân đôi clip')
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

  const handleCopyClips = useCallback(() => {
    const ids = selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : []
    const clips = ids
      .map((id) => findClip(project, id)?.clip)
      .filter((c): c is Clip => Boolean(c))
      .map((c) => structuredClone(c))
    if (clips.length > 0) {
      setClipboardClips(clips)
      toast.success(`Đã sao chép ${clips.length} clip`)
    }
  }, [project, selectedClipId, selectedClipIds])

  const handleCutClips = useCallback(() => {
    handleCopyClips()
    handleDeleteClip(false)
  }, [handleCopyClips, handleDeleteClip])

  const handlePasteClips = useCallback(() => {
    if (clipboardClips.length === 0) return
    let nextProj = project
    const pastedIds: string[] = []
    for (const orig of clipboardClips) {
      const tr = nextProj.tracks.find((t) => t.id === orig.trackId) || nextProj.tracks.find((t) => t.type === 'video')
      const targetType: TrackType = tr?.type || 'video'
      const { project: withTr, trackId } = findNonOverlappingTrack(nextProj, targetType, currentTime, orig.duration)
      const newId = `clip-paste-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      const cloned: Clip = {
        ...structuredClone(orig),
        id: newId,
        trackId,
        start: Number(currentTime.toFixed(3)),
      }
      pastedIds.push(newId)
      nextProj = {
        ...withTr,
        tracks: withTr.tracks.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, cloned].sort((a, b) => a.start - b.start) } : t)),
      }
    }
    commitProject(nextProj)
    if (pastedIds[0]) selectSingleClip(pastedIds[0])
    toast.success('Đã dán clip tại đầu phát')
  }, [clipboardClips, project, currentTime, commitProject, selectSingleClip])

  const handleReverseClip = useCallback(() => {
    if (!selectedClip) return
    commitProject((prev) =>
      updateClipInProject(prev, selectedClip.id, (c) => ({
        ...c,
        speed: { ...c.speed, reverse: !c.speed.reverse },
      }))
    )
    toast.success(selectedClip.speed.reverse ? 'Đã khôi phục phát xuôi' : 'Đã bật phát đảo ngược')
  }, [selectedClip, commitProject])

  const handleMirrorClip = useCallback(() => {
    if (!selectedClip) return
    commitProject((prev) =>
      updateClipInProject(prev, selectedClip.id, (c) => ({ ...c, flipH: !c.flipH }))
    )
  }, [selectedClip, commitProject])

  const handleRotateClip = useCallback(() => {
    if (!selectedClip) return
    commitProject((prev) =>
      updateClipInProject(prev, selectedClip.id, (c) => {
        let nextRot = ((c.rotation || 0) + 90) % 360
        if (nextRot > 180) nextRot -= 360
        return { ...c, rotation: nextRot }
      })
    )
  }, [selectedClip, commitProject])

  const handleCaptureCoverFromTimeline = useCallback(() => {
    const c = canvasRef.current
    if (!c) return
    try {
      const dataUrl = c.toDataURL('image/png')
      commitProject((p) => ({ ...p, thumbnail: dataUrl }))
      toast.success('Đã chụp ảnh bìa dự án')
    } catch {}
  }, [commitProject])

  const handleDetachAudio = useCallback(() => {
    if (!selectedClipId) return
    const res = detachAudioFromClip(project, selectedClipId)
    if (res.audioClipId) {
      commitProject(res.project)
      selectSingleClip(res.audioClipId)
      toast.success('Đã tách âm thanh sang hàng Âm thanh')
    } else {
      toast.info('Chọn clip video có âm thanh để tách')
    }
  }, [project, selectedClipId, commitProject, selectSingleClip])

  const handleCompoundToggle = useCallback(() => {
    if (selectedClip?.compoundChildren?.length) {
      const res = uncompoundClipInProject(project, selectedClip.id)
      if (res.restoredIds.length > 0) {
        commitProject(res.project)
        selectSingleClip(res.restoredIds[0])
        toast.success(`Đã rã ${res.restoredIds.length} clip`)
      }
      return
    }
    const targetIds = selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : []
    if (targetIds.length === 0) return
    const res = compoundClipsInProject(project, targetIds)
    if (res.compoundClipId) {
      commitProject(res.project)
      selectSingleClip(res.compoundClipId)
      toast.success('Đã gộp thành Compound Clip')
    }
  }, [project, selectedClip, selectedClipId, selectedClipIds, commitProject, selectSingleClip])

  const handleAddAdjustmentLayer = useCallback(() => {
    const res = addAdjustmentLayerClip(project, currentTime, 4)
    commitProject(res.project)
    selectSingleClip(res.clipId)
    if (!isLegacy) setInspectorGroup('basic')
    toast.success('Đã thêm lớp điều chỉnh')
  }, [project, currentTime, commitProject, selectSingleClip, isLegacy])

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
      name: 'Đóng băng 2s',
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
    toast.success('Đã chèn khung hình đóng băng 2.0s')
  }, [project, currentTime, commitProject, selectSingleClip])

  const handleAddMarker = useCallback(() => {
    commitProject((prev) => ({
      ...prev,
      markers: [
        ...prev.markers,
        {
          id: `mk-${Date.now()}`,
          time: Number(currentTime.toFixed(2)),
          label: `Mốc ${prev.markers.length + 1}`,
          color: '#00C4CC',
        },
      ],
    }))
    toast.success(`Đã thêm dấu mốc tại ${currentTime.toFixed(2)}s`)
  }, [currentTime, commitProject])

  const handleDetectBeats = useCallback(
    async (targetClip?: Clip) => {
      const realMarkers = await detectBeatsFromProjectAudio(project, targetClip)
      if (realMarkers.length > 0) {
        commitProject((prev) => ({ ...prev, markers: realMarkers }))
        toast.success(`Đã phát hiện ${realMarkers.length} mốc nhịp âm thanh`)
      } else {
        const fallback = Array.from({ length: 6 }, (_, i) => ({
          id: `beat-${Date.now()}-${i}`,
          time: Number(((i + 1) * 1.0).toFixed(2)),
          label: `Nhịp ${i + 1}`,
          color: '#00C4CC',
        }))
        commitProject((prev) => ({ ...prev, markers: fallback }))
        toast.info('Không thấy nhịp âm thanh rõ ràng — đã thêm 6 mốc đều')
      }
    },
    [project, commitProject]
  )

  // Centralized Keyboard Shortcut Dispatcher (Section 5: IME guard, focus priority, Mac/Win)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (viewMode !== 'editor') return
      if (e.isComposing || e.keyCode === 229) return

      // Escape closes topmost active layer first (Section 5)
      if (e.key === 'Escape') {
        if (exportOpen) { setExportOpen(false); return }
        if (shortcutsOpen) { setShortcutsOpen(false); return }
        if (projectsOpen) { setProjectsOpen(false); return }
        if (diagnosticsOpen) { setDiagnosticsOpen(false); return }
        if (fixturesOpen) { setFixturesOpen(false); return }
        if (inspectorGroup) { setInspectorGroup(null); return }
        if (assetDrawerOpen && isNarrowDesktop) { setAssetDrawerOpen(false); return }
        if (selectedClipId) { selectSingleClip(null); return }
        return
      }

      const targetEl = e.target as HTMLElement | null
      const tag = targetEl?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || targetEl?.isContentEditable) {
        return
      }

      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()

      if (e.code === 'Space') {
        e.preventDefault()
        setIsPlaying((p) => !p)
      } else if (mod && e.shiftKey && key === 'z') {
        e.preventDefault()
        handleRedo()
      } else if (mod && key === 'z') {
        e.preventDefault()
        handleUndo()
      } else if (mod && key === 'y') {
        e.preventDefault()
        handleRedo()
      } else if (mod && key === 'b') {
        e.preventDefault()
        handleSplitClip()
      } else if (mod && key === 'a') {
        e.preventDefault()
        const allIds = project.tracks.flatMap((t) => t.clips.map((c) => c.id))
        if (allIds.length > 0) {
          setSelectedClipId(allIds[0])
          setSelectedClipIds(allIds)
        }
      } else if (mod && key === 'c') {
        e.preventDefault()
        handleCopyClips()
      } else if (mod && key === 'x') {
        e.preventDefault()
        handleCutClips()
      } else if (mod && key === 'v') {
        e.preventDefault()
        handlePasteClips()
      } else if (mod && key === 'd') {
        e.preventDefault()
        handleDuplicateClip()
      } else if (mod && e.shiftKey && key === 's') {
        e.preventDefault()
        handleDetachAudio()
      } else if (mod && e.shiftKey && key === 'f') {
        e.preventDefault()
        editorContainerRef.current?.requestFullscreen?.().catch(() => {})
      } else if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault()
        setTimelinePxPerSec((z) => Math.min(180, z + 14))
      } else if (mod && e.key === '-') {
        e.preventDefault()
        setTimelinePxPerSec((z) => Math.max(1, z - 14))
      } else if (mod && e.key === 'ArrowLeft') {
        e.preventDefault()
        setCurrentTime((t) => Math.max(0, t - 1 / Math.max(1, project.fps)))
      } else if (mod && e.key === 'ArrowRight') {
        e.preventDefault()
        setCurrentTime((t) => Math.min(duration, t + 1 / Math.max(1, project.fps)))
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        handleDeleteClip(e.shiftKey)
      } else if (!mod && !e.shiftKey && key === 'v') {
        setCanvasTool('select')
      } else if (!mod && !e.shiftKey && key === 'h') {
        setCanvasTool('hand')
      } else if (!mod && e.shiftKey && key === 'f') {
        setCanvasZoom('fit')
      } else if (!mod && e.shiftKey && e.code === 'Digit0') {
        setCanvasZoom('50%')
      } else if (!mod && e.shiftKey && e.code === 'Digit1') {
        setCanvasZoom('100%')
      } else if (!mod && e.shiftKey && e.code === 'Digit2') {
        setCanvasZoom('200%')
      } else if (!mod && e.shiftKey && (e.key === '+' || e.key === '=')) {
        const order: CanvasZoomMode[] = ['50%', 'fit', '100%', '150%', '200%']
        const idx = order.indexOf(canvasZoom)
        setCanvasZoom(order[Math.min(order.length - 1, idx + 1)])
      } else if (!mod && e.shiftKey && (e.key === '-' || e.key === '_')) {
        const order: CanvasZoomMode[] = ['50%', 'fit', '100%', '150%', '200%']
        const idx = order.indexOf(canvasZoom)
        setCanvasZoom(order[Math.max(0, idx - 1)])
      } else if (!mod && selectedClip && selectedClip.kind !== 'audio' && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault()
        // Nudge selected visual clip by ~1px in project coordinates
        const stepX = (2 / Math.max(1, project.width)) * 100
        const stepY = (2 / Math.max(1, project.height)) * 100
        const dx = e.key === 'ArrowLeft' ? -stepX : e.key === 'ArrowRight' ? stepX : 0
        const dy = e.key === 'ArrowUp' ? -stepY : e.key === 'ArrowDown' ? stepY : 0
        commitProject((prev) =>
          updateClipInProject(prev, selectedClip.id, (c) => ({
            ...c,
            x: Number((c.x + dx).toFixed(2)),
            y: Number((c.y + dy).toFixed(2)),
          }))
        )
      } else if (!mod && key === 'm') {
        handleAddMarker()
      } else if (!mod && key === 'f') {
        handleFreezeFrame()
      } else if (!mod && key === 'n') {
        setSnapEnabled((s) => !s)
      } else if (!mod && key === 's') {
        setMagnetEnabled((m) => !m)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    viewMode,
    exportOpen,
    shortcutsOpen,
    projectsOpen,
    diagnosticsOpen,
    fixturesOpen,
    inspectorGroup,
    assetDrawerOpen,
    isNarrowDesktop,
    selectedClipId,
    selectedClip,
    selectSingleClip,
    handleUndo,
    handleRedo,
    handleSplitClip,
    handleCopyClips,
    handleCutClips,
    handlePasteClips,
    handleDuplicateClip,
    handleDetachAudio,
    handleDeleteClip,
    handleAddMarker,
    handleFreezeFrame,
    project,
    duration,
    canvasZoom,
    commitProject,
  ])

  const backgroundProjects = useRef(projectsList)
  backgroundProjects.current = projectsList
  const updateMedia = useCallback((transform: (p: Project) => Project) => {
    setProject(transform)
    setPast(history => history.map(transform))
    setFuture(history => history.map(transform))
    // Uploads can finish after the user opens a different project.
    const inactive = backgroundProjects.current.filter(p => p.id !== activeProject.current.id)
    for (const previous of inactive) {
      const next = transform(previous)
      if (next === previous) continue
      backgroundProjects.current = backgroundProjects.current.map(p => p.id === next.id ? next : p)
      setProjectsList(list => list.map(p => p.id === next.id ? next : p))
      void executeSave(next)
    }
  }, [executeSave])

  const uploadAsset = useCallback(async (asset: MediaAsset, file: File) => {
    const { id, src } = asset
    let lastPct = -1
    const uploaded = await queueUpload(() => uploadMediaWithProgress(file, {
      localUrl: src,
      verifiedMeta: asset.durationVerified
        ? { duration: asset.duration, width: asset.width, height: asset.height, hasAudio: asset.hasAudio }
        : undefined,
      onProgress: pct => {
        if (pct < 100 && pct - lastPct < 5) return
        lastPct = pct
        setUploadProgress(prev => ({ ...prev, [id]: pct }))
      },
    }))
    setUploadProgress(prev => {
      const next = { ...prev }
      delete next[id]
      return next
    })
    if (uploaded.storedLocally && uploaded.url !== src) {
      const meta = uploaded.mediaMeta
      updateMedia(prev => {
        if (!prev.media.some(m => m.id === id && m.src === src)) return prev
        return syncMediaAssetMetadata(prev, id, {
          oldSrc: src, newSrc: uploaded.url, ...meta,
          durationVerified: meta?.duration ? true : undefined,
          storedLocally: true, uploadStatus: 'synced', uploadProgress: 100,
        })
      })
      forgetPendingFile(src)
    } else {
      const error = uploaded.error || 'Chưa đồng bộ được tệp.'
      updateMedia(prev => updateAsset(prev, id, src, {
        uploadStatus: 'local-only', uploadProgress: 0, errorMessage: error,
      }))
      toast.error(`${file.name} · ${error} Chọn Thử lại trong thư viện.`)
    }
  }, [updateMedia])

  const handleRetryMedia = (id: string) => {
    const asset = project.media.find(m => m.id === id)
    const file = asset && pendingFile(asset.src)
    if (!asset || !file || asset.status === 'error') return setDiagnosticsOpen(true)
    setProject(prev => updateAsset(prev, id, asset.src, { uploadStatus: 'uploading', errorMessage: undefined }))
    void uploadAsset(asset, file)
  }

  const handleMediaMetadataResolved = useCallback(
    (src: string, meta: { duration: number; width?: number; height?: number }) => {
      if (!Number.isFinite(meta.duration) || meta.duration <= 0) return
      const cleanDur = Number(meta.duration.toFixed(2))
      setProject((prev) => {
        const asset = prev.media.find((m) => m.src === src)
        if (!asset || (asset.origin || 'uploaded') !== 'uploaded') return prev
        const needsDurHeal =
          asset.durationVerified === false ||
          (Math.abs(asset.duration - 5) < 0.05 && cleanDur > 5.5)
        const hasUnverifiedClip = prev.tracks.some((tr) =>
          tr.clips.some(
            (c) =>
              (c.mediaId === asset.id || c.src === src) &&
              (c.durationVerified === false ||
                (c.sourceDuration === undefined &&
                  (c.sourceStart || 0) === 0 &&
                  Math.abs(c.duration - 5) < 0.05 &&
                  cleanDur > 5.5) ||
                c.sourceDuration === undefined)
          )
        )
        if (!needsDurHeal && !hasUnverifiedClip) return prev
        return syncMediaAssetMetadata(prev, asset.id, {
          duration: cleanDur,
          durationVerified: needsDurHeal ? true : undefined,
          width: meta.width,
          height: meta.height,
        })
      })
    },
    []
  )

  const handleImportFiles = async (files: FileList | File[], backgroundClipId?: string) => {
    const fileList = Array.from(files)
    await Promise.all(
      fileList.map(file => queueProbe(async () => {
        const reason = mediaFileError(file, maxUploadMb)
        if (reason) { toast.error(`${file.name} · ${reason}`); return }
        if (activeProject.current.id !== project.id) return
        const tempId = `media-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
        const kind = resolveMediaKind(file)
        const localUrl = createMediaUrl(file)

        // Show asset immediately backed by local ObjectURL while metadata is probed
        const readingAsset: MediaAsset = {
          id: tempId,
          name: file.name,
          kind,
          src: localUrl,
          duration: 0,
          durationVerified: false,
          origin: 'uploaded',
          status: 'reading',
          uploadStatus: 'uploading',
          uploadProgress: 0,
          fileSize: file.size,
          createdAt: new Date().toISOString(),
        }
        commitProject(prev => {
          const next = { ...prev, media: [readingAsset, ...prev.media] }
          return backgroundClipId ? updateClipInProject(next, backgroundClipId, clip => ({
            ...clip, changeBg: { ...clip.changeBg!, mode: 'image', imageSrc: localUrl },
          })) : next
        })

        try {
          let dur = 5
          let durationVerified = kind === 'image'
          let dims: { width?: number; height?: number } = {}
          const hasAudio = kind === 'audio' || kind === 'video'

          if (kind === 'video' || kind === 'audio') {
            const probe = await probeMediaMetadata(kind, localUrl, file)
            if (probe.verified && probe.duration && probe.duration > 0) {
              dur = probe.duration
              durationVerified = true
            } else {
              dur = 5
              durationVerified = false
            }
            if (probe.width || probe.height) {
              dims = { width: probe.width, height: probe.height }
            }
          } else if (kind === 'image') {
            dims = await probeImageSize(localUrl)
          }

          const readyAsset: MediaAsset = {
            id: tempId,
            name: file.name,
            kind,
            src: localUrl,
            duration: dur,
            durationVerified,
            width: dims.width,
            height: dims.height,
            thumbnail: kind === 'image' ? localUrl : undefined,
            hasAudio,
            storedLocally: false,
            uploadStatus: 'uploading',
            uploadProgress: 0,
            fileSize: file.size,
            origin: 'uploaded',
            status: 'ready',
            createdAt: readingAsset.createdAt,
          }

          updateMedia(prev => updateAsset(prev, tempId, localUrl, readyAsset))
          toast.success(`Đã nhập ${file.name} — có thể chỉnh sửa ngay`)
          void uploadAsset(readyAsset, file)

          if (kind === 'video') {
            void sampleVideoThumbnail(localUrl, dur).then(info => {
              if (!info.thumb && !info.width && !info.height) return
              updateMedia(prev => {
                const asset = prev.media.find(m => m.id === tempId)
                if (!asset || (asset.src !== localUrl && resolveFastMediaSrc(asset.src) !== localUrl)) return prev
                return updateAsset(prev, tempId, asset.src, {
                  thumbnail: info.thumb ?? asset.thumbnail,
                  width: info.width || asset.width, height: info.height || asset.height,
                })
              })
            })
          }
          if (kind !== 'image' && file.size <= 12 * 1024 * 1024) {
            void extractAudioWaveformPeaks(localUrl, 48, {
              maxBytes: 12 * 1024 * 1024, timeoutMs: 2500,
            }).then(wf => {
              if (!wf) return
              updateMedia(prev => {
                const asset = prev.media.find(m => m.id === tempId)
                if (!asset || resolveFastMediaSrc(asset.src) !== localUrl) return prev
                return updateAsset(prev, tempId, asset.src, { waveform: wf, hasAudio: true })
              })
            })
          }
        } catch {
          updateMedia(prev => updateAsset(prev, tempId, localUrl, {
            status: 'error', uploadStatus: 'error', errorMessage: 'Không đọc được tệp',
          }))
          toast.error(`Lỗi khi đọc tệp ${file.name}`)
        }
      }))
    )
  }

  const handleRelinkMedia = async (assetId: string, file: File) => {
    const asset = project.media.find(m => m.id === assetId)
    const reason = mediaFileError(file, maxUploadMb)
    if (reason) return void toast.error(reason)
    if (!asset || asset.kind !== resolveMediaKind(file)) return void toast.error('Hãy chọn tệp cùng loại với nguồn cũ.')
    const localUrl = createMediaUrl(file)
    let dur: number | undefined
    if (asset.kind === 'image') {
      try {
        await probeImageSize(localUrl)
      } catch {
        forgetPendingFile(localUrl)
        URL.revokeObjectURL(localUrl)
        return void toast.error('Không đọc được ảnh thay thế.')
      }
    } else {
      const probe = await probeMediaMetadata(asset.kind, localUrl, file)
      if (probe.verified && probe.duration && probe.duration > 0) dur = probe.duration
    }
    if (activeProject.current.id !== project.id) {
      forgetPendingFile(localUrl)
      URL.revokeObjectURL(localUrl)
      return
    }
    const patch = { fileSize: file.size, storedLocally: false, uploadStatus: 'uploading' as const, uploadProgress: 0 }
    commitProject(prev => updateAsset(relinkMediaAsset(prev, assetId, localUrl, file.name, dur), assetId, localUrl, patch))
    setBrokenMediaIds(prev => prev.filter(id => id !== assetId))
    toast.success(`Đã liên kết lại nguồn: ${file.name}`)
    void uploadAsset({ ...asset, ...patch, src: localUrl, duration: dur || asset.duration, durationVerified: !!dur, width: undefined, height: undefined }, file)
  }

  const handleDeleteMedia = (id: string) => {
    const asset = project.media.find(m => m.id === id)
    if (!asset) return
    const used = (clip: Clip): boolean => clip.mediaId === id || clip.src === asset.src ||
      clip.changeBg?.imageSrc === asset.src || !!clip.compoundChildren?.some(used)
    if (project.tracks.some(track => track.clips.some(used))) {
      toast.info('Tệp đang được sử dụng. Hãy bỏ khỏi timeline hoặc nền trước khi xóa.')
      return
    }
    commitProject(prev => ({ ...prev, media: prev.media.filter(m => m.id !== id) }))
  }

  const handleInsertMediaToTimeline = (asset: MediaAsset) => {
    if (asset.status === 'error') {
      toast.error('Tệp này đang bị lỗi, hãy liên kết lại trước khi thêm')
      return
    }
    if (asset.status === 'reading') {
      toast.info('Đang đọc thời lượng tệp gốc, vui lòng chờ giây lát...')
      return
    }
    const targetType: TrackType = asset.kind === 'audio' ? 'audio' : 'video'
    let track = project.tracks.find((t) => t.type === targetType)
    if (!track) {
      const withTrack = addTrackToProject(project, targetType)
      track = withTrack.tracks[withTrack.tracks.length - 1]
    }

    let effectiveDuration = asset.duration > 0 ? asset.duration : 5
    let durationVerified = asset.kind === 'image' ? true : asset.durationVerified !== false
    if (asset.kind === 'video' || asset.kind === 'audio') {
      const cachedEl =
        asset.kind === 'video'
          ? mediaCacheRef.current.videos.get(asset.src)
          : mediaCacheRef.current.audios.get(asset.src)
      if (cachedEl && Number.isFinite(cachedEl.duration) && cachedEl.duration > 0) {
        if (!durationVerified || (Math.abs(effectiveDuration - 5) < 0.05 && cachedEl.duration > 5.5)) {
          effectiveDuration = Number(cachedEl.duration.toFixed(2))
          durationVerified = true
        }
      }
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
      duration: effectiveDuration,
      sourceDuration: durationVerified ? effectiveDuration : undefined,
      durationVerified,
      waveform: asset.waveform,
    })

    const isProjectEmpty = project.tracks.every((t) => t.clips.length === 0)
    commitProject((prev) => {
      const hasTrack = prev.tracks.some((t) => t.id === track!.id)
      const tracks = hasTrack ? prev.tracks : [...prev.tracks, track!]
      const nextOriginalW = isProjectEmpty && asset.width ? asset.width : prev.originalWidth
      const nextOriginalH = isProjectEmpty && asset.height ? asset.height : prev.originalHeight

      // Auto-adapt blank default project canvas to the first video/photo's aspect ratio (CapCut parity)
      let nextRatioPatch: Partial<Project> = {}
      if (
        isProjectEmpty &&
        prev.aspectRatio === '16:9' &&
        (asset.kind === 'video' || asset.kind === 'image') &&
        asset.width &&
        asset.height
      ) {
        const srcAr = asset.width / Math.max(1, asset.height)
        if (Math.abs(srcAr - 16 / 9) > 0.12) {
          const candidates: AspectRatio[] = ['9:16', '3:4', '4:5', '1:1', '4:3', '16:9', '21:9']
          let best: AspectRatio = 'original'
          let bestDiff = 0.08
          for (const r of candidates) {
            const dim = ASPECT_RATIOS[r]
            const diff = Math.abs(dim.width / dim.height - srcAr)
            if (diff < bestDiff) {
              bestDiff = diff
              best = r
            }
          }
          if (best === 'original') {
            nextRatioPatch = { aspectRatio: 'original', width: asset.width, height: asset.height }
          } else {
            nextRatioPatch = { aspectRatio: best, width: ASPECT_RATIOS[best].width, height: ASPECT_RATIOS[best].height }
          }
        }
      }

      return {
        ...prev,
        ...nextRatioPatch,
        originalWidth: nextOriginalW,
        originalHeight: nextOriginalH,
        media:
          durationVerified && effectiveDuration !== asset.duration
            ? prev.media.map((m) =>
                m.id === asset.id ? { ...m, duration: effectiveDuration, durationVerified: true } : m
              )
            : prev.media,
        tracks: tracks.map((t) => (t.id === track!.id ? { ...t, clips: [...t.clips, clip] } : t)),
      }
    })
    selectSingleClip(clip.id)
    toast.success(`Đã thêm ${asset.name} vào timeline`)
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
    toast.success(`Đã thêm ${name}`)
  }

  const handleAddTextClip = (
    preset?: CatalogTextPreset,
    customContent?: string,
    effectPatch?: Partial<TextStyleConfig>,
    fontSizeOverride?: number
  ) => {
    const start = Number(currentTime.toFixed(2))
    const clipDuration = 3.5
    const style = preset?.style || {}
    const { x, y } = computeStaggeredOverlayPosition(project, 'text', start, clipDuration)
    const { project: withTrack, trackId } = findNonOverlappingTrack(project, 'text', start, clipDuration)
    const content = customContent || (style.content as string) || 'Văn bản mới'
    const clip = createDefaultClip({
      id: `text-${Date.now()}`,
      trackId,
      name: preset ? `Chữ: ${preset.name}` : content.slice(0, 20),
      kind: 'text',
      start,
      duration: clipDuration,
      x,
      y,
      text: {
        ...DEFAULT_TEXT_STYLE,
        content,
        fontFamily: (style.fontFamily as string) || DEFAULT_TEXT_STYLE.fontFamily,
        fontSize: fontSizeOverride || DEFAULT_TEXT_STYLE.fontSize,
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
    if (!isLegacy) setInspectorGroup('text')
    toast.success(`Đã thêm ${clip.name}`)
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
      toast.success(`Đã áp dụng hiệu ứng chữ ${preset.name}`)
    } else {
      handleAddTextClip(undefined, `Chữ ${preset.name}`, preset.patch)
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
      name: `Giọng: ${text.slice(0, 18)}`,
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
    toast.success('Đã tạo giọng đọc và phụ đề')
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
            origin: 'generated' as const,
            status: 'ready' as const,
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
    toast.success('Đã tạo âm thanh đọc từ lớp chữ')
  }

  const handleImportSrt = (captionText: string, filename = 'captions.srt') => {
    const parsedRes = parseCaptionsFile(captionText, filename, 'tmp')
    if (parsedRes.clips.length === 0) {
      toast.error('Không tìm thấy dòng phụ đề hợp lệ (hỗ trợ SRT/VTT/ASS/LRC)')
      return
    }
    const minStart = Math.min(...parsedRes.clips.map((c) => c.start))
    const maxEnd = Math.max(...parsedRes.clips.map((c) => c.start + c.duration))
    const { project: withTrack, trackId } = findNonOverlappingTrack(
      project,
      'text',
      minStart,
      Math.max(0.4, maxEnd - minStart)
    )
    const captions = parsedRes.clips.map((c) => ({ ...c, trackId }))
    commitProject({
      ...withTrack,
      tracks: withTrack.tracks.map((tr) => (tr.id === trackId ? { ...tr, clips: [...tr.clips, ...captions] } : tr)),
    })
    selectSingleClip(captions[0].id)
    toast.success(`Đã nhập ${captions.length} câu phụ đề (.${parsedRes.format.toUpperCase()})`)
    for (const w of parsedRes.warnings) toast.info(w)
  }

  const handleAddManualCaption = (start: number, dur: number, content: string) => {
    const { project: withTrack, trackId } = findNonOverlappingTrack(project, 'text', start, dur)
    const clip = createDefaultClip({
      id: `cap-man-${Date.now()}`,
      trackId,
      name: content.slice(0, 22),
      kind: 'text',
      start: Number(start.toFixed(3)),
      duration: Number(Math.max(0.2, dur).toFixed(3)),
      y: 62,
      text: { ...DEFAULT_TEXT_STYLE, content, fontSize: 44, bgEnabled: true, bgColor: '#000000', bgOpacity: 70, strokeWidth: 2 },
    })
    commitProject({
      ...withTrack,
      tracks: withTrack.tracks.map((tr) => (tr.id === trackId ? { ...tr, clips: [...tr.clips, clip] } : tr)),
    })
    selectSingleClip(clip.id)
  }

  const handleExportCaptions = (format: 'srt' | 'vtt') => {
    const content = exportProjectCaptions(project, format)
    if (!content.trim() || content.trim() === 'WEBVTT') {
      toast.info('Hãy thêm văn bản hoặc phụ đề trước khi xuất tệp phụ đề')
      return
    }
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${project.name.replace(/\s+/g, '_')}.${format}`
    a.click()
    URL.revokeObjectURL(url)
    toast.success(`Đã xuất phụ đề .${format.toUpperCase()}`)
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
    toast.success(`Đã thêm nhãn dán ${name}`)
  }

  const handleApplyFilter = (filterId: string, name: string) => {
    if (!selectedClip) {
      toast.info('Chọn một clip hình ảnh hoặc video trước khi áp bộ lọc')
      return
    }
    commitProject((prev) =>
      updateClipInProject(prev, selectedClip.id, (c) => ({ ...c, filterId: filterId || undefined }))
    )
    toast.success(filterId ? `Đã áp dụng bộ lọc: ${name}` : 'Đã gỡ bộ lọc (về Gốc)')
  }

  const handleApplyEffect = (effect: CatalogEffect, asTrackClip: boolean) => {
    if (asTrackClip || !selectedClip) {
      let track = project.tracks.find((t) => t.type === 'effect')
      let baseProj = project
      if (!track) {
        baseProj = addTrackToProject(project, 'effect')
        track = baseProj.tracks[baseProj.tracks.length - 1]
      }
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
      commitProject({
        ...baseProj,
        tracks: baseProj.tracks.map((tr) => (tr.id === track!.id ? { ...tr, clips: [...tr.clips, clip] } : tr)),
      })
      selectSingleClip(clip.id)
      toast.success(`Đã thêm lớp hiệu ứng ${effect.name}`)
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
      toast.success(`Đã áp hiệu ứng ${effect.name} vào ${selectedClip.name}`)
    }
  }

  const handleApplyTransition = (transitionId: string, name: string) => {
    const junctions = findTrackJunctions(project)
    if (junctions.length === 0) {
      toast.info('Cần ít nhất 2 clip liền nhau trên cùng hàng để tạo chuyển tiếp (hoặc kéo thả vào điểm nối)')
      return
    }
    const target =
      (selectedClipId &&
        junctions.find((j) => j.leftClip.id === selectedClipId || j.rightClip.id === selectedClipId)) ||
      junctions[0]
    const res = applyTransitionToJunction(
      project,
      target.trackId,
      target.leftClip.id,
      target.rightClip.id,
      transitionId,
      name,
      0.6
    )
    commitProject(res.project)
    toast.success(`Đã áp dụng chuyển tiếp ${name} tại điểm nối`)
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
      toast.success('Đã chuyển khung sang 9:16 dọc')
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
          .map((seg, i) => `${i + 1}\n${formatSrtTime(seg.start)} --> ${formatSrtTime(seg.end)}\n[Đoạn thoại ${i + 1}]`)
          .join('\n\n')
        handleImportSrt(srt, 'vad.srt')
        return
      }
      toast.info('Không phát hiện đoạn âm thanh có tiếng nói trên timeline')
      return
    }
    if (!selectedClip) {
      toast.info('Hãy chọn một clip trước khi dùng công cụ này')
      return
    }
    if (tool === 'chroma') {
      commitProject((prev) =>
        updateClipInProject(prev, selectedClip.id, (c) => ({
          ...c,
          chromaKey: { ...c.chromaKey, enabled: true },
        }))
      )
      toast.success('Đã bật lọc màu nền (Chroma Key)')
    } else if (tool === 'cutout') {
      commitProject((prev) =>
        updateClipInProject(prev, selectedClip.id, (c) => ({ ...c, smartCutout: true }))
      )
      toast.success('Đã bật tách chủ thể cục bộ')
    } else if (tool === 'enhance') {
      commitProject((prev) =>
        updateClipInProject(prev, selectedClip.id, (c) => ({
          ...c,
          beautySmooth: 45,
          retouch: { ...c.retouch, smooth: 45, auto: 35 },
          adjustments: { ...c.adjustments, contrast: 14, saturation: 12, sharpen: 35 },
        }))
      )
      toast.success('Đã áp dụng tăng cường ánh sáng & làm đẹp')
    } else if (tool === 'vocal') {
      commitProject((prev) =>
        updateClipInProject(prev, selectedClip.id, (c) => ({
          ...c,
          noiseReduction: true,
          voiceIsolation: true,
        }))
      )
      toast.success('Đã bật lọc tạp âm & tách giọng nói')
    }
  }

  const handleExtractTranscript = async () => {
    const textClips = project.tracks
      .filter((t) => t.type === 'text')
      .flatMap((t) => t.clips)
      .sort((a, b) => a.start - b.start)

    const words: TranscriptWord[] = []
    if (textClips.length > 0) {
      for (const c of textClips) {
        const tokens = (c.text?.content || '').trim().split(/\s+/).filter(Boolean)
        const step = c.duration / Math.max(1, tokens.length)
        tokens.forEach((tok, idx) => {
          words.push({
            id: `tw-${c.id}-${idx}`,
            text: tok,
            start: Number((c.start + idx * step).toFixed(2)),
            end: Number((c.start + (idx + 1) * step).toFixed(2)),
          })
        })
      }
    } else {
      const segs = await detectSpeechSegmentsFromProjectAudio(project)
      segs.forEach((s, idx) => {
        words.push({
          id: `tw-vad-${idx}`,
          text: `[Đoạn_${idx + 1}]`,
          start: Number(s.start.toFixed(2)),
          end: Number(s.end.toFixed(2)),
        })
      })
    }

    if (words.length === 0) {
      toast.info('Chưa có phụ đề hoặc đoạn âm thanh để tạo bản chép lời')
      return
    }
    commitProject((prev) => ({ ...prev, transcript: words }))
    toast.success(`Đã tạo bản chép lời gồm ${words.length} mục`)
  }

  const handleCommitTranscriptCuts = () => {
    const marked = (project.transcript || []).filter((w) => w.markedForCut)
    if (marked.length === 0) return
    let nextProj = project
    const mainTrack = nextProj.tracks.find((t) => t.type === 'video')
    if (mainTrack && !mainTrack.locked) {
      for (const w of marked) {
        const clip = nextProj.tracks
          .find((t) => t.id === mainTrack.id)
          ?.clips.find((c) => w.start > c.start + 0.15 && w.start < c.start + c.duration - 0.15)
        if (clip) {
          const splitRes = splitClipAtTime(nextProj, clip.id, w.start)
          nextProj = splitRes.project
        }
      }
    }
    commitProject({
      ...nextProj,
      transcript: (nextProj.transcript || []).filter((w) => !w.markedForCut),
    })
    toast.success(`Đã cắt ${marked.length} đoạn theo bản chép lời`)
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
      toast.success(`Đã ghi ${kfs.length} keyframe X/Y`)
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
    toast.success('Đã xóa keyframe theo dõi')
  }

  const handleToggleStabilize = useCallback(
    async (clip: Clip, enabled: boolean, levelOverride?: StabilizeLevel) => {
      const level = levelOverride || clip.stabilizeConfig?.level || 'recommended'
      const reqToken = (stabilizeReqRef.current[clip.id] || 0) + 1
      stabilizeReqRef.current[clip.id] = reqToken
      stabilizeAbortRef.current[clip.id]?.abort()
      delete stabilizeAbortRef.current[clip.id]

      if (!enabled) {
        commitProject((prev) =>
          updateClipInProject(prev, clip.id, (c) => ({
            ...c,
            stabilize: false,
            stabilizeConfig: {
              ...(c.stabilizeConfig || DEFAULT_STABILIZE_CONFIG),
              enabled: false,
              level,
              progress: 0,
              status: 'idle',
              cropScale: 1,
            },
          }))
        )
        return
      }

      const targetKey = getStabilizeCacheKey(clip, level)
      commitProject((prev) =>
        updateClipInProject(prev, clip.id, (c) => ({
          ...c,
          stabilize: true,
          stabilizeConfig: {
            ...(c.stabilizeConfig || DEFAULT_STABILIZE_CONFIG),
            enabled: true,
            level,
            progress: 5,
            status: 'analyzing',
            cacheKey: targetKey,
          },
        }))
      )

      const controller = new AbortController()
      stabilizeAbortRef.current[clip.id] = controller

      try {
        let lastPct = 5
        const traj = await analyzeClipStabilize(
          clip,
          project,
          mediaCacheRef.current,
          level,
          (pct) => {
            if (stabilizeReqRef.current[clip.id] !== reqToken) return
            if (pct - lastPct < 10 && pct < 100) return
            lastPct = pct
            setProject((prev) =>
              updateClipInProject(prev, clip.id, (c) => {
                if (!c.stabilizeConfig?.enabled || c.stabilizeConfig.level !== level) return c
                return {
                  ...c,
                  stabilize: true,
                  stabilizeConfig: {
                    ...c.stabilizeConfig,
                    enabled: true,
                    level,
                    progress: pct,
                    status: pct >= 100 ? 'ready' : 'analyzing',
                    cacheKey: targetKey,
                  },
                }
              })
            )
          },
          { signal: controller.signal }
        )
        if (stabilizeReqRef.current[clip.id] !== reqToken) return
        setProject((prev) =>
          updateClipInProject(prev, clip.id, (c) => {
            if (!c.stabilizeConfig?.enabled || c.stabilizeConfig.level !== level) return c
            return {
              ...c,
              stabilize: true,
              stabilizeConfig: {
                ...c.stabilizeConfig,
                enabled: true,
                level,
                progress: 100,
                status: 'ready',
                cropScale: traj.cropScale,
                cacheKey: traj.key,
                errorMessage: undefined,
              },
            }
          })
        )
        toast.success(`Đã ổn định video (${Math.round(traj.cropScale * 100)}% khung bù viền)`)
      } catch (err) {
        if (stabilizeReqRef.current[clip.id] !== reqToken) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        setProject((prev) =>
          updateClipInProject(prev, clip.id, (c) => ({
            ...c,
            stabilize: false,
            stabilizeConfig: {
              ...(c.stabilizeConfig || DEFAULT_STABILIZE_CONFIG),
              enabled: false,
              level,
              progress: 0,
              status: 'error',
              errorMessage: err instanceof Error ? err.message : 'Lỗi phân tích chống rung',
            },
          }))
        )
      }
    },
    [project, commitProject]
  )

  const handleApplyBeautyToAllClips = useCallback(
    (sourceClip: Clip) => {
      let count = 0
      commitProject((prev) => ({
        ...prev,
        tracks: prev.tracks.map((tr) => ({
          ...tr,
          clips: tr.clips.map((c) => {
            if (c.kind !== 'video' && c.kind !== 'image') return c
            count++
            return {
              ...c,
              retouchTarget: sourceClip.retouchTarget,
              beautySmooth: sourceClip.beautySmooth,
              retouch: structuredClone(sourceClip.retouch),
              makeup: structuredClone(sourceClip.makeup),
              reshape: structuredClone(sourceClip.reshape),
              retouchBody: structuredClone(sourceClip.retouchBody),
            }
          }),
        })),
      }))
      toast.success(`Đã áp dụng làm đẹp cho ${count} clip`)
    },
    [commitProject]
  )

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

  const handleReplaceClipFile = useCallback(
    async (clipId: string, file: File) => {
      const reason = mediaFileError(file, maxUploadMb)
      if (reason) return void toast.error(reason)
      const owner = activeProject.current.id
      const localUrl = createMediaUrl(file)
      const kind = resolveMediaKind(file)
      let dur = 5
      let durationVerified = kind === 'image'
      if (kind === 'video' || kind === 'audio') {
        const probe = await probeMediaMetadata(kind, localUrl, file)
        if (probe.verified && probe.duration && probe.duration > 0) {
          dur = probe.duration
          durationVerified = true
        } else {
          durationVerified = false
        }
      }
      if (activeProject.current.id !== owner) {
        forgetPendingFile(localUrl)
        URL.revokeObjectURL(localUrl)
        return
      }
      const assetId = `media-rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      const newAsset: MediaAsset = {
        id: assetId,
        name: file.name,
        kind,
        src: localUrl,
        duration: dur,
        durationVerified,
        origin: 'uploaded',
        status: 'ready',
        uploadStatus: 'uploading',
        uploadProgress: 0,
        fileSize: file.size,
        createdAt: new Date().toISOString(),
      }
      commitProject((prev) => ({
        ...replaceClipMediaInProject(prev, clipId, newAsset),
        media: [newAsset, ...prev.media],
      }))
      toast.success(`Đã thay thế clip bằng ${file.name}`)

      void uploadAsset(newAsset, file)
    },
    [commitProject, uploadAsset, maxUploadMb]
  )

  const handleToggleClipOverlay = useCallback(
    (clipId: string) => {
      const res = toggleClipOverlayTrack(project, clipId)
      if (!res.movedTo) {
        toast.info('Chỉ chuyển đổi Lớp phủ cho clip nằm trên hàng Video hoặc Lớp phủ')
        return
      }
      commitProject(res.project)
      toast.success(res.movedTo === 'overlay' ? 'Đã chuyển clip sang Lớp phủ (PIP)' : 'Đã đưa clip về Video chính')
    },
    [project, commitProject]
  )

  const handleExtendClip = useCallback(
    (clipId: string, extraSeconds: number) => {
      commitProject((prev) => extendClipDurationInProject(prev, clipId, extraSeconds))
      toast.success(`Đã kéo dài clip thêm ${extraSeconds}s`)
    },
    [commitProject]
  )

  const handleTranslateClip = useCallback(
    (clipId: string, sourceLang: string, targetLang: string) => {
      const res = translateClipCaptionsInProject(project, clipId, sourceLang, targetLang)
      commitProject(res.project)
      toast.success(`Đã dịch & tạo ${res.translatedCount} phụ đề (${sourceLang.toUpperCase()} → ${targetLang.toUpperCase()})`)
    },
    [project, commitProject]
  )

  const handleOpenBarTool = useCallback(
    (toolId: string) => {
      if (!selectedClip) return
      setFocusToolId(toolId)
      switch (toolId) {
        case 'duplicate':
          handleDuplicateClip()
          break
        case 'overlay':
          handleToggleClipOverlay(selectedClip.id)
          handleChangeInspectorGroup('basic')
          break
        case 'filters':
          setActiveAssetTab('filters')
          handleToggleAssetDrawer(true)
          break
        case 'audio-generator':
          setActiveAssetTab('audio')
          handleToggleAssetDrawer(true)
          break
        case 'extract-audio':
          handleDetachAudio()
          break
        case 'freeze':
          handleFreezeFrame()
          break
        case 'reverse':
          handleReverseClip()
          break
        case 'link':
          handleCompoundToggle()
          break
        case 'change-bg':
          handleChangeInspectorGroup('background')
          break
        case 'camera-tracking':
          handleChangeInspectorGroup('tracking')
          break
        case 'isolate-voice':
        case 'reduce-noise':
        case 'audio-effects':
        case 'enhance-voice':
          handleChangeInspectorGroup('audio')
          break
        case 'retouch':
        case 'video-quality':
        case 'remove-bg':
        case 'ai-remove':
        case 'ai-expand':
        case 'ai-remix':
        case 'ai-extend':
        case 'eye-contact':
        case 'relight':
        case 'auto-reframe':
        case 'video-translator':
        case 'lip-sync':
        case 'mimic-motion':
        case 'change-expressions':
          handleChangeInspectorGroup('smart')
          break
        default:
          handleChangeInspectorGroup('basic')
          break
      }
    },
    [
      selectedClip,
      handleDuplicateClip,
      handleToggleClipOverlay,
      handleToggleAssetDrawer,
      handleDetachAudio,
      handleFreezeFrame,
      handleReverseClip,
      handleCompoundToggle,
      handleChangeInspectorGroup,
    ]
  )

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
        const imported = migrateProjectToV2({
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
        }).project
        loadProjectIntoEditor(imported)
        setProjectsList((prev) => [imported, ...prev.filter((p) => p.id !== imported.id)])
        setViewMode('editor')
        toast.success('Đã nhập bản nháp CapCut!')
        return
      }
      toast.error('Máy chủ chuyển đổi bản nháp không khả dụng')
    } catch {
      toast.error('Tệp JSON bản nháp CapCut không hợp lệ')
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
    toast.success('Đã xuất gói dự án (.json)')
  }

  const handleImportProjectBundle = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text())
      const { project: migratedProj, warnings } = migrateProjectToV2(parsed)
      const imported: Project = {
        ...restoreDraftMedia(migratedProj),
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
      toast.success(`Đã mở dự án: ${imported.name}`)
      for (const w of warnings) toast.info(w)
    } catch {
      toast.error('Gói dự án JSON không hợp lệ')
    }
  }

  const loadProjectIntoEditor = (nextProj: Project) => {
    setProject(nextProj)
    setProjectsList((prev) => [nextProj, ...prev.filter((p) => p.id !== nextProj.id)])
    setPast([])
    setFuture([])
    setCurrentTime(0)
    selectSingleClip(nextProj.tracks.flatMap((t) => t.clips)[0]?.id ?? null)
    setViewMode('editor')
  }

  const handleCreateProject = (ratio: AspectRatio = '16:9') => {
    loadProjectIntoEditor(createBlankProject(ratio, 'Dự án mới'))
  }

  const handleCreateDemoProject = (ratio: AspectRatio = '16:9') => {
    loadProjectIntoEditor(createStarterProject(ratio, 'Dự án mẫu CapCut'))
  }

  const handleLoadFixture = (code: 'F0' | 'F1' | 'F2' | 'F3' | 'F5') => {
    const map = {
      F0: createTestFixtureF0,
      F1: createTestFixtureF1,
      F2: createTestFixtureF2,
      F3: createTestFixtureF3,
      F5: createMigratedFixtureF5,
    }
    loadProjectIntoEditor(map[code]())
    toast.success(`Đã nạp bộ mẫu kiểm thử ${code}`)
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
    if (pendingSave.current?.id === id) pendingSave.current = null
    if (project.id === id && remaining.length === 0) handleCreateProject()
    void (writes.current.get(id) ?? Promise.resolve()).then(() => deleteProjectLocally(id))
  }

  const handleAspectRatioChange = (ratio: AspectRatio) => {
    if (ratio === 'original') {
      const origW = project.originalWidth || project.media.find((m) => m.width)?.width || 1920
      const origH = project.originalHeight || project.media.find((m) => m.height)?.height || 1080
      commitProject((p) => ({ ...p, aspectRatio: 'original', width: origW, height: origH }))
      return
    }
    const dims = ASPECT_RATIOS[ratio]
    commitProject((p) => ({
      ...p,
      aspectRatio: ratio,
      width: dims.width,
      height: dims.height,
    }))
  }

  const rootThemeClass = isLegacy ? 'bg-[#111113] text-zinc-100 dark' : uiPrefs.theme === 'dark' ? 'cc-dark dark' : ''

  if (viewMode === 'home') {
    return (
      <div className={rootThemeClass}>
        <Toaster theme={uiPrefs.theme === 'dark' || isLegacy ? 'dark' : 'light'} position="top-center" richColors />
        <HomeView
          projects={projectsList}
          activeProjectId={project.id}
          uiPrefs={uiPrefs}
          onOpenProject={(proj) => {
            setProject(proj)
            setPast([])
            setFuture([])
            setCurrentTime(0)
            selectSingleClip(proj.tracks.flatMap((t) => t.clips)[0]?.id ?? null)
            setViewMode('editor')
          }}
          onCreateProject={handleCreateProject}
          onCreateDemoProject={handleCreateDemoProject}
          onRenameProject={(id, name) => {
            const original = projectsList.find(p => p.id === id)
            if (!original) return
            const updated = { ...original, name, updatedAt: new Date().toISOString() }
            if (project.id === id) setProject(updated)
            else {
              setProjectsList(prev => prev.map(p => p.id === id ? updated : p))
              void executeSave(updated)
            }
          }}
          onDuplicateProject={(proj) => {
            const copy = duplicateProjectRecord(proj)
            void executeSave(copy)
            setProjectsList((prev) => [copy, ...prev])
            toast.success(`Đã nhân bản "${proj.name}"`)
          }}
          onDeleteProject={handleDeleteProjectById}
          onExportBundle={handleExportProjectBundle}
          onImportBundle={handleImportProjectBundle}
          onImportCapCutDraft={handleImportCapCutDraft}
          onBackToEditor={() => setViewMode('editor')}
        />
      </div>
    )
  }

  const mobileTabs = isLegacy ? SIDEBAR_TABS : CAPCUT_SIDEBAR_TABS
  const activeTabMeta = mobileTabs.find((t) => t.id === activeAssetTab) || mobileTabs[0]
  const recoverySnapshot = diagnosticsOpen ? loadRecoverySnapshot(project.id) : null

  // ==================== LEGACY LAYOUT (ROLLBACK PATH) ====================
  if (isLegacy) {
    return (
      <div ref={editorContainerRef} className="h-[100dvh] w-screen bg-[#111113] text-zinc-100 flex flex-col overflow-hidden">
        <Toaster theme="dark" position="top-center" richColors />
        <TopBar
          project={project}
          uiPrefs={uiPrefs}
          canUndo={past.length > 0}
          canRedo={future.length > 0}
          hasSelection={Boolean(selectedClipId)}
          snapEnabled={snapEnabled}
          magnetEnabled={magnetEnabled}
          showSafeZones={showSafeZones}
          serverOnline={serverOnline}
          ffmpegAvailable={ffmpegAvailable}
          savedAtLabel={savedAtLabel}
          onUpdateUiPrefs={updateUiPrefs}
          onRename={(name) => commitProject((p) => ({ ...p, name }))}
          onOpenHome={() => { setMobileSheet(null); setViewMode('home') }}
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
        <div className={isMobile ? 'h-[34dvh] min-h-[205px] max-h-[340px] shrink-0 flex overflow-hidden' : 'flex-1 min-h-0 flex overflow-hidden'}>
          {!isMobile && (
            <AssetSidebar
              media={sidebarMedia}
              project={project}
              selectedClip={selectedClip}
              uiPrefs={uiPrefs}
              activeTab={activeAssetTab}
              onTabChange={setActiveAssetTab}
              onImportFiles={handleImportFiles}
              onRetryMedia={handleRetryMedia}
              maxUploadMb={maxUploadMb}
              onDeleteMediaAsset={handleDeleteMedia}
              onRelinkMedia={handleRelinkMedia}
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
            uiPrefs={uiPrefs}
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
            onAspectRatioChange={handleAspectRatioChange}
            onCaptureCover={(dataUrl) => { commitProject((p) => ({ ...p, thumbnail: dataUrl })); toast.success('Captured cover') }}
            onBeginUndoStep={() => { setPast((h) => [...h.slice(-39), project]); setFuture([]) }}
            onUpdateClip={handleUpdateClip}
            onSelectClip={selectSingleClip}
            onMediaMetadataResolved={handleMediaMetadataResolved}
            compareBeforeClipId={compareRetouchOriginal ? selectedClip?.id : null}
          />
          {!isMobile && (
            <InspectorPanel
              onBackgroundFile={(id, file) => void handleImportFiles([file], id)}
              clip={selectedClip}
              project={project}
              uiPrefs={uiPrefs}
              playheadTime={currentTime}
              trackingBusy={trackingBusy}
              onBeginUndoStep={() => { setPast((h) => [...h.slice(-39), project]); setFuture([]) }}
              onUpdateClip={handleUpdateClip}
              onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }))}
              onToggleKeyframe={handleToggleKeyframe}
              onRemoveEffect={(clipId, instanceId) =>
                commitProject((prev) =>
                  updateClipInProject(prev, clipId, (c) => ({ ...c, effects: c.effects.filter((e) => e.instanceId !== instanceId) }))
                )
              }
              onTrackClipMotion={handleTrackClipMotion}
              onClearMotionTrack={handleClearMotionTrack}
              onAnalyzeClipBeats={(clip) => handleDetectBeats(clip)}
              onSpeakTextClip={handleSpeakExistingTextClip}
              compareRetouchOriginal={compareRetouchOriginal}
              onToggleCompareRetouch={setCompareRetouchOriginal}
              onToggleStabilize={(clip, enabled, level) => void handleToggleStabilize(clip, enabled, level)}
              onApplyBeautyToAllClips={handleApplyBeautyToAllClips}
              onReplaceClipFile={(clipId, file) => void handleReplaceClipFile(clipId, file)}
              onToggleClipOverlay={handleToggleClipOverlay}
              onExtendClip={handleExtendClip}
              onAutoReframe={handleAspectRatioChange}
              onTranslateClip={handleTranslateClip}
            />
          )}
        </div>
        <Timeline
          project={project}
          uiPrefs={uiPrefs}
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
          onRotateClip={handleRotateClip}
          onCaptureCover={handleCaptureCoverFromTimeline}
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
          onBeginUndoStep={() => { setPast((h) => [...h.slice(-39), project]); setFuture([]) }}
          onMoveOrTrimClip={(clipId, nextStart, nextDuration, nextSourceStart) =>
            setProject((prev) =>
              updateClipInProject(prev, clipId, (c) => ({
                ...c,
                start: nextStart,
                duration: nextDuration,
                ...(nextSourceStart !== undefined ? { sourceStart: nextSourceStart } : {}),
              }))
            )
          }
        />
        <ExportModal open={exportOpen} project={project} uiPrefs={uiPrefs} duration={duration} mediaCache={mediaCacheRef.current} ffmpegAvailable={ffmpegAvailable} onClose={() => setExportOpen(false)} />
        <ProjectsModal open={projectsOpen} projects={projectsList} activeId={project.id} uiPrefs={uiPrefs} onClose={() => setProjectsOpen(false)} onSelectProject={loadProjectIntoEditor} onNewProject={() => handleCreateProject('16:9')} onDeleteProject={handleDeleteProjectById} />
        <ShortcutsModal open={shortcutsOpen} uiPrefs={uiPrefs} onClose={() => setShortcutsOpen(false)} />
      </div>
    )
  }

  // ==================== TARGET CAPCUT WEB LAYOUT (SECTION 2.1 TWO-COLUMN GRID) ====================
  return (
    <div
      ref={editorContainerRef}
      style={{ backgroundColor: 'var(--cc-stage-bg)', color: 'var(--cc-text-primary)' }}
      className={`${rootThemeClass} h-[100dvh] w-screen flex overflow-hidden`}
    >
      <Toaster theme={uiPrefs.theme === 'dark' ? 'dark' : 'light'} position="top-center" offset={isMobile ? 60 : undefined} richColors />

      {/* Column 1: Left Vertical Rail (x = 0..76, full height) */}
      {!isMobile && (
        <AssetSidebar
          renderMode="rail-only"
          media={sidebarMedia}
          project={project}
          selectedClip={selectedClip}
          uiPrefs={uiPrefs}
          drawerOpen={assetDrawerOpen}
          activeTab={activeAssetTab}
          onToggleDrawer={handleToggleAssetDrawer}
          onTabChange={setActiveAssetTab}
          onOpenShortcuts={() => setShortcutsOpen(true)}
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

      {/* Column 2: Right Workspace (Row 1 TopBar -> Row 2 Stage + Floating Right Rail -> Row 3/4 Transport + Timeline) */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        <TopBar
          project={project}
          uiPrefs={uiPrefs}
          canUndo={past.length > 0}
          canRedo={future.length > 0}
          hasSelection={Boolean(selectedClipId)}
          snapEnabled={snapEnabled}
          magnetEnabled={magnetEnabled}
          showSafeZones={showSafeZones}
          serverOnline={serverOnline}
          ffmpegAvailable={ffmpegAvailable}
          savedAtLabel={savedAtLabel}
          saveStatus={saveStatus}
          saveStorage={saveStorage}
          saveError={saveError}
          canvasTool={canvasTool}
          canvasZoom={canvasZoom}
          onRetrySave={() => {
            const conflict = saveStatus === 'conflict'
            if (!conflict || window.confirm('Ghi đè bản lưu mới hơn bằng dự án đang mở?')) void executeSave(project, conflict)
          }}
          onChangeCanvasTool={setCanvasTool}
          onChangeCanvasZoom={setCanvasZoom}
          onUpdateUiPrefs={updateUiPrefs}
          onRename={(name) => commitProject((p) => ({ ...p, name }))}
          onOpenHome={() => {
            setMobileSheet(null)
            setViewMode('home')
          }}
          onNewProject={() => handleCreateProject('16:9')}
          onLoadDemoProject={() => handleCreateDemoProject('16:9')}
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
          onOpenDiagnostics={() => setDiagnosticsOpen(true)}
          onOpenFixtures={() => setFixturesOpen(true)}
        />

        {/* Missing Media Warning Banner (T22) */}
        {brokenMediaIds.length > 0 && (
          <div className="px-3 py-1.5 bg-amber-500/15 border-b border-amber-500/30 text-[11px] flex items-center justify-between gap-2 shrink-0">
            <span>
              Phát hiện {brokenMediaIds.length} tệp nguồn bị mất liên kết. Chọn Liên kết lại để khôi phục mà vẫn giữ nguyên điểm cắt.
            </span>
            <button
              type="button"
              onClick={() => setDiagnosticsOpen(true)}
              className="cursor-pointer px-2 py-0.5 rounded bg-amber-500 text-white font-semibold"
            >
              Liên kết lại
            </button>
          </div>
        )}

        {/* Row 2: Collapsible Left Asset Drawer + Preview Stage + Floating Right Property Rail & Drawer */}
        <div className="flex-1 min-h-0 relative flex overflow-hidden">
          {!isMobile && (
            <AssetSidebar
              renderMode="drawer-only"
              media={sidebarMedia}
              project={project}
              selectedClip={selectedClip}
              uiPrefs={uiPrefs}
              drawerOpen={assetDrawerOpen}
              activeTab={activeAssetTab}
              onToggleDrawer={handleToggleAssetDrawer}
              onTabChange={setActiveAssetTab}
              onOpenShortcuts={() => setShortcutsOpen(true)}
              onImportFiles={handleImportFiles}
              onRetryMedia={handleRetryMedia}
              maxUploadMb={maxUploadMb}
              onDeleteMediaAsset={handleDeleteMedia}
              onRelinkMedia={handleRelinkMedia}
              onAddMediaAsset={(asset) => commitProject((p) => ({ ...p, media: [asset, ...p.media] }))}
              onInsertMediaToTimeline={handleInsertMediaToTimeline}
              onAddColorClip={handleAddColorClip}
              onAddTextClip={handleAddTextClip}
              onApplyTextEffect={handleApplyTextEffect}
              onAddTtsClip={handleAddTtsClip}
              onImportSrt={handleImportSrt}
              onExportCaptions={handleExportCaptions}
              onAddManualCaption={handleAddManualCaption}
              onSplitCaptionClip={(id) => {
                const found = findClip(project, id)
                if (found) {
                  const mid = found.clip.start + found.clip.duration / 2
                  const res = splitClipAtTime(project, id, mid)
                  if (res.rightClipId) commitProject(res.project)
                }
              }}
              onMergeCaptionClips={(a, b) => commitProject((prev) => mergeAdjacentTextClips(prev, a, b))}
              onUpdateClip={handleUpdateClip}
              onAddStickerClip={handleAddStickerClip}
              onApplyFilter={handleApplyFilter}
              onUpdateFilterIntensity={(intensity) => {
                if (selectedClip) handleUpdateClip(selectedClip.id, { filterIntensity: intensity })
              }}
              onApplyEffect={handleApplyEffect}
              onApplyTransition={handleApplyTransition}
              onStartTransitionDrag={setDraggingTransition}
              onRunAiTool={handleRunAiTool}
              onLoadTemplate={(tplId) => {
                if (tplId === 'tpl-vlog-916') handleLoadFixture('F1')
                else if (tplId === 'tpl-product-11') handleCreateDemoProject('1:1')
                else handleCreateDemoProject('16:9')
              }}
              onExtractTranscript={handleExtractTranscript}
              onSeekTo={(t) => setCurrentTime(Math.max(0, Math.min(duration, t)))}
              onToggleTranscriptWordCut={(wordId) =>
                commitProject((prev) => ({
                  ...prev,
                  transcript: (prev.transcript || []).map((w) =>
                    w.id === wordId ? { ...w, markedForCut: !w.markedForCut } : w
                  ),
                }))
              }
              onCommitTranscriptCuts={handleCommitTranscriptCuts}
              onAddBrandColor={(hex) =>
                commitProject((prev) => ({
                  ...prev,
                  brandColors: Array.from(new Set([hex, ...(prev.brandColors || [])])),
                }))
              }
            />
          )}
          <PreviewCanvas
            project={project}
            uiPrefs={uiPrefs}
            currentTime={currentTime}
            duration={duration}
            isPlaying={isPlaying}
            muted={muted}
            showSafeZones={showSafeZones}
            selectedClip={selectedClip}
            mediaCache={mediaCacheRef.current}
            canvasRef={canvasRef}
            canvasTool={canvasTool}
            canvasZoom={canvasZoom}
            onChangeCanvasZoom={setCanvasZoom}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onSeek={(t) => setCurrentTime(Math.max(0, Math.min(duration, t)))}
            onToggleMute={() => setMuted((m) => !m)}
            onToggleSafeZones={() => setShowSafeZones((s) => !s)}
            onAspectRatioChange={handleAspectRatioChange}
            onCaptureCover={(dataUrl) => {
              commitProject((p) => ({ ...p, thumbnail: dataUrl }))
              toast.success('Đã chụp ảnh bìa dự án')
            }}
            onBeginUndoStep={() => {
              setPast((h) => [...h.slice(-39), project])
              setFuture([])
            }}
            onUpdateClip={handleUpdateClip}
            onSelectClip={selectSingleClip}
            onOpenAiGroup={() => handleChangeInspectorGroup('smart')}
            onOpenMaskGroup={() => handleChangeInspectorGroup('basic')}
            onDuplicateSelected={handleDuplicateClip}
            onDeleteSelected={() => handleDeleteClip(false)}
            onMediaMetadataResolved={handleMediaMetadataResolved}
            compareBeforeClipId={compareRetouchOriginal ? selectedClip?.id : null}
          />

          {!isMobile && (
            <InspectorPanel
              onBackgroundFile={(id, file) => void handleImportFiles([file], id)}
              clip={selectedClip}
              project={project}
              uiPrefs={uiPrefs}
              playheadTime={currentTime}
              trackingBusy={trackingBusy}
              activeGroup={inspectorGroup}
              focusToolId={focusToolId}
              onChangeActiveGroup={handleChangeInspectorGroup}
              onBeginUndoStep={() => {
                setPast((h) => [...h.slice(-39), project])
                setFuture([])
              }}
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
              compareRetouchOriginal={compareRetouchOriginal}
              onToggleCompareRetouch={setCompareRetouchOriginal}
              onToggleStabilize={(clip, enabled, level) => void handleToggleStabilize(clip, enabled, level)}
              onApplyBeautyToAllClips={handleApplyBeautyToAllClips}
              onReplaceClipFile={(clipId, file) => void handleReplaceClipFile(clipId, file)}
              onToggleClipOverlay={handleToggleClipOverlay}
              onExtendClip={handleExtendClip}
              onAutoReframe={handleAspectRatioChange}
              onTranslateClip={handleTranslateClip}
            />
          )}
        </div>

        {/* Row 3 & 4: Transport Bar + Content-Driven Timeline */}
        <Timeline
          project={project}
          uiPrefs={uiPrefs}
          currentTime={currentTime}
          duration={duration}
          isPlaying={isPlaying}
          selectedClipId={selectedClipId}
          selectedClipIds={selectedClipIds}
          canUndo={past.length > 0}
          canRedo={future.length > 0}
          snapEnabled={snapEnabled}
          magnetEnabled={magnetEnabled}
          pxPerSec={timelinePxPerSec}
          draggingTransition={draggingTransition}
          onChangePxPerSec={setTimelinePxPerSec}
          onTogglePlay={() => setIsPlaying((p) => !p)}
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
          onRotateClip={handleRotateClip}
          onCaptureCover={handleCaptureCoverFromTimeline}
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
          onMoveOrTrimClip={(clipId, nextStart, nextDuration, nextSourceStart) =>
            setProject((prev) =>
              updateClipInProject(prev, clipId, (c) => ({
                ...c,
                start: nextStart,
                duration: nextDuration,
                ...(nextSourceStart !== undefined ? { sourceStart: nextSourceStart } : {}),
              }))
            )
          }
          onApplyTransitionAtJunction={(trackId, leftClipId, rightClipId, transitionId, name) => {
            const res = applyTransitionToJunction(project, trackId, leftClipId, rightClipId, transitionId, name, 0.6)
            commitProject(res.project)
            toast.success(`Đã gắn chuyển tiếp ${name}`)
          }}
          onUpdateJunctionTransition={(id, patch) =>
            commitProject((prev) => updateJunctionTransition(prev, id, patch))
          }
          onRemoveJunctionTransition={(id) => {
            commitProject((prev) => removeJunctionTransition(prev, id))
            toast.success('Đã gỡ chuyển tiếp')
          }}
          onOpenBarTool={handleOpenBarTool}
          onReplaceClipFile={(clipId, file) => void handleReplaceClipFile(clipId, file)}
        />

        {/* Mobile Slide-Up Sheet & Bottom Dock (< 768px) */}
        {isMobile && mobileSheet && (
          <>
            <div className="md:hidden fixed inset-0 bottom-14 z-30 bg-black/45" onClick={() => setMobileSheet(null)} aria-hidden="true" />
            <div
              role="region"
              aria-label={mobileSheet === 'edit' ? 'Thuộc tính' : activeTabMeta.label}
              style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }}
              className="md:hidden fixed inset-x-0 bottom-14 z-40 h-[52dvh] max-h-[480px] border-t rounded-t-2xl shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="px-4 py-2.5 border-b flex items-center justify-between gap-2 shrink-0" style={{ borderColor: 'var(--cc-border)' }}>
                <span className="text-xs font-bold truncate">
                  {mobileSheet === 'edit' ? (selectedClip ? selectedClip.name : 'Thuộc tính') : activeTabMeta.label}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileSheet(null)}
                  className="cursor-pointer px-3 py-1 rounded-full bg-[#00C4CC]/15 text-[#00A8B0] text-xs font-semibold"
                >
                  Xong
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden">
                {mobileSheet === 'assets' ? (
                  <AssetSidebar
                    embedded
                    media={sidebarMedia}
                    project={project}
                    selectedClip={selectedClip}
                    uiPrefs={uiPrefs}
                    activeTab={activeAssetTab}
                    onTabChange={setActiveAssetTab}
                    onImportFiles={handleImportFiles}
                    onRetryMedia={handleRetryMedia}
                    maxUploadMb={maxUploadMb}
                    onDeleteMediaAsset={handleDeleteMedia}
                    onRelinkMedia={handleRelinkMedia}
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
                    onBackgroundFile={(id, file) => void handleImportFiles([file], id)}
                    embedded
                    clip={selectedClip}
                    project={project}
                    uiPrefs={uiPrefs}
                    playheadTime={currentTime}
                    trackingBusy={trackingBusy}
                    activeGroup={inspectorGroup}
                    focusToolId={focusToolId}
                    onChangeActiveGroup={handleChangeInspectorGroup}
                    onBeginUndoStep={() => {
                      setPast((h) => [...h.slice(-39), project])
                      setFuture([])
                    }}
                    onUpdateClip={handleUpdateClip}
                    onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }))}
                    onToggleKeyframe={handleToggleKeyframe}
                    onRemoveEffect={(clipId, instanceId) =>
                      commitProject((prev) =>
                        updateClipInProject(prev, clipId, (c) => ({ ...c, effects: c.effects.filter((e) => e.instanceId !== instanceId) }))
                      )
                    }
                    onTrackClipMotion={handleTrackClipMotion}
                    onClearMotionTrack={handleClearMotionTrack}
                    onAnalyzeClipBeats={(clip) => handleDetectBeats(clip)}
                    onSpeakTextClip={handleSpeakExistingTextClip}
                    compareRetouchOriginal={compareRetouchOriginal}
                    onToggleCompareRetouch={setCompareRetouchOriginal}
                    onToggleStabilize={(clip, enabled, level) => void handleToggleStabilize(clip, enabled, level)}
                    onApplyBeautyToAllClips={handleApplyBeautyToAllClips}
                    onReplaceClipFile={(clipId, file) => void handleReplaceClipFile(clipId, file)}
                    onToggleClipOverlay={handleToggleClipOverlay}
                    onExtendClip={handleExtendClip}
                    onAutoReframe={handleAspectRatioChange}
                    onTranslateClip={handleTranslateClip}
                  />
                )}
              </div>
            </div>
          </>
        )}

        {isMobile && (
          <nav
            aria-label="Thanh công cụ di động"
            style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }}
            className="md:hidden h-14 shrink-0 border-t px-2 flex items-center gap-1 overflow-x-auto no-scrollbar select-none z-30"
          >
            <button
              type="button"
              onClick={() => setMobileSheet((prev) => (prev === 'edit' ? null : 'edit'))}
              className="cursor-pointer shrink-0 min-w-[54px] h-11 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5"
            >
              <Sliders className="w-4 h-4 shrink-0" />
              <span className="text-[10px] font-semibold">Sửa</span>
            </button>
            <div className="w-px h-7 opacity-15 bg-current mx-0.5 shrink-0" />
            {CAPCUT_SIDEBAR_TABS.map((tab) => {
              const Icon = tab.icon
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (mobileSheet === 'assets' && activeAssetTab === tab.id) setMobileSheet(null)
                    else { setActiveAssetTab(tab.id); setMobileSheet('assets') }
                  }}
                  className="cursor-pointer shrink-0 min-w-[54px] h-11 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5"
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="text-[10px] font-medium whitespace-nowrap">{tab.label}</span>
                </button>
              )
            })}
          </nav>
        )}
      </div>

      <ExportModal
        open={exportOpen}
        project={project}
        uiPrefs={uiPrefs}
        duration={duration}
        mediaCache={mediaCacheRef.current}
        ffmpegAvailable={ffmpegAvailable}
        onClose={() => setExportOpen(false)}
      />

      <ProjectsModal
        open={projectsOpen}
        projects={projectsList}
        activeId={project.id}
        uiPrefs={uiPrefs}
        onClose={() => setProjectsOpen(false)}
        onSelectProject={loadProjectIntoEditor}
        onNewProject={() => handleCreateProject('16:9')}
        onLoadDemoProject={() => handleCreateDemoProject('16:9')}
        onDeleteProject={handleDeleteProjectById}
      />

      <ShortcutsModal open={shortcutsOpen} uiPrefs={uiPrefs} onClose={() => setShortcutsOpen(false)} />

      <DiagnosticsModal
        open={diagnosticsOpen}
        project={project}
        serverOnline={serverOnline}
        ffmpegAvailable={ffmpegAvailable}
        storageInfo={storageInfo}
        brokenMediaIds={brokenMediaIds}
        hasRecoverySnapshot={Boolean(recoverySnapshot)}
        onClose={() => setDiagnosticsOpen(false)}
        onUpdateProject={(patch) => commitProject((p) => ({ ...p, ...patch }))}
        onRelinkMedia={handleRelinkMedia}
        onRestoreRecovery={() => {
          if (recoverySnapshot) {
            loadProjectIntoEditor(recoverySnapshot)
            toast.success('Đã khôi phục bản sao gần nhất')
          }
        }}
        onForceSave={() => void executeSave(project, true)}
      />

      <FixturesModal
        open={fixturesOpen}
        onClose={() => setFixturesOpen(false)}
        onLoadFixture={handleLoadFixture}
      />
    </div>
  )
}

export default App
