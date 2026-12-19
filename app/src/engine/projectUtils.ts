import {
  ASPECT_RATIOS,
  createDefaultClip,
  DEFAULT_TEXT_STYLE,
  type AspectRatio,
  type Clip,
  type MediaAsset,
  type Project,
  type Track,
  type TrackType,
} from '../types/editor'
import { generateProceduralVideoImage, generateSfxUrl } from './sampleGenerator'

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
    name: customName || 'Untitled CapCut Project',
    aspectRatio: ratio,
    width,
    height,
    fps: 30,
    tracks,
    media: demoMedia,
    markers: [
      { id: 'mk-1', time: 1.5, label: 'Beat Drop', color: '#00E5FF' },
      { id: 'mk-2', time: 3.5, label: 'Hook', color: '#f472b6' },
    ],
    canvasBgMode: 'color',
    canvasBgColor: '#05060a',
    thumbnail: bgUrl,
    updatedAt: new Date().toISOString(),
  }
}

export function duplicateProjectRecord(project: Project): Project {
  const cloned = structuredClone(project)
  return {
    ...cloned,
    id: crypto.randomUUID ? crypto.randomUUID() : `proj-${Date.now()}`,
    name: `${project.name} (Copy)`,
    updatedAt: new Date().toISOString(),
  }
}

export function getProjectDuration(project: Project): number {
  let maxEnd = 8
  for (const tr of project.tracks) {
    for (const c of tr.clips) {
      const end = c.start + c.duration
      if (end > maxEnd) maxEnd = end
    }
  }
  return Number(maxEnd.toFixed(2))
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

  const leftClip: Clip = {
    ...clip,
    duration: leftDur,
    keyframes: clip.keyframes.filter((k) => k.time <= leftDur),
  }

  const rightClip: Clip = {
    ...clip,
    id: rightId,
    start: Number(splitTime.toFixed(3)),
    duration: rightDur,
    sourceStart: Number((clip.sourceStart + leftDur * (clip.speed.rate || 1)).toFixed(3)),
    keyframes: clip.keyframes
      .filter((k) => k.time > leftDur)
      .map((k) => ({ ...k, time: Number((k.time - leftDur).toFixed(3)) })),
  }

  return {
    rightClipId: rightId,
    project: {
      ...project,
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
  return updateClipInProject(project, clipId, (c) => ({
    ...c,
    start: Number(playheadTime.toFixed(3)),
    duration: Number((c.duration - cutDur).toFixed(3)),
    sourceStart: Number((c.sourceStart + cutDur * (c.speed.rate || 1)).toFixed(3)),
    keyframes: c.keyframes
      .filter((k) => k.time >= cutDur)
      .map((k) => ({ ...k, time: Number((k.time - cutDur).toFixed(3)) })),
  }))
}

export function deleteRightOfPlayhead(project: Project, clipId: string, playheadTime: number): Project {
  const found = findClip(project, clipId)
  if (!found || found.track.locked) return project
  const { clip } = found
  if (playheadTime <= clip.start + 0.15 || playheadTime >= clip.start + clip.duration - 0.15) {
    return project
  }
  const newDur = Number((playheadTime - clip.start).toFixed(3))
  return updateClipInProject(project, clipId, (c) => ({
    ...c,
    duration: newDur,
    keyframes: c.keyframes.filter((k) => k.time <= newDur),
  }))
}

export function deleteClipFromProject(project: Project, clipId: string, ripple = false): Project {
  const found = findClip(project, clipId)
  if (!found || found.track.locked) return project
  const removed = found.clip

  return {
    ...project,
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
