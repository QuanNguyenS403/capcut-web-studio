import {
  DEFAULT_UI_PREFS,
  type MediaAsset,
  type Project,
  type UiPreferences,
} from '../types/editor'
import { migrateProjectToV2 } from './projectUtils'

const IDB_NAME = 'capcut_local_studio'
const IDB_STORE = 'projects'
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
    const req = indexedDB.open(IDB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' })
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
