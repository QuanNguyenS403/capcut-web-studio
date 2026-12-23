import {
  DEFAULT_UI_PREFS,
  type MediaAsset,
  type Project,
  type UiPreferences,
} from '../types/editor'
import { migrateProjectToV2 } from './projectUtils'
import { collectPendingFiles, createMediaUrl, filenameHeaders, restoreDraftMedia, type PendingFiles } from './mediaFiles'

const IDB_NAME = 'capcut_local_studio'
const IDB_VERSION = 2
const IDB_STORE = 'projects'
const IDB_STABILIZE_STORE = 'stabilize_cache'
const WORKSPACE_STORAGE_KEY = 'capcut_workspace_id'
const UI_PREFS_STORAGE_KEY = 'capcut_ui_prefs'
const RECOVERY_PREFIX = 'capcut_recovery_'
const TAB_REV_PREFIX = 'capcut_rev_'
const API_BASE = '/api'

export interface SaveProjectResult {
  ok: boolean
  storage: 'server' | 'local' | 'both' | 'none'
  revision: number
  conflict?: boolean
  error?: string
}

export function loadUiPreferences(): UiPreferences {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(UI_PREFS_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        return {
          uiMode: parsed.uiMode === 'legacy' ? 'legacy' : 'capcut-vn',
          theme: parsed.theme === 'dark' ? 'dark' : 'light',
          language: parsed.language === 'en' ? 'en' : 'vi',
          sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
        }
      }
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_UI_PREFS }
}

export function saveUiPreferences(prefs: UiPreferences): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs))
    }
  } catch {
    // ignore
  }
}

export function saveRecoverySnapshot(project: Project): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const payload = JSON.stringify({
        savedAt: new Date().toISOString(),
        project,
      })
      if (payload.length < 450_000) {
        window.localStorage.setItem(`${RECOVERY_PREFIX}${project.id}`, payload)
      }
    }
  } catch {
    // ignore quota errors for recovery cache
  }
}

export function loadRecoverySnapshot(projectId: string): Project | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(`${RECOVERY_PREFIX}${projectId}`)
      if (!raw) return null
      const parsed = JSON.parse(raw)
      if (parsed?.project) return migrateProjectToV2(parsed.project).project
    }
  } catch {
    // ignore
  }
  return null
}

export function getKnownTabRevision(projectId: string): number {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(`${TAB_REV_PREFIX}${projectId}`)
      const n = Number(raw)
      return Number.isFinite(n) && n > 0 ? n : 0
    }
  } catch {
    // ignore
  }
  return 0
}

export function markTabRevision(projectId: string, revision: number): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(`${TAB_REV_PREFIX}${projectId}`, String(revision))
    }
  } catch {
    // ignore
  }
}

let cachedWorkspaceId: string | null = null

