import {
  DEFAULT_UI_PREFS,
  type MediaAsset,
  type Project,
  type UiPreferences,
} from '../types/editor'
import { migrateProjectToV2 } from './projectUtils'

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
  cachedWorkspaceId = 'ws-local-session-01'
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
  const expected = options.expectedRevision ?? project.revision ?? 0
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

  // Save safe local recovery snapshot first
  saveRecoverySnapshot(stamped)

  // 1. Browser-local IndexedDB (capcut_local_studio)
  try {
    const db = await openIdb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).put({ ...stamped, _workspaceId: getWorkspaceId() })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    savedIdb = true
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'Lỗi ghi IndexedDB'
  }

  // 2. Sync to isolated server workspace
  try {
    const res = await apiFetch(`${API_BASE}/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(stamped),
    })
    if (res.ok) {
      savedServer = true
    } else {
      lastError = `Lỗi máy chủ (${res.status})`
    }
  } catch {
    // Offline or server unavailable
  }

  if (savedIdb || savedServer) {
    markTabRevision(project.id, nextRevision)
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

export async function loadProjectsLocally(): Promise<Project[]> {
  let serverProjects: Project[] = []
  try {
    const res = await apiFetch(`${API_BASE}/projects`)
    if (res.ok) {
      const data = await res.json()
      if (Array.isArray(data.projects)) {
        for (const raw of data.projects) {
          try {
            serverProjects.push(migrateProjectToV2(raw).project)
          } catch {
            // Skip corrupt record safely
          }
        }
      }
    }
  } catch {
    // ignore if server offline
  }
  if (serverProjects.length > 0) {
    for (const p of serverProjects) {
      if (p.revision) markTabRevision(p.id, p.revision)
    }
    return serverProjects
  }

  try {
    const wsId = getWorkspaceId()
    const db = await openIdb()
    return await new Promise<Project[]>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly')
      const req = tx.objectStore(IDB_STORE).getAll()
      req.onsuccess = () => {
        const all = (req.result || []) as Array<Project & { _workspaceId?: string }>
        const filtered = all.filter((p) => !p._workspaceId || p._workspaceId === wsId)
        const migrated: Project[] = []
        for (const raw of filtered) {
          try {
            const m = migrateProjectToV2(raw).project
            if (m.revision) markTabRevision(m.id, m.revision)
            migrated.push(m)
          } catch {
            // Skip corrupt record safely
          }
        }
        resolve(migrated.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))))
      }
      req.onerror = () => reject(req.error)
    })
  } catch {
    return []
  }
}

export async function deleteProjectLocally(id: string): Promise<void> {
  try {
    const db = await openIdb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).delete(id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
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

const MEDIA_UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024
const DEFAULT_UPLOAD_TIMEOUT_MS = 45_000
const localMediaBlobAliases = new Map<string, string>()

export function registerLocalMediaBlobUrl(remoteUrl: string, localBlobUrl: string): void {
  if (!remoteUrl || !localBlobUrl || remoteUrl === localBlobUrl) return
  localMediaBlobAliases.set(remoteUrl, localBlobUrl)
}

export function resolveFastMediaSrc(src: string): string {
  if (!src) return src
  return localMediaBlobAliases.get(src) || src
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
      tx.onerror = () => reject(tx.error)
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
      req.onsuccess = () => resolve((req.result as T) || null)
      req.onerror = () => reject(req.error)
    })
  } catch {
    return null
  }
}

export function clearLocalMediaBlobAliases(): void {
  localMediaBlobAliases.clear()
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
      reject(new Error('Network error during upload'))
    }
    xhr.ontimeout = () => {
      cleanup()
      reject(new Error(`Upload timed out after ${timeoutMs}ms`))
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
  maxAttempts = 2
): Promise<{ status: number; ok: boolean; json: () => Promise<unknown>; text: () => Promise<string> }> {
  let lastErr: unknown = null
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await xhrPostBinary(url, chunk, headers, onProgress, timeoutMs)
      if (resp.ok || (resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429)) {
        return resp
      }
      lastErr = new Error(`HTTP ${resp.status}`)
    } catch (err) {
      lastErr = err
    }
    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, 400 * attempt))
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upload failed')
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
  } = {}
): Promise<{ url: string; storedLocally: boolean; mediaMeta?: UploadedMediaMeta; error?: string }> {
  const chunkSize = options.chunkSizeBytes ?? MEDIA_UPLOAD_CHUNK_BYTES
  const timeoutMs = options.timeoutMs ?? DEFAULT_UPLOAD_TIMEOUT_MS
  const mimeType = file.type || 'application/octet-stream'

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
    // Use chunked upload for files larger than chunkSize when running in a browser XHR environment
    if (file.size > chunkSize && typeof XMLHttpRequest !== 'undefined') {
      const totalChunks = Math.ceil(file.size / chunkSize)
      const uploadId = `up-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      let finalUrl = ''
      let finalMeta: UploadedMediaMeta | undefined

      for (let idx = 0; idx < totalChunks; idx++) {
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
            'X-Filename': file.name,
            'X-Mime-Type': mimeType,
          },
          (loaded) => {
            const pct = Math.min(99, Math.round(((start + loaded) / Math.max(1, file.size)) * 100))
            options.onProgress?.(pct)
          },
          timeoutMs
        )
        if (!resp.ok) {
          const msg = await resp.text().catch(() => `HTTP ${resp.status}`)
          return { url: options.localUrl || URL.createObjectURL(file), storedLocally: false, error: msg }
        }
        const data = (await resp.json()) as {
          complete?: boolean
          media?: { url?: string; duration?: number; width?: number; height?: number; hasAudio?: boolean }
        }
        if (data.media?.url) {
          finalUrl = data.media.url
          finalMeta = extractMeta(data.media)
        }
      }

      if (finalUrl) {
        if (options.localUrl) registerLocalMediaBlobUrl(finalUrl, options.localUrl)
        options.onProgress?.(100)
        return { url: finalUrl, storedLocally: true, mediaMeta: finalMeta }
      }
    }

    // Single-request upload (small files or fetch-only test environment)
    const headers: Record<string, string> = {
      'X-Filename': file.name,
      'X-Mime-Type': mimeType,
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
            timeoutMs
          )
        : await apiFetch(`${API_BASE}/media`, {
            method: 'POST',
            headers,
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
  } catch (err) {
    // Fallback to browser ObjectURL
    return {
      url: options.localUrl || URL.createObjectURL(file),
      storedLocally: false,
      error: err instanceof Error ? err.message : 'Upload failed',
    }
  }
  return { url: options.localUrl || URL.createObjectURL(file), storedLocally: false }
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
        storage: data.storage,
      }
    }
  } catch {
    // offline
  }
  return { online: false, ffmpegAvailable: false }
}
