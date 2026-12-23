import {
  ASPECT_RATIOS,
  createDefaultClip,
  DEFAULT_TEXT_STYLE,
  PROJECT_SCHEMA_VERSION,
  secToTicks,
  ticksToSec,
  type AspectRatio,
  type Clip,
  type MediaAsset,
  type Project,
  type TimelineTransition,
  type Track,
  type TrackType,
} from '../types/editor'
import { generateProceduralVideoImage, generateSfxUrl } from './sampleGenerator'

export function createBlankProject(ratio: AspectRatio = '16:9', customName?: string): Project {
  const dims = ASPECT_RATIOS[ratio] || ASPECT_RATIOS['16:9']
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `proj-${Date.now()}`,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    revision: 1,
    name: customName || 'Dự án mới',
    aspectRatio: ratio,
    width: dims.width,
    height: dims.height,
    originalWidth: dims.width,
    originalHeight: dims.height,
    fps: 30,
    tracks: [
      {
        id: 'track-video-main',
        name: 'Video chính',
        type: 'video',
        muted: false,
        hidden: false,
        locked: false,
        clips: [],
      },
    ],
    media: [],
    markers: [],
    transitions: [],
    transcript: [],
    canvasBgMode: 'color',
    canvasBgColor: '#000000',
    recentBgColors: ['#000000', '#FFFFFF', '#0F172A', '#00C4CC'],
    brandColors: ['#090C14', '#00C4CC', '#F2F5F7'],
    updatedAt: new Date().toISOString(),
  }
}

export function createStarterProject(ratio: AspectRatio = '16:9', customName?: string): Project {
  const { width, height } = ASPECT_RATIOS[ratio]
  const bgUrl = generateProceduralVideoImage('cyber-grid', Math.min(1280, width), Math.min(720, height))
  const sfx = generateSfxUrl('sfx-lofi-beat')

  const demoMedia: MediaAsset[] = [
    {
      id: 'media-cyber-bg',
      name: 'Cyber Studio 4K Backdrop',
      kind: 'image',
      src: bgUrl,
      duration: 6,
      width,
      height,
      thumbnail: bgUrl,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'media-lofi-beat',
      name: 'Lo-Fi Chill Beat Loop',
      kind: 'audio',
      src: sfx.url,
      duration: sfx.duration,
      waveform: sfx.waveform,
      createdAt: new Date().toISOString(),
    },
  ]

  const tracks: Track[] = [
    {
      id: 'track-video-main',
      name: 'Main Video',
      type: 'video',
      muted: false,
      hidden: false,
      locked: false,
      clips: [
        createDefaultClip({
          id: 'clip-demo-bg',
          trackId: 'track-video-main',
          name: 'Cyber Studio 4K Backdrop',
          kind: 'image',
          mediaId: 'media-cyber-bg',
          src: bgUrl,
          start: 0,
          duration: 6,
          animation: { inId: 'mini-zoom', inDuration: 0.8, outId: 'none', outDuration: 0.5, comboId: 'none' },
        }),
      ],
    },
    {
      id: 'track-overlay-1',
      name: 'Overlay / PIP',
      type: 'overlay',
      muted: false,
      hidden: false,
      locked: false,
      clips: [],
    },
    {
      id: 'track-effect-1',
      name: 'Effects & Filters',
      type: 'effect',
      muted: false,
      hidden: false,
      locked: false,
      clips: [],
    },
    {
      id: 'track-text-1',
      name: 'Text & Captions',
      type: 'text',
      muted: false,
      hidden: false,
      locked: false,
      clips: [
        createDefaultClip({
          id: 'clip-demo-title',
          trackId: 'track-text-1',
          name: 'Title: CapCut Pro',
          kind: 'text',
          start: 0.4,
          duration: 4.5,
          y: -10,
          animation: { inId: 'pop-bounce', inDuration: 0.6, outId: 'fade-out', outDuration: 0.4, comboId: 'none' },
          text: {
            ...DEFAULT_TEXT_STYLE,
            content: 'CAPCUT WEB STUDIO\nALL PRO TOOLS UNLOCKED',
            fontSize: 68,
            color: '#ffffff',
            strokeColor: '#06b6d4',
            strokeWidth: 4,
          },
        }),
      ],
    },
    {
      id: 'track-sticker-1',
      name: 'Stickers',
      type: 'sticker',
      muted: false,
      hidden: false,
      locked: false,
      clips: [],
    },
    {
      id: 'track-audio-1',
      name: 'Audio & SFX',
      type: 'audio',
      muted: false,
      hidden: false,
      locked: false,
      clips: [
        createDefaultClip({
          id: 'clip-demo-audio',
          trackId: 'track-audio-1',
          name: 'Lo-Fi Chill Beat Loop',
          kind: 'audio',
          mediaId: 'media-lofi-beat',
          src: sfx.url,
          start: 0,
          duration: 6,
          volume: 75,
          fadeIn: 0.4,
          fadeOut: 0.8,
          waveform: sfx.waveform,
        }),
      ],
    },
  ]

  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `proj-${Date.now()}`,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    revision: 1,
    name: customName || 'Dự án mẫu CapCut',
    aspectRatio: ratio,
    width,
    height,
    originalWidth: width,
    originalHeight: height,
    fps: 30,
    tracks,
    media: demoMedia.map((m) => ({ ...m, origin: 'demo' as const, status: 'ready' as const })),
    markers: [
      { id: 'mk-1', time: 1.5, label: 'Beat Drop', color: '#00E5FF' },
      { id: 'mk-2', time: 3.5, label: 'Hook', color: '#f472b6' },
    ],
    transitions: [],
    transcript: [],
    canvasBgMode: 'color',
    canvasBgColor: '#05060a',
    recentBgColors: ['#05060a', '#000000', '#FFFFFF', '#00C4CC'],
    brandColors: ['#090C14', '#00C4CC', '#F2F5F7'],
    thumbnail: bgUrl,
    updatedAt: new Date().toISOString(),
  }
}

export function duplicateProjectRecord(project: Project): Project {
  const cloned = structuredClone(project)
  return {
    ...cloned,
    id: crypto.randomUUID ? crypto.randomUUID() : `proj-${Date.now()}`,
    revision: 1,
    name: `${project.name} (Bản sao)`,
    updatedAt: new Date().toISOString(),
  }
}

export function getProjectDuration(project: Project): number {
  let maxTicks = 0
  for (const tr of project.tracks) {
    for (const c of tr.clips) {
      const endTicks = secToTicks(c.start) + secToTicks(c.duration)
      if (endTicks > maxTicks) maxTicks = endTicks
    }
  }
  return Number(ticksToSec(maxTicks).toFixed(2))
}