export function getWorkspaceId(): string {
  if (cachedWorkspaceId) return cachedWorkspaceId
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = window.localStorage.getItem(WORKSPACE_STORAGE_KEY)
      if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
        cachedWorkspaceId = existing
        return existing
      }
      const generated =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `ws-${crypto.randomUUID()}`
          : `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
      window.localStorage.setItem(WORKSPACE_STORAGE_KEY, generated)
      cachedWorkspaceId = generated
      return generated
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
  // Restricted storage still needs an isolated workspace per page session.
  cachedWorkspaceId = 'ws-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
  return cachedWorkspaceId
}

export function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {})
  if (!headers.has('X-Workspace-Id')) {
    headers.set('X-Workspace-Id', getWorkspaceId())
  }
  return fetch(input, { ...init, headers })
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const timer = setTimeout(() => reject(new Error('IndexedDB timeout')), 1500)
    const req = indexedDB.open(IDB_NAME, IDB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(IDB_STABILIZE_STORE)) {
        db.createObjectStore(IDB_STABILIZE_STORE, { keyPath: 'key' })
      }
    }
    req.onsuccess = () => {
      clearTimeout(timer)
      req.result.onversionchange = () => req.result.close()
      resolve(req.result)
    }
    req.onerror = () => {
      clearTimeout(timer)
      reject(req.error)
    }
    req.onblocked = () => {
      clearTimeout(timer)
      reject(new Error('IndexedDB blocked'))
    }
  })
}

export async function saveProjectLocally(
  project: Project,
  options: { expectedRevision?: number; forceOverwrite?: boolean } = {}
): Promise<SaveProjectResult> {
  const knownRev = getKnownTabRevision(project.id)
  const expected = Math.max(options.expectedRevision ?? 0, project.revision ?? 0)
  if (!options.forceOverwrite && knownRev > 0 && expected > 0 && knownRev > expected) {
    return {
      ok: false,
      storage: 'none',
      revision: knownRev,
      conflict: true,
      error: 'Phát hiện tab khác đã lưu phiên bản mới hơn của dự án này.',
    }
  }

  const nextRevision = Math.max(knownRev, expected) + 1
  const stamped: Project = {
    ...project,
    revision: nextRevision,
    updatedAt: new Date().toISOString(),
  }

  let savedIdb = false
  let savedServer = false
  let lastError: string | undefined

  const files = collectPendingFiles(stamped)
  const temporary = stamped.media.filter(m => m.src?.startsWith('blob:'))
  const needsFiles = temporary.length > 0
  if (!needsFiles) saveRecoverySnapshot(stamped)

  // 1. Browser-local IndexedDB (capcut_local_studio)
  try {
    if (temporary.some(m => !files[m.src])) throw new Error('Cần liên kết lại tệp gốc trước khi lưu.')
    const db = await openIdb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).put({ ...stamped, _workspaceId: getWorkspaceId(), _files: files, _pending: true })
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      tx.onerror = () => reject(tx.error)
      db.close()
    })
    savedIdb = true
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'Lỗi ghi IndexedDB'
  }

  // A blob URL cannot be opened from another tab or after a reload.
  if (!needsFiles) {
    try {
      const res = await apiFetch(`${API_BASE}/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stamped),
        signal: AbortSignal.timeout(30_000),
      })
      if (res.ok) {
        savedServer = true
        if (savedIdb) {
          const db = await openIdb()
          const tx = db.transaction(IDB_STORE, 'readwrite')
          const store = tx.objectStore(IDB_STORE)
          const read = store.get(stamped.id)
          db.close()
          read.onsuccess = () => {
            if (read.result?.revision === nextRevision && read.result.updatedAt === stamped.updatedAt) {
              store.put({ ...read.result, _pending: false })
            }
          }
        }
      } else if (res.status === 409) {
        const conflict = await res.json()
        const revision = Number(conflict.revision) || nextRevision
        markTabRevision(project.id, Math.max(revision, getKnownTabRevision(project.id)))
        return { ok: false, conflict: true, revision, storage: savedIdb ? 'local' : 'none',
          error: 'Máy chủ đã có bản lưu mới hơn. Kiểm tra trước khi ghi đè.' }
      } else {
        lastError = `Lỗi máy chủ (${res.status})`
      }
    } catch {
      // Offline or server unavailable
    }
  }

  if (savedIdb || savedServer) {
    markTabRevision(project.id, Math.max(nextRevision, getKnownTabRevision(project.id)))
  }

  const storage: SaveProjectResult['storage'] =
    savedIdb && savedServer ? 'both' : savedServer ? 'server' : savedIdb ? 'local' : 'none'

  return {
    ok: savedIdb || savedServer,
    storage,
    revision: nextRevision,
    error: savedIdb || savedServer ? undefined : lastError || 'Không thể lưu dự án vào thiết bị hoặc máy chủ',
  }
}

type LocalDraft = Project & { _workspaceId?: string; _files?: PendingFiles; _pending?: boolean }

