import type { MediaAsset, Project } from '../types/editor'

const IDB_NAME = 'capcut_local_studio'
const IDB_STORE = 'projects'
const WORKSPACE_STORAGE_KEY = 'capcut_workspace_id'
const API_BASE = '/api'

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
    const req = indexedDB.open(IDB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function saveProjectLocally(project: Project): Promise<void> {
  const stamped = { ...project, updatedAt: new Date().toISOString() }
  // 1. Browser-local IndexedDB (capcut_local_studio)
  try {
    const db = await openIdb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).put({ ...stamped, _workspaceId: getWorkspaceId() })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    // Fallback in non-IDB test environments
  }

  // 2. Sync to isolated server workspace
  try {
    await apiFetch(`${API_BASE}/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(stamped),
    })
  } catch {
    // Offline fallback if server is unavailable
  }
}

export async function loadProjectsLocally(): Promise<Project[]> {
  let serverProjects: Project[] = []
  try {
    const res = await apiFetch(`${API_BASE}/projects`)
    if (res.ok) {
      const data = await res.json()
      if (Array.isArray(data.projects)) serverProjects = data.projects
    }
  } catch {
    // ignore if server offline
  }
  if (serverProjects.length > 0) return serverProjects

  try {
    const wsId = getWorkspaceId()
    const db = await openIdb()
    return await new Promise<Project[]>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly')
      const req = tx.objectStore(IDB_STORE).getAll()
      req.onsuccess = () => {
        const all = (req.result || []) as Array<Project & { _workspaceId?: string }>
        const filtered = all.filter((p) => !p._workspaceId || p._workspaceId === wsId)
        resolve(filtered.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))))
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

export async function uploadMediaLocally(file: File): Promise<{ url: string; storedLocally: boolean }> {
  try {
    const res = await apiFetch(`${API_BASE}/media`, {
      method: 'POST',
      headers: {
        'X-Filename': file.name,
        'X-Mime-Type': file.type || 'application/octet-stream',
      },
      body: file,
    })
    if (res.ok) {
      const data = await res.json()
      return { url: data.media.url, storedLocally: true }
    }
  } catch {
    // Fallback to browser ObjectURL
  }
  return { url: URL.createObjectURL(file), storedLocally: false }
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
}> {
  try {
    const res = await apiFetch(`${API_BASE}/health`)
    if (res.ok) {
      const data = await res.json()
      return { online: true, ffmpegAvailable: !!data.ffmpegAvailable, dataDir: data.dataDir }
    }
  } catch {
    // offline
  }
  return { online: false, ffmpegAvailable: false }
}