export function findClip(project: Project, clipId: string | null): { track: Track; clip: Clip } | null {
  if (!clipId) return null
  for (const track of project.tracks) {
    const clip = track.clips.find((c) => c.id === clipId)
    if (clip) return { track, clip }
  }
  return null
}

export function updateClipInProject(project: Project, clipId: string, updater: (clip: Clip) => Clip): Project {
  return {
    ...project,
    tracks: project.tracks.map((tr) => ({
      ...tr,
      clips: tr.clips.map((c) => (c.id === clipId ? updater(c) : c)),
    })),
  }
}

function cloneClipRecord(clip: Clip): Clip {
  try {
    return structuredClone(clip)
  } catch {
    return JSON.parse(JSON.stringify(clip)) as Clip
  }
}

export function splitClipAtTime(project: Project, clipId: string, splitTime: number): { project: Project; rightClipId?: string } {
  const found = findClip(project, clipId)
  if (!found) return { project }
  const { track, clip } = found
  if (track.locked) return { project }
  const minPart = 0.15
  if (splitTime <= clip.start + minPart || splitTime >= clip.start + clip.duration - minPart) {
    return { project }
  }

  const leftDur = Number((splitTime - clip.start).toFixed(3))
  const rightDur = Number((clip.duration - leftDur).toFixed(3))
  const rightId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`

  const leftBase = cloneClipRecord(clip)
  const leftClip: Clip = {
    ...leftBase,
    duration: leftDur,
    keyframes: leftBase.keyframes.filter((k) => k.time <= leftDur),
  }

  const rightBase = cloneClipRecord(clip)
  const rightClip: Clip = {
    ...rightBase,
    id: rightId,
    start: Number(splitTime.toFixed(3)),
    duration: rightDur,
    sourceStart: Number((clip.sourceStart + leftDur * (clip.speed.rate || 1)).toFixed(3)),
    keyframes: rightBase.keyframes
      .filter((k) => k.time > leftDur)
      .map((k) => ({ ...k, time: Number((k.time - leftDur).toFixed(3)) })),
  }

  const nextTransitions = (project.transitions || []).map((tr) =>
    tr.leftClipId === clip.id ? { ...tr, leftClipId: rightId } : tr
  )

  return {
    rightClipId: rightId,
    project: {
      ...project,
      transitions: nextTransitions,
      tracks: project.tracks.map((tr) => {
        if (tr.id !== track.id) return tr
        const nextClips = tr.clips.flatMap((c) => (c.id === clip.id ? [leftClip, rightClip] : [c]))
        return { ...tr, clips: nextClips.sort((a, b) => a.start - b.start) }
      }),
    },
  }
}

export function deleteLeftOfPlayhead(project: Project, clipId: string, playheadTime: number): Project {
  const found = findClip(project, clipId)
  if (!found || found.track.locked) return project
  const { clip } = found
  if (playheadTime <= clip.start + 0.15 || playheadTime >= clip.start + clip.duration - 0.15) {
    return project
  }
  const cutDur = Number((playheadTime - clip.start).toFixed(3))
  return updateClipInProject(project, clipId, (c) => {
    const cloned = cloneClipRecord(c)
    return {
      ...cloned,
      start: Number(playheadTime.toFixed(3)),
      duration: Number((cloned.duration - cutDur).toFixed(3)),
      sourceStart: Number((cloned.sourceStart + cutDur * (cloned.speed.rate || 1)).toFixed(3)),
      keyframes: cloned.keyframes
        .filter((k) => k.time >= cutDur)
        .map((k) => ({ ...k, time: Number((k.time - cutDur).toFixed(3)) })),
    }
  })
}

export function deleteRightOfPlayhead(project: Project, clipId: string, playheadTime: number): Project {
  const found = findClip(project, clipId)
  if (!found || found.track.locked) return project
  const { clip } = found
  if (playheadTime <= clip.start + 0.15 || playheadTime >= clip.start + clip.duration - 0.15) {
    return project
  }
  const newDur = Number((playheadTime - clip.start).toFixed(3))
  return updateClipInProject(project, clipId, (c) => {
    const cloned = cloneClipRecord(c)
    return {
      ...cloned,
      duration: newDur,
      keyframes: cloned.keyframes.filter((k) => k.time <= newDur),
    }
  })
}

export function deleteClipFromProject(project: Project, clipId: string, ripple = false): Project {
  const found = findClip(project, clipId)
  if (!found || found.track.locked) return project
  const removed = found.clip

  return {
    ...project,
    transitions: (project.transitions || []).filter(
      (tr) => tr.leftClipId !== clipId && tr.rightClipId !== clipId
    ),
    tracks: project.tracks.map((tr) => {
      if (tr.id !== found.track.id) return tr
      let next = tr.clips.filter((c) => c.id !== clipId)
      if (ripple) {
        next = next.map((c) =>
          c.start > removed.start ? { ...c, start: Math.max(0, Number((c.start - removed.duration).toFixed(3))) } : c
        )
      }
      return { ...tr, clips: next }
    }),
  }
}

export function duplicateClipInProject(project: Project, clipId: string): { project: Project; newClipId?: string } {
  const found = findClip(project, clipId)
  if (!found || found.track.locked) return { project }
  const { track, clip } = found
  const newId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const copy: Clip = {
    ...structuredClone(clip),
    id: newId,
    name: `${clip.name} (Copy)`,
    start: Number((clip.start + clip.duration).toFixed(3)),
  }
  return {
    newClipId: newId,
    project: {
      ...project,
      tracks: project.tracks.map((tr) =>
        tr.id === track.id ? { ...tr, clips: [...tr.clips, copy].sort((a, b) => a.start - b.start) } : tr
      ),
    },
  }
}

export function detachAudioFromClip(project: Project, clipId: string): { project: Project; audioClipId?: string } {
  const found = findClip(project, clipId)
  if (!found || found.track.locked) return { project }
  const { clip } = found
  if (clip.kind !== 'video') return { project }

  const { project: withTrack, trackId } = findNonOverlappingTrack(project, 'audio', clip.start, clip.duration)
  const audioClipId = `audio-det-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const audioClip = createDefaultClip({
    id: audioClipId,
    trackId,
    name: `${clip.name} (Audio)`,
    kind: 'audio',
    mediaId: clip.mediaId,
    src: clip.src,
    start: clip.start,
    duration: clip.duration,
    sourceStart: clip.sourceStart,
    sourceDuration: clip.sourceDuration,
    speed: structuredClone(clip.speed),
    volume: clip.volume,
    fadeIn: clip.fadeIn,
    fadeOut: clip.fadeOut,
    noiseReduction: clip.noiseReduction,
    voiceIsolation: clip.voiceIsolation,
    enhanceVoice: clip.enhanceVoice ?? 0,
    audioEffect: clip.audioEffect,
    waveform: clip.waveform,
  })

  const updated = updateClipInProject(withTrack, clip.id, (c) => ({ ...c, muted: true }))
  return {
    audioClipId,
    project: {
      ...updated,
      tracks: updated.tracks.map((tr) =>
        tr.id === trackId ? { ...tr, clips: [...tr.clips, audioClip].sort((a, b) => a.start - b.start) } : tr
      ),
    },
  }
}

