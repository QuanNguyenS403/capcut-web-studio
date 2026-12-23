import type { MediaAsset, Project } from '../types/editor'
import { syncMediaAssetMetadata } from './projectUtils'

export function filenameHeaders(name: string): Record<string, string> {
  // Headers must be ByteStrings. Mark encoded values so older clients' literal % escapes survive.
  return { 'X-Filename': encodeURIComponent(name), 'X-Filename-Encoding': 'uri' }
}

export function mediaFileError(file: File, maxMb?: number): string | undefined {
  if (!file.size) return 'Tệp trống. Hãy chọn tệp khác.'
  if (maxMb && file.size > maxMb * 1024 * 1024) return `Tệp vượt giới hạn ${maxMb} MB của máy chủ.`
  if (!/^(video|image|audio)\//.test(file.type) &&
      !/\.(mp4|m4v|mov|webm|mkv|avi|mp3|wav|ogg|m4a|aac|flac|opus|png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)) {
    return 'Hãy chọn tệp ảnh, video hoặc âm thanh.'
  }
}

const pending = new Map<string, File>()

export function createMediaUrl(file: File): string {
  const url = URL.createObjectURL(file)
  pending.set(url, file)
  return url
}

export function pendingFile(src: string) {
  return pending.get(src)
}

export function forgetPendingFile(src: string) {
  pending.delete(src)
}

export type PendingFiles = Record<string, Blob>

export function collectPendingFiles(project: Project): PendingFiles {
  const files: PendingFiles = {}
  for (const asset of project.media) {
    if (!asset.src?.startsWith('blob:')) continue
    const file = pending.get(asset.src)
    if (file) files[asset.src] = file
  }
  return files
}

// Files are structured-cloned into the same IndexedDB record as their draft.
// The next synchronized save replaces the record and releases the temporary copies.
export function restoreDraftMedia(project: Project, files: PendingFiles = {}): Project {
  for (const asset of project.media) {
    const src = asset.src
    if (!src?.startsWith('blob:')) {
      if (asset.kind === 'image' && asset.thumbnail?.startsWith('blob:')) asset.thumbnail = src
      continue
    }
    const blob = files[src]
    if (!blob) {
      asset.status = 'error'
      asset.uploadStatus = 'error'
      asset.errorMessage = 'Thiếu tệp gốc. Hãy liên kết lại.'
      continue
    }
    const file = new File([blob], asset.name, { type: blob.type })
    const url = createMediaUrl(file)
    asset.status = 'ready'
    asset.duration = asset.duration || 5
    project = syncMediaAssetMetadata(project, asset.id, {
      oldSrc: src, newSrc: url, uploadStatus: 'local-only', uploadProgress: 0, storedLocally: false,
    })
  }
  return project
}

export function updateAsset(project: Project, id: string, src: string, patch: Partial<MediaAsset>): Project {
  if (!project.media.some(m => m.id === id && m.src === src)) return project
  return { ...project, media: project.media.map(m => m.id === id ? { ...m, ...patch } : m) }
}

// Bound parallel file transfers independently of the per-file chunk worker pool.
export function createTaskQueue(limit: number) {
  const waiting: Array<() => void> = []
  let active = 0
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= limit) await new Promise<void>(resolve => waiting.push(resolve))
    else active++
    try {
      return await task()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else active--
    }
  }
}