async function readLocalDrafts(): Promise<LocalDraft[]> {
  const db = await openIdb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly')
    const req = tx.objectStore(IDB_STORE).getAll()
    db.close()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function loadProjectsLocally(): Promise<Project[]> {
  const local = readLocalDrafts().catch(() => [])
  const projects = new Map<string, Project>()
  let online = false
  try {
    const res = await apiFetch(`${API_BASE}/projects`, { signal: AbortSignal.timeout(15_000) })
    if (res.ok) {
      const data = await res.json()
      if (Array.isArray(data.projects)) {
        online = true
        for (const raw of data.projects) {
          try {
            const p = restoreDraftMedia(migrateProjectToV2(raw).project)
            projects.set(p.id, p)
          } catch { /* isolate corrupt records */ }
        }
      }
    }
  } catch { /* offline */ }
  for (const raw of await local) {
    if (raw._workspaceId && raw._workspaceId !== getWorkspaceId()) continue
    const remote = projects.get(raw.id)
    if (remote && (remote.revision ?? 0) >= (raw.revision ?? 0)) continue
    if (online && !remote && raw._pending === false) continue
    try {
      const draft = restoreDraftMedia(migrateProjectToV2(raw).project, raw._files)
      projects.set(draft.id, draft)
    } catch { /* isolate corrupt records */ }
  }
  for (const p of projects.values()) {
    if (p.revision && p.revision > getKnownTabRevision(p.id)) markTabRevision(p.id, p.revision)
  }
  return [...projects.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function deleteProjectLocally(id: string): Promise<void> {
  try {
    window.localStorage.removeItem(RECOVERY_PREFIX + id)
    window.localStorage.removeItem(TAB_REV_PREFIX + id)
  } catch { /* storage restricted */ }
  try {
    const db = await openIdb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).delete(id)
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      tx.onerror = () => reject(tx.error)
      db.close()
    })
  } catch {
    // ignore
  }
  try {
    await apiFetch(`${API_BASE}/projects/${encodeURIComponent(id)}`, { method: 'DELETE' })
  } catch {
    // ignore
  }
}

const MEDIA_UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024
const MEDIA_UPLOAD_CONCURRENCY = 4
const DEFAULT_UPLOAD_TIMEOUT_MS = 45_000
const localMediaBlobAliases = new Map<string, string>()
const remoteMediaUrlAliases = new Map<string, string>()

export function registerLocalMediaBlobUrl(remoteUrl: string, localBlobUrl: string): void {
  if (!remoteUrl || !localBlobUrl || remoteUrl === localBlobUrl) return
  localMediaBlobAliases.set(remoteUrl, localBlobUrl)
  remoteMediaUrlAliases.set(localBlobUrl, remoteUrl)
}

export function resolveFastMediaSrc(src: string): string {
  if (!src) return src
  return localMediaBlobAliases.get(src) || src
}

export function resolveServerMediaUrl(src: string): string {
  if (!src) return src
  if (src.startsWith('/api/media/')) return src
  return remoteMediaUrlAliases.get(src) || src
}

export function getCanonicalMediaKey(clip: { mediaId?: string; src?: string }): string {
  if (clip.mediaId) return `media:${clip.mediaId}`
  return `src:${resolveFastMediaSrc(clip.src || '')}`
}

export async function saveIdbCacheEntry<T extends { key: string }>(entry: T): Promise<void> {
  try {
    const db = await openIdb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STABILIZE_STORE, 'readwrite')
      tx.objectStore(IDB_STABILIZE_STORE).put(entry)
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      tx.onerror = () => reject(tx.error)
      db.close()
    })
  } catch {
    // ignore in headless / restricted environments
  }
}

export async function loadIdbCacheEntry<T>(key: string): Promise<T | null> {
  try {
    const db = await openIdb()
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STABILIZE_STORE, 'readonly')
      const req = tx.objectStore(IDB_STABILIZE_STORE).get(key)
      db.close()
      req.onsuccess = () => resolve((req.result as T) || null)
      req.onerror = () => reject(req.error)
    })
  } catch {
    return null
  }
}

export function clearLocalMediaBlobAliases(): void {
  localMediaBlobAliases.clear()
  remoteMediaUrlAliases.clear()
}

