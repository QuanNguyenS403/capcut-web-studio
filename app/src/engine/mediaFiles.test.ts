// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { createDefaultClip } from '../types/editor'
import { loadProjectsLocally, saveProjectLocally, uploadMediaWithProgress } from './db'
import { createMediaUrl, createTaskQueue, filenameHeaders, mediaFileError, pendingFile, restoreDraftMedia } from './mediaFiles'
import { createBlankProject, relinkMediaAsset, syncMediaAssetMetadata } from './projectUtils'

function photoProject() {
  const project = createBlankProject()
  const file = new File(['image bytes'], 'Hà Nội 100% 📸.png', { type: 'image/png' })
  const src = createMediaUrl(file)
  project.media.push({
    id: 'photo', kind: 'image', name: file.name, duration: 5, createdAt: project.updatedAt,
    status: 'ready', src, thumbnail: src, uploadStatus: 'uploading',
  })
  project.tracks[0].clips.push(createDefaultClip({
    id: 'clip', trackId: project.tracks[0].id, kind: 'image', name: file.name, src,
    mediaId: 'photo', start: 0, duration: 2, sourceStart: 1, durationVerified: true,
  }))
  return { project, file, src }
}

describe('media drafts and uploads', () => {
  beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
  afterEach(() => { vi.unstubAllGlobals() })

  it('sends Unicode filenames using safe byte headers and explains HTTP 413', async () => {
    const { file, src } = photoProject()
    const request = vi.fn(async (_url: string, _options: RequestInit) => new Response('', { status: 413 }))
    vi.stubGlobal('fetch', request)
    const result = await uploadMediaWithProgress(file, { localUrl: src })
    expect(result.storedLocally).toBe(false)
    expect(result.error).toContain('giới hạn')
    const headers = new Headers(request.mock.calls[0][1].headers)
    expect(decodeURIComponent(headers.get('X-Filename')!)).toEqual(file.name)
    expect(headers.get('X-Filename-Encoding')).toBe('uri')
    expect(() => new Headers(filenameHeaders('Dự án mới 🥳'))).not.toThrow()
  })

  it('checks the configured limit, empty files, and dropped non-media files', () => {
    expect(mediaFileError(new File([], 'empty.jpg'))).toContain('trống')
    expect(mediaFileError(new File(['a'], 'docs.pdf'))).toBeTruthy()
    expect(mediaFileError(new File([new Uint8Array(1024 * 1024 + 1)], 'video.mov'), 1)).toContain('1 MB')
    expect(mediaFileError(new File(['x'], 'Ảnh.JPEG'))).toBeUndefined()
  })

  it('restores local bytes and trimmed clips after reload, then syncs without any temporary URLs', async () => {
    const { project, src, file } = photoProject()
    const older = { ...createBlankProject(), id: project.id, name: 'Older' }
    const other = createBlankProject()
    const request = vi.fn(async (_url: string, _options: RequestInit) => Response.json({ projects: [older, other] }))
    vi.stubGlobal('fetch', request)
    project.tracks[0].clips[0].changeBg = { mode: 'image', imageSrc: src, color: '#000000', blurAmount: 45 }
    const saved = await saveProjectLocally(project)
    expect(saved.storage).toBe('local')
    expect(request).not.toHaveBeenCalled()
    const projects = await loadProjectsLocally()
    expect(projects).toHaveLength(2)
    const draft = projects.find(p => p.id === project.id)!
    expect(draft.name).toBe(project.name)
    const restored = draft.media[0]
    expect(restored.src).not.toEqual(src)
    expect(restored.thumbnail).toBe(restored.src)
    expect(restored.uploadStatus).toBe('local-only')
    expect(await pendingFile(restored.src)?.text()).toBe(await file.text())
    expect(draft.tracks[0].clips[0]).toMatchObject({ src: restored.src, duration: 2, sourceStart: 1 })
    const synced = syncMediaAssetMetadata(draft, 'photo', {
      oldSrc: restored.src, newSrc: '/api/media/photo.png', uploadStatus: 'synced',
    })
    expect((await saveProjectLocally(synced)).storage).toBe('both')
    const payload = String(request.mock.calls.at(-1)?.[1].body)
    expect(payload).not.toContain('blob:')
    expect(payload).not.toContain('_files')
    expect(JSON.parse(payload).media[0].thumbnail).toBe('/api/media/photo.png')
  })

  it('surfaces server conflicts even when IndexedDB accepted the local snapshot', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ revision: 7 }, { status: 409 })))
    expect(await saveProjectLocally(createBlankProject())).toMatchObject({
      ok: false, conflict: true, storage: 'local', revision: 7,
    })
  })

  it('keeps offline-only projects visible alongside existing server projects', async () => {
    const local = createBlankProject('9:16', 'Offline')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    expect((await saveProjectLocally(local)).storage).toBe('local')
    const remote = createBlankProject('16:9', 'Remote')
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ projects: [remote] })))
    expect((await loadProjectsLocally()).map(p => p.name).sort()).toEqual(['Offline', 'Remote'])
  })

  it('flags expired legacy URLs, repairs old thumbnails and ignores a stale upload after relink', () => {
    const { project, src } = photoProject()
    expect(restoreDraftMedia(project).media[0].status).toBe('error')
    const old = project.tracks[0].clips[0]
    project.tracks[0].clips[0] = { ...old, id: 'parent', mediaId: undefined, src: undefined, compoundChildren: [old] }
    const relinked = relinkMediaAsset(project, 'photo', '/api/media/new.png')
    expect(relinked.tracks[0].clips[0].compoundChildren![0].src).toBe('/api/media/new.png')
    expect(syncMediaAssetMetadata(relinked, 'photo', { oldSrc: src, newSrc: '/api/media/old.png' })).toBe(relinked)
    relinked.media[0].thumbnail = src
    expect(restoreDraftMedia(relinked).media[0].thumbnail).toBe('/api/media/new.png')
  })

  it('limits batch concurrency and releases the next slot on a failure', async () => {
    const run = createTaskQueue(2)
    let active = 0
    let peak = 0
    const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => run(async () => {
      peak = Math.max(peak, ++active)
      await Promise.resolve()
      active--
      if (!i) throw new Error('first file failed')
      return i
    })))
    expect(peak).toBe(2)
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(5)
  })
})