export function replaceClipMediaInProject(
  project: Project,
  clipId: string,
  asset: Pick<MediaAsset, 'id' | 'name' | 'kind' | 'src' | 'duration' | 'durationVerified' | 'waveform'>
): Project {
  const found = findClip(project, clipId)
  if (!found || found.track.locked) return project
  return updateClipInProject(project, clipId, (c) => {
    const cloned = cloneClipRecord(c)
    const nextKind: Clip['kind'] =
      asset.kind === 'audio' ? 'audio' : asset.kind === 'image' ? 'image' : 'video'
    return {
      ...cloned,
      name: asset.name,
      kind: nextKind,
      mediaId: asset.id,
      src: asset.src,
      sourceStart: 0,
      sourceDuration: asset.duration > 0 ? asset.duration : cloned.sourceDuration,
      durationVerified: asset.durationVerified ?? true,
      waveform: asset.waveform ?? cloned.waveform,
    }
  })
}

export function toggleClipOverlayTrack(
  project: Project,
  clipId: string
): { project: Project; movedTo: 'overlay' | 'video' | null } {
  const found = findClip(project, clipId)
  if (!found || found.track.locked) return { project, movedTo: null }
  const { track, clip } = found
  if (track.type !== 'video' && track.type !== 'overlay') return { project, movedTo: null }

  const destType: TrackType = track.type === 'video' ? 'overlay' : 'video'
  const stripped: Project = {
    ...project,
    transitions: (project.transitions || []).filter(
      (t) => t.leftClipId !== clip.id && t.rightClipId !== clip.id
    ),
    tracks: project.tracks.map((tr) =>
      tr.id === track.id ? { ...tr, clips: tr.clips.filter((c) => c.id !== clip.id) } : tr
    ),
  }

  const { project: withTrack, trackId } = findNonOverlappingTrack(stripped, destType, clip.start, clip.duration)
  const movedClip: Clip = {
    ...cloneClipRecord(clip),
    trackId,
    ...(destType === 'overlay' && clip.scale === 100 ? { scale: 62 } : {}),
    ...(destType === 'video' && clip.scale === 62 ? { scale: 100 } : {}),
  }

  return {
    movedTo: destType,
    project: {
      ...withTrack,
      tracks: withTrack.tracks.map((tr) =>
        tr.id === trackId ? { ...tr, clips: [...tr.clips, movedClip].sort((a, b) => a.start - b.start) } : tr
      ),
    },
  }
}

export function extendClipDurationInProject(
  project: Project,
  clipId: string,
  extraSeconds = 3
): Project {
  const found = findClip(project, clipId)
  if (!found || found.track.locked) return project
  const { track, clip } = found
  const delta = Math.max(0.5, Number(extraSeconds.toFixed(2)))
  const nextDur = Number((clip.duration + delta).toFixed(2))
  const clipEnd = clip.start + clip.duration
  const nextEnd = clip.start + nextDur

  // Shift any subsequent clips on the same track rightwards so extension never overlaps
  return {
    ...project,
    tracks: project.tracks.map((tr) => {
      if (tr.id !== track.id) return tr
      return {
        ...tr,
        clips: tr.clips.map((c) => {
          if (c.id === clip.id) {
            return {
              ...cloneClipRecord(c),
              duration: nextDur,
            }
          }
          if (c.start >= clipEnd - 0.01 && c.start < nextEnd) {
            return { ...c, start: Number((c.start + delta).toFixed(3)) }
          }
          return c
        }),
      }
    }),
  }
}

const OFFLINE_PHRASE_DICT: Record<string, Record<string, string>> = {
  'vi->en': {
    'xin chào': 'hello',
    'chào bạn': 'hello there',
    'cảm ơn': 'thank you',
    'hôm nay': 'today',
    'video': 'video',
    'cà phê sáng': 'morning coffee',
    'hà nội': 'Hanoi',
    'tuyệt vời': 'amazing',
    'yêu thích': 'favorite',
    'đẹp': 'beautiful',
  },
  'en->vi': {
    'hello': 'xin chào',
    'thank you': 'cảm ơn bạn',
    'today': 'hôm nay',
    'amazing': 'tuyệt vời',
    'beautiful': 'xinh đẹp',
    'morning': 'buổi sáng',
    'video': 'video',
    'capcut': 'CapCut',
  },
}