export async function xhrPostBinary(
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onProgress?: (loaded: number, total: number) => void,
  timeoutMs = DEFAULT_UPLOAD_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<{ status: number; ok: boolean; json: () => Promise<unknown>; text: () => Promise<string> }> {
  const wsId = getWorkspaceId()
  if (typeof XMLHttpRequest === 'undefined') {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'X-Workspace-Id': wsId, ...headers },
      signal,
      body,
    })
    onProgress?.(body.size, body.size)
    return {
      status: res.status,
      ok: res.ok,
      json: () => res.json(),
      text: () => res.text(),
    }
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url, true)
    xhr.timeout = timeoutMs
    xhr.setRequestHeader('X-Workspace-Id', wsId)
    for (const [k, v] of Object.entries(headers)) {
      if (v) xhr.setRequestHeader(k, v)
    }

    const onAbort = () => {
      try { xhr.abort() } catch {}
    }
    if (signal) {
      if (signal.aborted) {
        reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }

    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort)
    }

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (ev) => {
        const total = ev.lengthComputable && ev.total > 0 ? ev.total : body.size
        onProgress(Math.min(ev.loaded, total), total)
      }
    }

    xhr.onload = () => {
      cleanup()
      const responseText = xhr.responseText || ''
      resolve({
        status: xhr.status,
        ok: xhr.status >= 200 && xhr.status < 300,
        json: async () => JSON.parse(responseText || '{}'),
        text: async () => responseText,
      })
    }
    xhr.onerror = () => {
      cleanup()
      reject(new Error('Mất kết nối khi tải tệp'))
    }
    xhr.ontimeout = () => {
      cleanup()
      reject(new Error(`Tải tệp quá hạn sau ${timeoutMs / 1000} giây`))
    }
    xhr.onabort = () => {
      cleanup()
      reject(Object.assign(new Error('Upload aborted'), { name: 'AbortError' }))
    }
    xhr.send(body)
  })
}

async function postChunkWithRetry(
  url: string,
  chunk: Blob,
  headers: Record<string, string>,
  onProgress?: (loaded: number, total: number) => void,
  timeoutMs = DEFAULT_UPLOAD_TIMEOUT_MS,
  maxAttempts = 2,
  signal?: AbortSignal
): Promise<{ status: number; ok: boolean; json: () => Promise<unknown>; text: () => Promise<string> }> {
  let lastErr: unknown = null
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) {
      throw Object.assign(new Error('Upload aborted'), { name: 'AbortError' })
    }
    try {
      const resp = await xhrPostBinary(url, chunk, headers, onProgress, timeoutMs, signal)
      if (resp.ok || resp.status === 0 || (resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429)) {
        return resp
      }
      lastErr = new Error(`HTTP ${resp.status}`)
    } catch (err) {
      lastErr = err
      if ((err as { name?: string })?.name === 'AbortError' || signal?.aborted) {
        throw err
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw err
      }
    }
    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, 250 * attempt))
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upload failed')
}

function uploadError(status: number) {
  if (status === 413) return 'Tệp vượt giới hạn dung lượng máy chủ.'
  if (status === 429) return 'Quá nhiều lượt tải. Vui lòng thử lại sau.'
  return `Không thể đồng bộ tệp (HTTP ${status}).`
}

export interface UploadedMediaMeta {
  duration?: number
  width?: number
  height?: number
  hasAudio?: boolean
}

export async function uploadMediaWithProgress(
  file: File,
  options: {
    onProgress?: (percent: number) => void
    chunkSizeBytes?: number
    timeoutMs?: number
    localUrl?: string
    concurrency?: number
    verifiedMeta?: UploadedMediaMeta
    signal?: AbortSignal
  } = {}
): Promise<{ url: string; storedLocally: boolean; mediaMeta?: UploadedMediaMeta; error?: string }> {
  const chunkSize = Math.max(1, options.chunkSizeBytes ?? MEDIA_UPLOAD_CHUNK_BYTES)
  const timeoutMs = options.timeoutMs ?? 120_000
  const mimeType = file.type || 'application/octet-stream'

  const verifiedHeaders: Record<string, string> = {}
  if (
    options.verifiedMeta?.duration &&
    Number.isFinite(options.verifiedMeta.duration) &&
    options.verifiedMeta.duration > 0
  ) {
    verifiedHeaders['X-Media-Verified'] = '1'
    verifiedHeaders['X-Media-Duration'] = String(Number(options.verifiedMeta.duration.toFixed(3)))
    if (options.verifiedMeta.width && options.verifiedMeta.width > 0) {
      verifiedHeaders['X-Media-Width'] = String(Math.round(options.verifiedMeta.width))
    }
    if (options.verifiedMeta.height && options.verifiedMeta.height > 0) {
      verifiedHeaders['X-Media-Height'] = String(Math.round(options.verifiedMeta.height))
    }
  }

  const extractMeta = (media?: { duration?: unknown; width?: unknown; height?: unknown; hasAudio?: unknown }): UploadedMediaMeta | undefined => {
    if (!media) return undefined
    const meta: UploadedMediaMeta = {}
    if (typeof media.duration === 'number' && Number.isFinite(media.duration) && media.duration > 0) {
      meta.duration = Number(media.duration.toFixed(2))
    }
    if (typeof media.width === 'number' && media.width > 0) meta.width = media.width
    if (typeof media.height === 'number' && media.height > 0) meta.height = media.height
    if (typeof media.hasAudio === 'boolean') meta.hasAudio = media.hasAudio
    return Object.keys(meta).length > 0 ? meta : undefined
  }

  try {
    // Use parallel chunked upload for large files
    if (file.size > chunkSize && typeof XMLHttpRequest !== 'undefined') {
      const totalChunks = Math.ceil(file.size / chunkSize)
      if (totalChunks > 1024) throw new Error('Tệp có quá nhiều phần để đồng bộ.')
      const concurrency = Math.max(1, Math.min(options.concurrency ?? MEDIA_UPLOAD_CONCURRENCY, totalChunks))
      const uploadId = `up-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      const chunkLoaded = new Float64Array(totalChunks)
      const poolController = new AbortController()
      const externalAbort = () => poolController.abort()
      if (options.signal) {
        if (options.signal.aborted) poolController.abort()
        else options.signal.addEventListener('abort', externalAbort, { once: true })
      }

      let nextIndex = 0
      let finalUrl = ''
      let finalMeta: UploadedMediaMeta | undefined
      let failedError: string | undefined

      const reportAggregateProgress = () => {
        if (!options.onProgress) return
        let loadedSum = 0
        for (let i = 0; i < totalChunks; i++) loadedSum += chunkLoaded[i]
        const pct = Math.min(99, Math.round((loadedSum / Math.max(1, file.size)) * 100))
        options.onProgress(pct)
      }

      const runWorker = async () => {
        while (!poolController.signal.aborted) {
          const idx = nextIndex++
          if (idx >= totalChunks) return
          const start = idx * chunkSize
          const end = Math.min(file.size, start + chunkSize)
          const slice = file.slice(start, end)
          const resp = await postChunkWithRetry(
            `${API_BASE}/media/chunk`,
            slice,
            {
              'X-Upload-Id': uploadId,
              'X-Chunk-Index': String(idx),
              'X-Total-Chunks': String(totalChunks),
              ...filenameHeaders(file.name),
              'X-Mime-Type': mimeType,
              ...verifiedHeaders,
            },
            (loaded) => {
              chunkLoaded[idx] = Math.min(slice.size, loaded)
              reportAggregateProgress()
            },
            timeoutMs,
            2,
            poolController.signal
          )
          if (!resp.ok) {
            failedError = uploadError(resp.status)
            poolController.abort()
            return
          }
          chunkLoaded[idx] = slice.size
          reportAggregateProgress()
          const data = (await resp.json()) as {
            complete?: boolean
            media?: { url?: string; duration?: number; width?: number; height?: number; hasAudio?: boolean }
          }
          if (data.media?.url) {
            finalUrl = data.media.url
            finalMeta = extractMeta(data.media)
          }
        }
      }

      try {
        await Promise.all(Array.from({ length: concurrency }, () => runWorker()))
      } catch (err) {
        poolController.abort()
        if (!failedError) throw err
      } finally {
        if (options.signal) options.signal.removeEventListener('abort', externalAbort)
      }

      if (failedError) {
        return { url: options.localUrl || createMediaUrl(file), storedLocally: false, error: failedError }
      }

      if (finalUrl) {
        if (options.localUrl) registerLocalMediaBlobUrl(finalUrl, options.localUrl)
        options.onProgress?.(100)
        return { url: finalUrl, storedLocally: true, mediaMeta: finalMeta }
      }
      throw new Error('Máy chủ chưa xác nhận đủ các phần của tệp. Hãy thử lại.')
    }

    // Single-request upload (small files or fetch-only test environment)
    const headers: Record<string, string> = {
      ...filenameHeaders(file.name),
      'X-Mime-Type': mimeType,
      ...verifiedHeaders,
    }
    const resp =
      typeof XMLHttpRequest !== 'undefined'
        ? await postChunkWithRetry(
            `${API_BASE}/media`,
            file,
            headers,
            (loaded, total) => {
              const pct = Math.min(99, Math.round((loaded / Math.max(1, total)) * 100))
              options.onProgress?.(pct)
            },
            timeoutMs,
            2,
            options.signal
          )
        : await apiFetch(`${API_BASE}/media`, {
            method: 'POST',
            headers,
            signal: options.signal,
            body: file,
          })

    if (resp.ok) {
      const data = (await resp.json()) as {
        media?: { url?: string; duration?: number; width?: number; height?: number; hasAudio?: boolean }
      }
      const url = data.media?.url
      if (url) {
        if (options.localUrl) registerLocalMediaBlobUrl(url, options.localUrl)
        options.onProgress?.(100)
        return { url, storedLocally: true, mediaMeta: extractMeta(data.media) }
      }
    }
    if (!resp.ok) throw new Error(uploadError(resp.status))
    throw new Error('Máy chủ chưa trả về liên kết tệp.')
  } catch (err) {
    // Fallback to browser ObjectURL
    return {
      url: options.localUrl || createMediaUrl(file),
      storedLocally: false,
      error: err instanceof Error ? err.message : 'Upload failed',
    }
  }
}

export async function uploadMediaLocally(file: File): Promise<{ url: string; storedLocally: boolean }> {
  const result = await uploadMediaWithProgress(file)
  return { url: result.url, storedLocally: result.storedLocally }
}

export async function requestServerTts(
  text: string,
  rate = 0
): Promise<{ asset: MediaAsset; duration: number; waveform: number[]; engine: string } | null> {
  try {
    const res = await apiFetch(`${API_BASE}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, rate }),
    })
    if (!res.ok) return null
    const data = await res.json()
    const asset: MediaAsset = {
      id: data.media?.id || `tts-${Date.now()}`,
      name: data.media?.originalName || `TTS: ${text.slice(0, 22)}`,
      kind: 'audio',
      src: data.url,
      duration: Number(data.duration) || 2,
      waveform: Array.isArray(data.waveform) ? data.waveform : undefined,
      storedLocally: true,
      createdAt: new Date().toISOString(),
    }
    return {
      asset,
      duration: asset.duration,
      waveform: asset.waveform || [],
      engine: data.engine || 'server',
    }
  } catch {
    return null
  }
}