function translateOfflineText(text: string, sourceLang: string, targetLang: string): string {
  const clean = text.trim()
  if (!clean || sourceLang === targetLang) return clean
  const pair = `${sourceLang}->${targetLang}`
  const dict = OFFLINE_PHRASE_DICT[pair]
  let out = clean
  if (dict) {
    for (const [src, dst] of Object.entries(dict)) {
      const rx = new RegExp(src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
      out = out.replace(rx, dst)
    }
  }
  const tagMap: Record<string, string> = {
    en: 'EN',
    vi: 'VI',
    ja: 'JA',
    ko: 'KO',
    zh: 'ZH',
    es: 'ES',
    fr: 'FR',
  }
  if (out === clean) {
    return `[${tagMap[targetLang] || targetLang.toUpperCase()}] ${clean}`
  }
  return out
}

export function translateClipCaptionsInProject(
  project: Project,
  clipId: string,
  sourceLang: string,
  targetLang: string
): { project: Project; translatedCount: number } {
  const found = findClip(project, clipId)
  if (!found) return { project, translatedCount: 0 }
  const { clip } = found
  const clipStart = clip.start
  const clipEnd = clip.start + clip.duration

  let translatedCount = 0
  let nextProj: Project = {
    ...project,
    tracks: project.tracks.map((tr) => {
      if (tr.type !== 'text' || tr.locked) return tr
      return {
        ...tr,
        clips: tr.clips.map((c) => {
          if (c.kind !== 'text' || !c.text?.content) return c
          const overlaps = c.start < clipEnd && c.start + c.duration > clipStart
          if (!overlaps) return c
          translatedCount++
          const translated = translateOfflineText(c.text.content, sourceLang, targetLang)
          return {
            ...c,
            name: translated.slice(0, 22),
            text: { ...c.text, content: translated },
          }
        }),
      }
    }),
  }

  if (translatedCount === 0) {
    const seedText =
      clip.lipSync?.script?.trim() ||
      (project.transcript && project.transcript.length > 0
        ? project.transcript.map((w) => w.text).join(' ')
        : `${clip.name} (${sourceLang.toUpperCase()} → ${targetLang.toUpperCase()})`)
    const translated = translateOfflineText(seedText, sourceLang, targetLang)
    const dur = Math.min(4, Math.max(1.2, clip.duration))
    const { project: withTrack, trackId } = findNonOverlappingTrack(nextProj, 'text', clipStart, dur)
    const captionClip = createDefaultClip({
      id: `trans-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      trackId,
      name: translated.slice(0, 22),
      kind: 'text',
      start: Number(clipStart.toFixed(2)),
      duration: Number(dur.toFixed(2)),
      y: 62,
      text: {
        ...DEFAULT_TEXT_STYLE,
        content: translated,
        fontSize: 42,
        bgEnabled: true,
        bgColor: '#000000',
        bgOpacity: 70,
        strokeWidth: 2,
      },
    })
    nextProj = {
      ...withTrack,
      tracks: withTrack.tracks.map((tr) =>
        tr.id === trackId ? { ...tr, clips: [...tr.clips, captionClip] } : tr
      ),
    }
    translatedCount = 1
  }

  nextProj = updateClipInProject(nextProj, clipId, (c) => ({
    ...c,
    videoTranslator: { enabled: true, sourceLang, targetLang },
  }))

  return { project: nextProj, translatedCount }
}

export function addAdjustmentLayerClip(
  project: Project,
  start: number,
  duration = 4.0
): { project: Project; clipId: string } {
  const cleanStart = Math.max(0, Number(start.toFixed(2)))
  const { project: withTrack, trackId } = findNonOverlappingTrack(project, 'adjustment', cleanStart, duration)
  const clipId = `adj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const clip = createDefaultClip({
    id: clipId,
    trackId,
    name: 'Adjustment Layer',
    kind: 'adjustment',
    start: cleanStart,
    duration,
  })
  return {
    clipId,
    project: {
      ...withTrack,
      tracks: withTrack.tracks.map((tr) =>
        tr.id === trackId ? { ...tr, clips: [...tr.clips, clip].sort((a, b) => a.start - b.start) } : tr
      ),
    },
  }
}

export function compoundClipsInProject(
  project: Project,
  clipIds: string[]
): { project: Project; compoundClipId?: string } {
  const uniqueIds = Array.from(new Set(clipIds)).filter(Boolean)
  if (uniqueIds.length === 0) return { project }

  const matched: { track: Track; clip: Clip }[] = []
  for (const id of uniqueIds) {
    const f = findClip(project, id)
    if (f && !f.track.locked) matched.push(f)
  }
  if (matched.length === 0) return { project }

  const minStart = Math.min(...matched.map((m) => m.clip.start))
  const maxEnd = Math.max(...matched.map((m) => m.clip.start + m.clip.duration))
  const totalDur = Math.max(0.2, Number((maxEnd - minStart).toFixed(3)))
  const compoundId = `comp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`

  const idSet = new Set(matched.map((m) => m.clip.id))
  const stripped: Project = {
    ...project,
    tracks: project.tracks.map((tr) => ({
      ...tr,
      clips: tr.clips.filter((c) => !idSet.has(c.id)),
    })),
  }

  const allAudio = matched.every((m) => m.clip.kind === 'audio')
  const targetType: TrackType = allAudio ? 'audio' : matched[0].track.type === 'video' ? 'video' : 'overlay'
  const { project: withTrack, trackId } = findNonOverlappingTrack(stripped, targetType, minStart, totalDur)

  const children = matched.map((m) => ({
    ...structuredClone(m.clip),
    start: Number((m.clip.start - minStart).toFixed(3)),
  }))

  const compoundClip = createDefaultClip({
    id: compoundId,
    trackId,
    name: `Compound (${children.length})`,
    kind: allAudio ? 'audio' : 'video',
    start: Number(minStart.toFixed(3)),
    duration: totalDur,
    compoundChildren: children,
  })

  return {
    compoundClipId: compoundId,
    project: {
      ...withTrack,
      tracks: withTrack.tracks.map((tr) =>
        tr.id === trackId ? { ...tr, clips: [...tr.clips, compoundClip].sort((a, b) => a.start - b.start) } : tr
      ),
    },
  }
}

export function uncompoundClipInProject(
  project: Project,
  clipId: string
): { project: Project; restoredIds: string[] } {
  const found = findClip(project, clipId)
  if (!found || found.track.locked || !found.clip.compoundChildren?.length) {
    return { project, restoredIds: [] }
  }
  const comp = found.clip
  const children = comp.compoundChildren!

  let nextProj: Project = {
    ...project,
    tracks: project.tracks.map((tr) =>
      tr.id === found.track.id ? { ...tr, clips: tr.clips.filter((c) => c.id !== comp.id) } : tr
    ),
  }

  const restoredIds: string[] = []
  for (const ch of children) {
    const absStart = Math.max(0, Number((comp.start + ch.start).toFixed(3)))
    const preferredTrack = nextProj.tracks.find((t) => t.id === ch.trackId && !t.locked)
    let destTrackId = preferredTrack?.id
    if (!destTrackId) {
      const fallbackType: TrackType =
        ch.kind === 'audio' ? 'audio' : ch.kind === 'text' ? 'text' : ch.kind === 'sticker' ? 'sticker' : 'overlay'
      const res = findNonOverlappingTrack(nextProj, fallbackType, absStart, ch.duration)
      nextProj = res.project
      destTrackId = res.trackId
    }
    const restored: Clip = { ...structuredClone(ch), trackId: destTrackId, start: absStart }
    restoredIds.push(restored.id)
    nextProj = {
      ...nextProj,
      tracks: nextProj.tracks.map((tr) =>
        tr.id === destTrackId ? { ...tr, clips: [...tr.clips, restored].sort((a, b) => a.start - b.start) } : tr
      ),
    }
  }

  return { project: nextProj, restoredIds }
}

export function addTrackToProject(project: Project, type: TrackType): Project {
  const count = project.tracks.filter((t) => t.type === type).length + 1
  const labels: Record<TrackType, string> = {
    video: 'Video',
    overlay: 'Overlay / PIP',
    adjustment: 'Adjustment',
    text: 'Text',
    sticker: 'Sticker',
    effect: 'Effects',
    audio: 'Audio',
  }
  const track: Track = {
    id: `track-${type}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    name: `${labels[type]} ${count}`,
    type,
    muted: false,
    hidden: false,
    locked: false,
    clips: [],
  }
  return { ...project, tracks: [...project.tracks, track] }
}

export function findNonOverlappingTrack(
  project: Project,
  type: TrackType,
  start: number,
  duration: number
): { project: Project; trackId: string } {
  const end = start + duration
  const eps = 0.01
  const freeTrack = project.tracks.find(
    (tr) =>
      tr.type === type &&
      !tr.locked &&
      !tr.clips.some((c) => c.start < end - eps && c.start + c.duration > start + eps)
  )
  if (freeTrack) {
    return { project, trackId: freeTrack.id }
  }
  const withNew = addTrackToProject(project, type)
  const newTrack = withNew.tracks[withNew.tracks.length - 1]
  const lastSameIdx = project.tracks.reduce((acc, tr, i) => (tr.type === type ? i : acc), -1)
  if (lastSameIdx >= 0) {
    const ordered = [...project.tracks]
    ordered.splice(lastSameIdx + 1, 0, newTrack)
    return { project: { ...withNew, tracks: ordered }, trackId: newTrack.id }
  }
  return { project: withNew, trackId: newTrack.id }
}

export function computeStaggeredOverlayPosition(
  project: Project,
  kind: 'text' | 'sticker',
  time: number,
  duration = 0
): { x: number; y: number } {
  const end = time + Math.max(0, duration)
  const activeClips = project.tracks
    .filter((tr) => !tr.hidden)
    .flatMap((tr) => tr.clips)
    .filter((c) => {
      if (c.kind !== 'text' && c.kind !== 'sticker') return false
      if (duration > 0) {
        return c.start < end - 0.01 && c.start + c.duration > time + 0.01
      }
      return time >= c.start - 0.01 && time <= c.start + c.duration + 0.01
    })

  if (activeClips.length === 0) return { x: 0, y: 0 }

  const candidates =
    kind === 'text'
      ? [
          { x: 0, y: 0 },
          { x: 0, y: 34 },
          { x: 0, y: -38 },
          { x: -24, y: 20 },
          { x: 24, y: -20 },
          { x: 0, y: 60 },
          { x: 0, y: -60 },
        ]
      : [
          { x: 0, y: 0 },
          { x: 30, y: -24 },
          { x: -30, y: -24 },
          { x: 30, y: 24 },
          { x: -30, y: 24 },
          { x: 48, y: 0 },
          { x: -48, y: 0 },
        ]

  for (const cand of candidates) {
    const crowded = activeClips.some((c) => Math.abs(c.x - cand.x) + Math.abs(c.y - cand.y) < 16)
    if (!crowded) return cand
  }

  const idx = activeClips.length
  return {
    x: ((idx % 3) - 1) * 28,
    y: Math.max(-70, Math.min(70, ((idx % 5) - 2) * 24)),
  }
}

export function parseSrtCaptions(captionText: string, trackId: string): Clip[] {
  const cleaned = captionText.replace(/^WEBVTT[^\r\n]*\r?\n?/i, '').trim()
  const blocks = cleaned.split(/\r?\n\r?\n+/)
  const toSec = (ts: string) => {
    const parts = ts.trim().split(' ')[0]
    const m3 = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(parts)
    if (m3) return Number(m3[1]) * 3600 + Number(m3[2]) * 60 + Number(m3[3]) + Number(m3[4]) / 1000
    const m2 = /(\d+):(\d+)[,.](\d+)/.exec(parts)
    if (m2) return Number(m2[1]) * 60 + Number(m2[2]) + Number(m2[3]) / 1000
    return 0
  }
  const clips: Clip[] = []
  for (const blk of blocks) {
    const lines = blk.split(/\r?\n/).filter(Boolean)
    const timeLine = lines.find((l) => l.includes('-->'))
    if (!timeLine) continue
    const [a, b] = timeLine.split('-->')
    const start = toSec(a)
    const end = toSec(b)
    const dur = Math.max(0.4, Number((end - start).toFixed(3)))
    const textIdx = lines.indexOf(timeLine) + 1
    const content = lines.slice(textIdx).join('\n') || 'Caption'
    clips.push(
      createDefaultClip({
        id: `cap-${Date.now()}-${clips.length}`,
        trackId,
        name: content.slice(0, 22),
        kind: 'text',
        start: Number(start.toFixed(3)),
        duration: dur,
        y: 62,
        text: {
          ...DEFAULT_TEXT_STYLE,
          content,
          fontSize: 44,
          bgEnabled: true,
          bgColor: '#000000',
          bgOpacity: 70,
          strokeWidth: 2,
        },
      })
    )
  }
  return clips
}

function formatCaptionTimestamp(sec: number, sep: ',' | '.'): string {
  const safe = Math.max(0, sec)
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = Math.floor(safe % 60)
  const ms = Math.round((safe % 1) * 1000)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(ms).padStart(3, '0')}`
}

export function exportProjectCaptions(project: Project, format: 'srt' | 'vtt'): string {
  const textClips = project.tracks
    .flatMap((tr) => tr.clips)
    .filter((c) => c.kind === 'text' && c.text?.content)
    .sort((a, b) => a.start - b.start)

  const sep = format === 'vtt' ? '.' : ','
  const blocks = textClips.map((c, idx) => {
    const startTs = formatCaptionTimestamp(c.start, sep)
    const endTs = formatCaptionTimestamp(c.start + c.duration, sep)
    return `${idx + 1}\n${startTs} --> ${endTs}\n${c.text!.content}`
  })

  if (format === 'vtt') {
    return `WEBVTT\n\n${blocks.join('\n\n')}\n`
  }
  return `${blocks.join('\n\n')}\n`
}

const KNOWN_PROJECT_KEYS = new Set([
  'id',
  'schemaVersion',
  'revision',
  'name',
  'aspectRatio',
  'width',
  'height',
  'originalWidth',
  'originalHeight',
  'fps',
  'tracks',
  'media',
  'markers',
  'transitions',
  'transcript',
  'updatedAt',
  'importedFromCapCut',
  'thumbnail',
  'canvasBgMode',
  'canvasBgColor',
  'recentBgColors',
  'brandColors',
  'unknownFields',
  '_workspaceId',
  '_files',
  '_pending',
])

export function migrateProjectToV2(raw: unknown): {
  project: Project
  migrated: boolean
  warnings: string[]
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Dữ liệu dự án không hợp lệ')
  }
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.tracks)) {
    throw new Error('Dự án thiếu danh sách hàng (tracks)')
  }

  const warnings: string[] = []
  const prevVersion = typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 1
  const unknownFields: Record<string, unknown> = {
    ...((obj.unknownFields as Record<string, unknown>) || {}),
  }
  for (const [k, v] of Object.entries(obj)) {
    if (!KNOWN_PROJECT_KEYS.has(k)) {
      unknownFields[k] = v
    }
  }

  const ratio = (typeof obj.aspectRatio === 'string' && obj.aspectRatio in ASPECT_RATIOS
    ? obj.aspectRatio
    : '16:9') as AspectRatio
  const dims = ASPECT_RATIOS[ratio]
  const width = Number(obj.width) > 0 ? Number(obj.width) : dims.width
  const height = Number(obj.height) > 0 ? Number(obj.height) : dims.height
  const fps = Number(obj.fps) > 0 ? Number(obj.fps) : 30

  const tracks: Track[] = (obj.tracks as unknown[]).map((rawTrack, tIdx) => {
    const tr = (rawTrack && typeof rawTrack === 'object' ? rawTrack : {}) as Record<string, unknown>
    const trackId = typeof tr.id === 'string' && tr.id ? tr.id : `track-${tIdx + 1}`
    const type = (typeof tr.type === 'string' ? tr.type : 'video') as TrackType
    const rawClips = Array.isArray(tr.clips) ? tr.clips : []
    const clips: Clip[] = rawClips.map((rawClip, cIdx) => {
      const c = (rawClip && typeof rawClip === 'object' ? rawClip : {}) as Record<string, unknown>
      const id = typeof c.id === 'string' && c.id ? c.id : `clip-${tIdx}-${cIdx}-${Date.now()}`
      const start = Math.max(0, Number(c.start) || 0)
      const duration = Math.max(0.1, Number(c.duration) || 1)
      const base = createDefaultClip({
        ...(c as Partial<Clip>),
        id,
        trackId,
        name: typeof c.name === 'string' ? c.name : `Clip ${cIdx + 1}`,
        kind: (typeof c.kind === 'string' ? c.kind : type === 'audio' ? 'audio' : type === 'text' ? 'text' : 'video') as Clip['kind'],
        start,
        duration,
      })
      if (base.stabilizeConfig.status === 'analyzing') {
        base.stabilizeConfig = {
          ...base.stabilizeConfig,
          status: base.stabilizeConfig.enabled ? 'ready' : 'idle',
          progress: base.stabilizeConfig.enabled ? 100 : 0,
        }
      }
      if (c.transitionIn) {
        warnings.push(`Giữ chuyển tiếp đầu clip tương thích cho "${base.name}"`)
      }
      return base
    })
    return {
      id: trackId,
      name: typeof tr.name === 'string' ? tr.name : `Hàng ${tIdx + 1}`,
      type,
      muted: Boolean(tr.muted),
      hidden: Boolean(tr.hidden),
      locked: Boolean(tr.locked),
      clips,
    }
  })

  const media: MediaAsset[] = Array.isArray(obj.media)
    ? (obj.media as MediaAsset[]).map((m) => ({
        ...m,
        origin: m.origin || 'uploaded',
        status: m.status || 'ready',
      }))
    : []

  const transitions: TimelineTransition[] = Array.isArray(obj.transitions)
    ? (obj.transitions as TimelineTransition[]).filter(
        (t) => t && typeof t.leftClipId === 'string' && typeof t.rightClipId === 'string'
      )
    : []

  const project: Project = {
    id: typeof obj.id === 'string' && obj.id ? obj.id : `proj-${Date.now()}`,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    revision: typeof obj.revision === 'number' && obj.revision > 0 ? obj.revision : 1,
    name: typeof obj.name === 'string' && obj.name ? obj.name : 'Dự án chưa đặt tên',
    aspectRatio: ratio,
    width,
    height,
    originalWidth: Number(obj.originalWidth) > 0 ? Number(obj.originalWidth) : width,
    originalHeight: Number(obj.originalHeight) > 0 ? Number(obj.originalHeight) : height,
    fps,
    tracks,
    media,
    markers: Array.isArray(obj.markers) ? (obj.markers as Project['markers']) : [],
    transitions,
    transcript: Array.isArray(obj.transcript) ? (obj.transcript as Project['transcript']) : [],
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    importedFromCapCut: Boolean(obj.importedFromCapCut),
    thumbnail: typeof obj.thumbnail === 'string' ? obj.thumbnail : undefined,
    canvasBgMode: obj.canvasBgMode === 'blur' ? 'blur' : 'color',
    canvasBgColor: typeof obj.canvasBgColor === 'string' ? obj.canvasBgColor : '#000000',
    recentBgColors: Array.isArray(obj.recentBgColors)
      ? (obj.recentBgColors as string[])
      : ['#000000', '#FFFFFF', '#0F172A', '#00C4CC'],
    brandColors: Array.isArray(obj.brandColors)
      ? (obj.brandColors as string[])
      : ['#090C14', '#00C4CC', '#F2F5F7'],
    ...(Object.keys(unknownFields).length > 0 ? { unknownFields } : {}),
  }

  return {
    project,
    migrated: prevVersion < PROJECT_SCHEMA_VERSION,
    warnings,
  }
}

export interface ClipJunction {
  trackId: string
  leftClip: Clip
  rightClip: Clip
  boundaryTime: number
  transition?: TimelineTransition
}

export function findTrackJunctions(project: Project, trackId?: string): ClipJunction[] {
  const junctions: ClipJunction[] = []
  const existing = project.transitions || []
  for (const tr of project.tracks) {
    if (trackId && tr.id !== trackId) continue
    if (tr.type === 'audio' || tr.type === 'effect' || tr.type === 'adjustment') continue
    const sorted = [...tr.clips].sort((a, b) => a.start - b.start)
    for (let i = 0; i < sorted.length - 1; i++) {
      const leftClip = sorted[i]
      const rightClip = sorted[i + 1]
      const leftEnd = leftClip.start + leftClip.duration
      if (Math.abs(leftEnd - rightClip.start) <= 0.08) {
        const trans = existing.find(
          (t) => t.trackId === tr.id && t.leftClipId === leftClip.id && t.rightClipId === rightClip.id
        )
        junctions.push({
          trackId: tr.id,
          leftClip,
          rightClip,
          boundaryTime: Number(((leftEnd + rightClip.start) / 2).toFixed(3)),
          transition: trans,
        })
      }
    }
  }
  return junctions
}

export function applyTransitionToJunction(
  project: Project,
  trackId: string,
  leftClipId: string,
  rightClipId: string,
  transitionId: string,
  name: string,
  duration = 0.6
): { project: Project; transition?: TimelineTransition } {
  const tr = project.tracks.find((t) => t.id === trackId)
  if (!tr || tr.locked) return { project }
  const leftClip = tr.clips.find((c) => c.id === leftClipId)
  const rightClip = tr.clips.find((c) => c.id === rightClipId)
  if (!leftClip || !rightClip) return { project }

  const maxAllowed = Math.max(0.15, Math.min(leftClip.duration, rightClip.duration) * 0.8)
  const clampedDur = Number(Math.max(0.15, Math.min(maxAllowed, duration)).toFixed(2))
  const existing = (project.transitions || []).filter(
    (t) => !(t.trackId === trackId && t.leftClipId === leftClipId && t.rightClipId === rightClipId)
  )
  const trans: TimelineTransition = {
    id: `trans-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    trackId,
    leftClipId,
    rightClipId,
    transitionId,
    name,
    duration: clampedDur,
  }
  return {
    transition: trans,
    project: {
      ...project,
      transitions: [...existing, trans],
    },
  }
}

export function updateJunctionTransition(
  project: Project,
  id: string,
  patch: Partial<Pick<TimelineTransition, 'duration' | 'transitionId' | 'name'>>
): Project {
  return {
    ...project,
    transitions: (project.transitions || []).map((t) => (t.id === id ? { ...t, ...patch } : t)),
  }
}

export function removeJunctionTransition(project: Project, id: string): Project {
  return {
    ...project,
    transitions: (project.transitions || []).filter((t) => t.id !== id),
  }
}

export function parseAssTimestamp(ts: string): number {
  const m = /(\d+):(\d+):(\d+)[.,](\d+)/.exec(ts.trim())
  if (!m) return 0
  const frac = m[4].length === 2 ? Number(m[4]) / 100 : Number(m[4]) / 1000
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + frac
}

export function parseCaptionsFile(
  rawText: string,
  filename: string,
  trackId: string
): { clips: Clip[]; warnings: string[]; format: 'srt' | 'vtt' | 'ass' | 'lrc' } {
  const ext = filename.toLowerCase().split('.').pop() || ''
  const warnings: string[] = []
  const cleaned = rawText.replace(/^\uFEFF/, '').trim()

  if (ext === 'ass' || cleaned.includes('[Events]') || cleaned.includes('Dialogue:')) {
    const clips: Clip[] = []
    let hadAssTags = false
    for (const line of cleaned.split(/\r?\n/)) {
      if (!line.startsWith('Dialogue:')) continue
      const body = line.slice('Dialogue:'.length)
      const parts = body.split(',')
      if (parts.length < 10) continue
      const start = parseAssTimestamp(parts[1])
      const end = parseAssTimestamp(parts[2])
      const rawContent = parts.slice(9).join(',')
      if (/\{[^}]+\}/.test(rawContent)) hadAssTags = true
      const content = rawContent
        .replace(/\{[^}]*\}/g, '')
        .replace(/\\N/gi, '\n')
        .replace(/\\n/g, '\n')
        .trim()
      if (!content) continue
      const dur = Math.max(0.2, Number((end - start).toFixed(3)))
      clips.push(
        createDefaultClip({
          id: `cap-ass-${Date.now()}-${clips.length}`,
          trackId,
          name: content.slice(0, 22),
          kind: 'text',
          start: Number(Math.max(0, start).toFixed(3)),
          duration: dur,
          y: 62,
          text: {
            ...DEFAULT_TEXT_STYLE,
            content,
            fontSize: 44,
            bgEnabled: true,
            bgColor: '#000000',
            bgOpacity: 70,
            strokeWidth: 2,
          },
        })
      )
    }
    if (hadAssTags) {
      warnings.push('Một số kiểu/hiệu ứng nâng cao của tệp ASS đã được quy đổi về chữ chuẩn.')
    }
    return { clips, warnings, format: 'ass' }
  }

  if (ext === 'lrc' || /^\[\d{1,2}:\d{2}(?:[.,]\d{1,3})?\]/m.test(cleaned)) {
    const entries: { start: number; content: string }[] = []
    for (const line of cleaned.split(/\r?\n/)) {
      const m = /^\[(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\](.*)$/.exec(line.trim())
      if (!m) continue
      const mins = Number(m[1])
      const secs = Number(m[2])
      const fracStr = m[3] || '0'
      const frac = fracStr.length === 2 ? Number(fracStr) / 100 : Number(fracStr) / 1000
      const start = mins * 60 + secs + frac
      const content = m[4].trim()
      if (content) entries.push({ start, content })
    }
    entries.sort((a, b) => a.start - b.start)
    const clips: Clip[] = entries.map((e, i) => {
      const nextStart = entries[i + 1]?.start
      const dur = nextStart && nextStart > e.start ? Math.min(6, Math.max(0.4, nextStart - e.start)) : 3.0
      return createDefaultClip({
        id: `cap-lrc-${Date.now()}-${i}`,
        trackId,
        name: e.content.slice(0, 22),
        kind: 'text',
        start: Number(e.start.toFixed(3)),
        duration: Number(dur.toFixed(3)),
        y: 62,
        text: {
          ...DEFAULT_TEXT_STYLE,
          content: e.content,
          fontSize: 44,
          bgEnabled: true,
          bgColor: '#000000',
          bgOpacity: 70,
          strokeWidth: 2,
        },
      })
    })
    return { clips, warnings, format: 'lrc' }
  }

  const format = ext === 'vtt' || /^WEBVTT/i.test(cleaned) ? 'vtt' : 'srt'
  const clips = parseSrtCaptions(cleaned, trackId)
  return { clips, warnings, format }
}

export function mergeAdjacentTextClips(project: Project, firstId: string, secondId: string): Project {
  const a = findClip(project, firstId)
  const b = findClip(project, secondId)
  if (!a || !b || a.track.id !== b.track.id || a.track.locked) return project
  if (a.clip.kind !== 'text' || b.clip.kind !== 'text') return project
  const [left, right] = a.clip.start <= b.clip.start ? [a.clip, b.clip] : [b.clip, a.clip]
  const end = Math.max(left.start + left.duration, right.start + right.duration)
  const mergedContent = `${left.text?.content || ''} ${right.text?.content || ''}`.trim()
  const merged: Clip = {
    ...left,
    name: mergedContent.slice(0, 24) || left.name,
    duration: Number((end - left.start).toFixed(3)),
    text: {
      ...(left.text || DEFAULT_TEXT_STYLE),
      content: mergedContent,
    },
  }
  return {
    ...project,
    tracks: project.tracks.map((tr) =>
      tr.id === a.track.id
        ? {
            ...tr,
            clips: tr.clips.filter((c) => c.id !== right.id).map((c) => (c.id === left.id ? merged : c)),
          }
        : tr
    ),
  }
}

export function syncMediaAssetMetadata(
  project: Project,
  assetId: string,
  patch: {
    oldSrc?: string
    newSrc?: string
    duration?: number
    durationVerified?: boolean
    width?: number
    height?: number
    hasAudio?: boolean
    storedLocally?: boolean
    uploadStatus?: MediaAsset['uploadStatus']
    uploadProgress?: number
  }
): Project {
  const targetAsset = project.media.find((m) => m.id === assetId)
  if (targetAsset && patch.oldSrc && targetAsset.src !== patch.oldSrc) return project
  const verifiedDur =
    typeof patch.duration === 'number' && Number.isFinite(patch.duration) && patch.duration > 0
      ? Number(patch.duration.toFixed(2))
      : undefined
  const isUploadedAsset = (targetAsset?.origin || 'uploaded') === 'uploaded'

  const updateClips = (clips: Clip[]): Clip[] =>
    clips.map((c) => {
      const matchSrc =
        c.mediaId === assetId || (Boolean(patch.oldSrc) && c.src === patch.oldSrc)
      const nextChildren = c.compoundChildren ? updateClips(c.compoundChildren) : undefined
      const matchBg = patch.oldSrc && c.changeBg?.imageSrc === patch.oldSrc
      if (!matchSrc && !matchBg && !nextChildren) return c

      let nextDuration = c.duration
      let nextSourceDuration = c.sourceDuration
      let nextDurationVerified = c.durationVerified

      if (matchSrc && verifiedDur !== undefined) {
        if (nextSourceDuration === undefined || c.durationVerified === false) {
          nextSourceDuration = verifiedDur
        }
        const wasProvisional =
          c.durationVerified === false ||
          (isUploadedAsset &&
            c.sourceDuration === undefined &&
            (c.sourceStart || 0) === 0 &&
            Math.abs(c.duration - 5) < 0.05 &&
            verifiedDur > 5.5)
        if (wasProvisional) {
          const rate = Math.max(0.1, c.speed?.rate || 1)
          nextDuration = Number((verifiedDur / rate).toFixed(2))
          nextSourceDuration = verifiedDur
          nextDurationVerified = true
        } else if (patch.durationVerified !== undefined && nextDurationVerified === undefined) {
          nextDurationVerified = patch.durationVerified
        }
      }

      return {
        ...c,
        ...(matchBg && patch.newSrc ? { changeBg: { ...c.changeBg!, imageSrc: patch.newSrc } } : {}),
        ...(matchSrc && patch.newSrc ? { src: patch.newSrc } : {}),
        ...(matchSrc && nextDuration !== c.duration ? { duration: nextDuration } : {}),
        ...(matchSrc && nextSourceDuration !== c.sourceDuration ? { sourceDuration: nextSourceDuration } : {}),
        ...(matchSrc && nextDurationVerified !== c.durationVerified ? { durationVerified: nextDurationVerified } : {}),
        ...(nextChildren ? { compoundChildren: nextChildren } : {}),
      }
    })

  return {
    ...project,
    media: project.media.map((m) => {
      if (m.id !== assetId) return m
      const shouldUpdateAssetDur =
        verifiedDur !== undefined &&
        (m.durationVerified === false ||
          (isUploadedAsset && Math.abs(m.duration - 5) < 0.05 && verifiedDur > 5.5) ||
          patch.durationVerified === true)
      return {
        ...m,
        ...(patch.newSrc ? { src: patch.newSrc, errorMessage: undefined } : {}),
        ...(patch.newSrc && m.kind === 'image' ? { thumbnail: patch.newSrc } : {}),
        ...(shouldUpdateAssetDur ? { duration: verifiedDur, durationVerified: true } : {}),
        ...(patch.durationVerified !== undefined && !shouldUpdateAssetDur
          ? { durationVerified: patch.durationVerified }
          : {}),
        ...(patch.width && !m.width ? { width: patch.width } : {}),
        ...(patch.height && !m.height ? { height: patch.height } : {}),
        ...(patch.hasAudio !== undefined ? { hasAudio: patch.hasAudio } : {}),
        ...(patch.storedLocally !== undefined ? { storedLocally: patch.storedLocally } : {}),
        ...(patch.uploadStatus !== undefined ? { uploadStatus: patch.uploadStatus } : {}),
        ...(patch.uploadProgress !== undefined ? { uploadProgress: patch.uploadProgress } : {}),
      }
    }),
    tracks: project.tracks.map((tr) => ({
      ...tr,
      clips: updateClips(tr.clips),
    })),
  }
}

export function relinkMediaAsset(
  project: Project,
  mediaId: string,
  newSrc: string,
  newName?: string,
  newDuration?: number
): Project {
  const cleanDur =
    typeof newDuration === 'number' && Number.isFinite(newDuration) && newDuration > 0
      ? Number(newDuration.toFixed(2))
      : undefined
  const oldSrc = project.media.find(m => m.id === mediaId)?.src
  const updateClips = (clips: Clip[]): Clip[] => clips.map((c) => {
    if (oldSrc && c.changeBg?.imageSrc === oldSrc) c = { ...c, changeBg: { ...c.changeBg, imageSrc: newSrc } }
    if (c.compoundChildren) c = { ...c, compoundChildren: updateClips(c.compoundChildren) }
    if (c.mediaId !== mediaId) return c
    const wasProvisional =
      cleanDur !== undefined &&
      (c.durationVerified === false ||
        (c.sourceDuration === undefined && (c.sourceStart || 0) === 0 && Math.abs(c.duration - 5) < 0.05 && cleanDur > 5.5))
    return {
      ...c,
      src: newSrc,
      sourceDuration: cleanDur ?? c.sourceDuration,
      ...(wasProvisional
        ? {
            duration: Number((cleanDur! / Math.max(0.1, c.speed?.rate || 1)).toFixed(2)),
            durationVerified: true,
          }
        : {}),
    }
  })
  return {
    ...project,
    media: project.media.map((m) =>
      m.id === mediaId
        ? {
            ...m,
            src: newSrc,
            name: newName || m.name,
            thumbnail: m.kind === 'image' ? newSrc : undefined,
            waveform: undefined,
            duration: cleanDur ?? m.duration,
            durationVerified: cleanDur !== undefined ? true : m.durationVerified,
            status: 'ready',
            errorMessage: undefined,
          }
        : m
    ),
    tracks: project.tracks.map((tr) => ({
      ...tr,
      clips: updateClips(tr.clips),
    })),
  }
}