export async function checkServerHealth(): Promise<{
  online: boolean
  ffmpegAvailable: boolean
  maxUploadMb?: number
  dataDir?: string
  storage?: { metadata: string; objects: string; persistent: boolean }
}> {
  try {
    const res = await apiFetch(`${API_BASE}/health`)
    if (res.ok) {
      const data = await res.json()
      return {
        online: true,
        ffmpegAvailable: !!data.ffmpegAvailable,
        dataDir: data.dataDir,
        maxUploadMb: Number(data.maxUploadMb) || undefined,
        storage: data.storage,
      }
    }
  } catch {
    // offline
  }
  return { online: false, ffmpegAvailable: false }
}

export interface ServerVidstabMotionPayload {
  width: number
  height: number
  aspect: number
  fps: number
  times: number[]
  relX: number[]
  relY: number[]
  relA: number[]
  confidence: number[]
  source: 'ffmpeg-vidstab'
}

export async function requestServerStabilizeAnalysis(
  src: string,
  signal?: AbortSignal
): Promise<ServerVidstabMotionPayload | null> {
  const serverSrc = resolveServerMediaUrl(src)
  if (!serverSrc || !serverSrc.startsWith('/api/media/')) return null
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) return null
  try {
    const res = await apiFetch(`${API_BASE}/stabilize/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ src: serverSrc }),
    })
    if (!res.ok) return null
    const data = (await res.json()) as { supported?: boolean; motion?: ServerVidstabMotionPayload }
    if (!data?.supported || !data.motion || !Array.isArray(data.motion.times) || data.motion.times.length < 2) {
      return null
    }
    return data.motion
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') throw err
    return null
  }
}
