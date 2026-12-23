import React, { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Crown,
  Download,
  FileJson,
  FolderOpen,
  Hand,
  HardDrive,
  Home,
  Keyboard,
  Loader2,
  Menu,
  Moon,
  MoreHorizontal,
  MousePointer2,
  Plus,
  Redo2,
  RefreshCw,
  Scissors,
  Settings2,
  Sparkles,
  Sun,
  Undo2,
  Upload,
} from 'lucide-react'
import type { Project, UiPreferences } from '../../types/editor'
import { getCommandTooltip } from '../../engine/commands'
import { getWorkspaceId } from '../../engine/db'

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'error' | 'conflict'
export type CanvasZoomMode = 'fit' | '50%' | '100%' | '150%' | '200%'

interface TopBarProps {
  project: Project
  uiPrefs: UiPreferences
  canUndo: boolean
  canRedo: boolean
  hasSelection: boolean
  snapEnabled: boolean
  magnetEnabled: boolean
  showSafeZones: boolean
  serverOnline: boolean
  ffmpegAvailable: boolean
  savedAtLabel: string
  saveStatus?: SaveStatus
  saveStorage?: 'server' | 'local' | 'both' | 'none'
  saveError?: string | null
  canvasTool?: 'select' | 'hand'
  canvasZoom?: CanvasZoomMode
  onRetrySave?: () => void
  onChangeCanvasTool?: (tool: 'select' | 'hand') => void
  onChangeCanvasZoom?: (zoom: CanvasZoomMode) => void
  onUpdateUiPrefs?: (patch: Partial<UiPreferences>) => void
  onRename: (name: string) => void
  onOpenHome: () => void
  onNewProject: () => void
  onLoadDemoProject?: () => void
  onImportFiles: (files: FileList) => void
  onImportCapCutDraft: (file: File) => void
  onImportProjectBundle: (file: File) => void
  onExportProjectBundle: () => void
  onUndo: () => void
  onRedo: () => void
  onSplitClip: () => void
  onDuplicateClip: () => void
  onDeleteClip: () => void
  onToggleSafeZones: () => void
  onToggleSnap: () => void
  onToggleMagnet: () => void
  onOpenExport: () => void
  onOpenProjects: () => void
  onOpenShortcuts: () => void
  onOpenDiagnostics?: () => void
  onOpenFixtures?: () => void
}

export const TopBar: React.FC<TopBarProps> = ({
  project,
  uiPrefs,
  canUndo,
  canRedo,
  hasSelection,
  snapEnabled,
  magnetEnabled,
  showSafeZones,
  serverOnline,
  ffmpegAvailable,
  savedAtLabel,
  saveStatus = 'saved',
  saveStorage = 'local',
  saveError,
  canvasTool = 'select',
  canvasZoom = 'fit',
  onRetrySave,
  onChangeCanvasTool,
  onChangeCanvasZoom,
  onUpdateUiPrefs,
  onRename,
  onOpenHome,
  onNewProject,
  onLoadDemoProject,
  onImportFiles,
  onImportCapCutDraft,
  onImportProjectBundle,
  onExportProjectBundle,
  onUndo,
  onRedo,
  onSplitClip,
  onDuplicateClip,
  onDeleteClip,
  onToggleSafeZones,
  onToggleSnap,
  onToggleMagnet,
  onOpenExport,
  onOpenProjects,
  onOpenShortcuts,
  onOpenDiagnostics,
  onOpenFixtures,
}) => {
  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState(project.name)
  const [menuOpen, setMenuOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLDivElement>(null)
  const mediaInputRef = useRef<HTMLInputElement>(null)
  const draftInputRef = useRef<HTMLInputElement>(null)
  const bundleInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const handleOutside = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false)
      }
    }
    if (menuOpen || moreOpen) window.addEventListener('pointerdown', handleOutside)
    return () => window.removeEventListener('pointerdown', handleOutside)
  }, [menuOpen, moreOpen])

  const commitName = () => {
    setEditingName(false)
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== project.name) onRename(trimmed)
    else setDraftName(project.name)
  }

  const wsShort = getWorkspaceId().slice(0, 12)
  const isLegacy = uiPrefs.uiMode === 'legacy'

  const hiddenInputs = (
    <>
      <input
        ref={mediaInputRef}
        type="file"
        multiple
        accept="video/*,audio/*,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) onImportFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        ref={draftInputRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onImportCapCutDraft(f)
          e.target.value = ''
        }}
      />
      <input
        ref={bundleInputRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onImportProjectBundle(f)
          e.target.value = ''
        }}
      />
    </>
  )

  if (isLegacy) {
    return (
      <header className="h-[44px] shrink-0 bg-[#18181c] border-b border-white/[0.08] px-2 sm:px-3 flex items-center justify-between gap-1.5 sm:gap-3 select-none relative z-30">
        {hiddenInputs}
        <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
          <div className="flex items-center gap-1 sm:gap-1.5 pr-0.5 sm:pr-1">
            <div className="w-6 h-6 rounded-md bg-gradient-to-br from-[#00C4CC] to-[#00E5FF] flex items-center justify-center text-[#111113] shrink-0">
              <Scissors className="w-3.5 h-3.5 stroke-[2.4]" />
            </div>
            <span className="font-bold text-xs sm:text-sm tracking-tight text-white">CapCut</span>
            <span className="hidden md:inline-flex text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#00C4CC]/15 text-[#00E5FF] border border-[#00C4CC]/30 items-center gap-1 whitespace-nowrap">
              <Crown className="w-2.5 h-2.5" /> PRO UNLOCKED
            </span>
          </div>

          <div ref={menuRef} className="relative">
            <button
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="Menu"
              className="cursor-pointer px-1.5 sm:px-2 py-1 rounded-md text-xs font-medium text-zinc-200 hover:text-white hover:bg-[#222227] border border-transparent hover:border-white/[0.08] flex items-center gap-1 transition-colors"
            >
              <Menu className="w-3.5 h-3.5 text-zinc-400" />
              <span>Menu</span>
              <ChevronDown className="w-3 h-3 text-zinc-500" />
            </button>
            {menuOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-64 rounded-xl bg-[#18181c] border border-white/15 shadow-2xl p-1.5 text-xs z-50">
                <button
                  onClick={() => { setMenuOpen(false); onUpdateUiPrefs?.({ uiMode: 'capcut-vn', theme: 'light', language: 'vi' }) }}
                  className="cursor-pointer w-full px-2.5 py-2 rounded-lg bg-[#00C4CC]/15 hover:bg-[#00C4CC]/25 text-left text-[#00E5FF] font-semibold flex items-center gap-2 mb-1"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Chuyển sang giao diện CapCut Web mới
                </button>
                <button onClick={() => { setMenuOpen(false); onNewProject() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2">
                  <Plus className="w-3.5 h-3.5 text-[#00E5FF]" /> New Project
                </button>
                <button onClick={() => { setMenuOpen(false); onOpenProjects() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2">
                  <FolderOpen className="w-3.5 h-3.5 text-zinc-400" /> Open Projects Manager
                </button>
                <button onClick={() => { setMenuOpen(false); mediaInputRef.current?.click() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2">
                  <Upload className="w-3.5 h-3.5 text-zinc-400" /> Import Media...
                </button>
                <button onClick={() => { setMenuOpen(false); draftInputRef.current?.click() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2">
                  <FileJson className="w-3.5 h-3.5 text-amber-400" /> Import CapCut draft_content.json
                </button>
                <button onClick={() => { setMenuOpen(false); bundleInputRef.current?.click() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2">
                  <FolderOpen className="w-3.5 h-3.5 text-emerald-400" /> Import Project Bundle (.json)
                </button>
                <button onClick={() => { setMenuOpen(false); onExportProjectBundle() }} className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2">
                  <Download className="w-3.5 h-3.5 text-[#00E5FF]" /> Export Project JSON
                </button>
              </div>
            )}
          </div>

          <button
            onClick={onOpenHome}
            aria-label="Home"
            className="cursor-pointer px-2 sm:px-2.5 py-1 rounded-md text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#222227] border border-white/[0.08] flex items-center gap-1.5"
          >
            <Home className="w-3.5 h-3.5 text-[#00E5FF]" />
            <span className="hidden sm:inline">Home</span>
          </button>
        </div>

        <div className="flex items-center gap-2.5 min-w-0">
          {editingName ? (
            <input
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitName()
                if (e.key === 'Escape') { setDraftName(project.name); setEditingName(false) }
              }}
              className="bg-[#111113] text-white text-xs font-medium px-2 py-1 rounded border border-[#00E5FF] outline-none w-36"
            />
          ) : (
            <button onClick={() => { setDraftName(project.name); setEditingName(true) }} className="cursor-pointer text-xs font-semibold text-zinc-100 truncate max-w-[180px] px-2 py-1 rounded hover:bg-[#222227]">
              {project.name}
            </button>
          )}
          <div className="hidden md:flex items-center gap-1 text-[11px] text-zinc-400">
            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
            <span>{savedAtLabel}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <span className="hidden lg:inline-block text-[11px] font-mono text-zinc-400 px-2 py-1 rounded bg-[#222227] border border-white/[0.06]">
            {project.width}×{project.height} · {project.fps}fps
          </span>
          <div className="hidden xl:flex items-center gap-1.5 px-2 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-300">
            <HardDrive className="w-3 h-3" />
            <span>{serverOnline ? (ffmpegAvailable ? 'FFmpeg Ready' : 'Workspace Synced') : 'Local IndexedDB'}</span>
          </div>
          <button
            onClick={onOpenShortcuts}
            aria-label="Keyboard Shortcuts"
            className="hidden sm:inline-flex cursor-pointer p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-[#222227] border border-white/[0.08]"
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onOpenExport}
            className="cursor-pointer px-3 py-1.5 rounded-md text-xs font-bold text-[#111113] bg-gradient-to-r from-[#00C4CC] to-[#00E5FF] flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export 4K
          </button>
        </div>
      </header>
    )
  }

  const storageText =
    saveStorage === 'both'
      ? 'Lưu trên thiết bị và máy chủ'
      : saveStorage === 'server'
        ? 'Lưu trên máy chủ'
        : 'Lưu tại thiết bị (IndexedDB)'

  return (
    <header
      style={{
        backgroundColor: 'var(--cc-topbar-bg)',
        borderColor: 'var(--cc-border)',
        color: 'var(--cc-text-primary)',
      }}
      className="h-[56px] shrink-0 backdrop-blur-md border-b px-2 sm:px-3 flex items-center justify-between gap-1 sm:gap-2 select-none relative z-30"
    >
      {hiddenInputs}

      {/* Left: Project Menu, Home & Save Status */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenHome}
          aria-label="Trang chủ"
          title="Về trang chủ dự án"
          style={{ borderColor: 'var(--cc-border)' }}
          className="cursor-pointer w-8 h-8 rounded-lg border flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
        >
          <Home className="w-4 h-4" />
        </button>

        {/* Project Name + Dropdown Menu */}
        <div ref={menuRef} className="relative flex items-center gap-1 min-w-0">
          {editingName ? (
            <input
              autoFocus
              aria-label="Tên dự án"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitName()
                if (e.key === 'Escape') {
                  setDraftName(project.name)
                  setEditingName(false)
                }
              }}
              style={{
                backgroundColor: 'var(--cc-surface)',
                color: 'var(--cc-text-primary)',
              }}
              className="text-xs font-semibold px-2 py-1 rounded-md border border-[#00C4CC] outline-none w-36 sm:w-48"
            />
          ) : (
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              onDoubleClick={() => {
                setDraftName(project.name)
                setEditingName(true)
              }}
              aria-label="Menu dự án"
              title="Nhấn để mở menu dự án, nháy đúp để đổi tên"
              className="cursor-pointer px-2 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 flex items-center gap-1 min-w-0 transition-colors"
            >
              <span className="text-[13px] font-semibold truncate max-w-[100px] sm:max-w-[200px]">
                {project.name}
              </span>
              <ChevronDown className="w-3.5 h-3.5 opacity-60 shrink-0" />
            </button>
          )}

          {menuOpen && (
            <div
              style={{
                backgroundColor: 'var(--cc-surface-elevated)',
                borderColor: 'var(--cc-border)',
                color: 'var(--cc-text-primary)',
              }}
              className="absolute left-0 top-full mt-1.5 w-72 max-w-[calc(100vw-24px)] rounded-xl border shadow-2xl p-1.5 text-xs z-50"
            >
              <div
                style={{ backgroundColor: 'var(--cc-surface-muted)' }}
                className="px-2.5 py-2 mb-1 rounded-lg flex items-center justify-between gap-2"
              >
                <span className="font-semibold text-[11px]">Web Studio · CapCut Web</span>
                <span className="text-[10px] font-mono opacity-75">
                  {project.width}×{project.height} · {project.fps}fps
                </span>
              </div>

              <button
                onClick={() => {
                  setMenuOpen(false)
                  setDraftName(project.name)
                  setEditingName(true)
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2"
              >
                <span>Đổi tên dự án</span>
              </button>
              <button
                onClick={() => {
                  setMenuOpen(false)
                  onNewProject()
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2"
              >
                <Plus className="w-3.5 h-3.5 text-[#00C4CC]" /> Dự án mới (trống)
              </button>
              {onLoadDemoProject && (
                <button
                  onClick={() => {
                    setMenuOpen(false)
                    onLoadDemoProject()
                  }}
                  className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#00C4CC]" /> Dùng thử dự án mẫu
                </button>
              )}
              {onOpenFixtures && (
                <button
                  onClick={() => {
                    setMenuOpen(false)
                    onOpenFixtures()
                  }}
                  className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2"
                >
                  <Settings2 className="w-3.5 h-3.5 opacity-70" /> Bộ mẫu kiểm thử (F0–F5)
                </button>
              )}
              <button
                onClick={() => {
                  setMenuOpen(false)
                  onOpenProjects()
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2"
              >
                <FolderOpen className="w-3.5 h-3.5 opacity-70" /> Quản lý dự án
              </button>

              <div className="my-1 border-t" style={{ borderColor: 'var(--cc-border)' }} />

              <button
                onClick={() => {
                  setMenuOpen(false)
                  mediaInputRef.current?.click()
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2"
              >
                <Upload className="w-3.5 h-3.5 opacity-70" /> Nhập phương tiện...
              </button>
              <button
                onClick={() => {
                  setMenuOpen(false)
                  draftInputRef.current?.click()
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2"
              >
                <FileJson className="w-3.5 h-3.5 text-amber-500" /> Nhập CapCut draft_content.json
              </button>
              <button
                onClick={() => {
                  setMenuOpen(false)
                  bundleInputRef.current?.click()
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2"
              >
                <FolderOpen className="w-3.5 h-3.5 text-emerald-500" /> Mở gói dự án (.json)
              </button>
              <button
                onClick={() => {
                  setMenuOpen(false)
                  onExportProjectBundle()
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2"
              >
                <Download className="w-3.5 h-3.5 text-[#00C4CC]" /> Lưu gói dự án (.json)
              </button>

              <div className="my-1 border-t" style={{ borderColor: 'var(--cc-border)' }} />

              <button
                onClick={() => {
                  setMenuOpen(false)
                  onUpdateUiPrefs?.({ theme: uiPrefs.theme === 'light' ? 'dark' : 'light' })
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  {uiPrefs.theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                  Chế độ {uiPrefs.theme === 'light' ? 'tối' : 'sáng'}
                </span>
                <span className="text-[10px] opacity-65">{uiPrefs.theme === 'light' ? 'Sáng' : 'Tối'}</span>
              </button>

              {onOpenDiagnostics && (
                <button
                  onClick={() => {
                    setMenuOpen(false)
                    onOpenDiagnostics()
                  }}
                  className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center justify-between"
                >
                  <span className="flex items-center gap-2">
                    <HardDrive className="w-3.5 h-3.5 opacity-70" /> Chẩn đoán & Khôi phục
                  </span>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                    {ffmpegAvailable ? 'FFmpeg sẵn sàng' : 'Trình duyệt'}
                  </span>
                </button>
              )}

              <button
                onClick={() => {
                  setMenuOpen(false)
                  onUpdateUiPrefs?.({ uiMode: 'legacy', theme: 'dark' })
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center justify-between text-[11px] opacity-80"
              >
                <span>Quay về giao diện cũ (Legacy)</span>
              </button>
            </div>
          )}
        </div>

        {/* Save Status Indicator */}
        <div
          className="hidden md:flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-md whitespace-nowrap"
          style={{ backgroundColor: 'var(--cc-surface-muted)', color: 'var(--cc-text-secondary)' }}
          title={`${storageText} · Không gian: ${wsShort}`}
        >
          {saveStatus === 'saving' && (
            <>
              <Loader2 className="w-3 h-3 animate-spin text-[#00C4CC]" />
              <span>Đang lưu...</span>
            </>
          )}
          {saveStatus === 'saved' && (
            <>
              <CheckCircle2 className="w-3 h-3 text-emerald-500" />
              <span>{saveStorage === 'local' ? 'Đã lưu trên thiết bị' : 'Đã lưu'}</span>
            </>
          )}
          {saveStatus === 'unsaved' && (
            <>
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              <span>Chưa lưu</span>
            </>
          )}
          {(saveStatus === 'error' || saveStatus === 'conflict') && (
            <>
              <AlertTriangle className="w-3 h-3 text-rose-500" />
              <span className="text-rose-600 dark:text-rose-400">
                {saveStatus === 'conflict' ? 'Xung đột phiên bản' : 'Lưu thất bại'}
              </span>
              {onRetrySave && (
                <button
                  type="button"
                  onClick={onRetrySave}
                  title={saveError || 'Thử lưu lại'}
                  className="cursor-pointer ml-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300 font-semibold hover:bg-rose-500/25 flex items-center gap-0.5"
                >
                  <RefreshCw className="w-2.5 h-2.5" /> {saveStatus === 'conflict' ? 'Ghi đè' : 'Thử lại'}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Center: Pointer/Hand Tool, Canvas Zoom, Undo/Redo */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        {onChangeCanvasTool && (
          <div
            style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
            className="hidden sm:flex items-center p-0.5 rounded-lg border"
          >
            <button
              type="button"
              onClick={() => onChangeCanvasTool('select')}
              title={getCommandTooltip('tool-select', 'vi')}
              aria-label="Công cụ Chọn"
              className={`cursor-pointer p-1.5 rounded-md transition-colors ${
                canvasTool === 'select'
                  ? 'bg-[#00C4CC]/15 text-[#00A8B0] font-semibold'
                  : 'opacity-70 hover:opacity-100'
              }`}
            >
              <MousePointer2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangeCanvasTool('hand')}
              title={getCommandTooltip('tool-hand', 'vi')}
              aria-label="Công cụ Bàn tay"
              className={`cursor-pointer p-1.5 rounded-md transition-colors ${
                canvasTool === 'hand'
                  ? 'bg-[#00C4CC]/15 text-[#00A8B0] font-semibold'
                  : 'opacity-70 hover:opacity-100'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {onChangeCanvasZoom && (
          <select
            aria-label="Phóng to khung xem"
            title="Thu phóng khung xem (không đổi độ phân giải xuất)"
            value={canvasZoom}
            onChange={(e) => onChangeCanvasZoom(e.target.value as CanvasZoomMode)}
            style={{
              backgroundColor: 'var(--cc-surface-muted)',
              borderColor: 'var(--cc-border)',
              color: 'var(--cc-text-primary)',
            }}
            className="hidden sm:block cursor-pointer text-[11px] font-medium px-2 py-1.5 rounded-lg border outline-none"
          >
            <option value="fit">Vừa khung</option>
            <option value="50%">50%</option>
            <option value="100%">100%</option>
            <option value="150%">150%</option>
            <option value="200%">200%</option>
          </select>
        )}

        <div className="flex items-center gap-0.5 ml-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title={getCommandTooltip('undo', 'vi')}
            aria-label="Hoàn tác"
            className="cursor-pointer disabled:opacity-30 p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title={getCommandTooltip('redo', 'vi')}
            aria-label="Làm lại"
            className="cursor-pointer disabled:opacity-30 p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Right: Black Export Button + Overflow Menu */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div ref={moreRef} className="relative">
          <button
            type="button"
            onClick={() => setMoreOpen((o) => !o)}
            aria-label="Tùy chọn thêm"
            title="Tùy chọn xem & thao tác"
            style={{ borderColor: 'var(--cc-border)' }}
            className="cursor-pointer p-1.5 rounded-lg border hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
          {moreOpen && (
            <div
              style={{
                backgroundColor: 'var(--cc-surface-elevated)',
                borderColor: 'var(--cc-border)',
                color: 'var(--cc-text-primary)',
              }}
              className="absolute right-0 top-full mt-1.5 w-60 rounded-xl border shadow-2xl p-1.5 text-xs z-50"
            >
              <button
                onClick={() => {
                  setMoreOpen(false)
                  onToggleSafeZones()
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center justify-between"
              >
                <span>Vùng an toàn (Safe Zone)</span>
                <span className="text-[10px] font-semibold text-[#00C4CC]">{showSafeZones ? 'BẬT' : 'TẮT'}</span>
              </button>
              <button
                onClick={() => {
                  setMoreOpen(false)
                  onToggleSnap()
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center justify-between"
              >
                <span>Hít điểm (Snap)</span>
                <span className="text-[10px] font-semibold text-[#00C4CC]">{snapEnabled ? 'BẬT' : 'TẮT'}</span>
              </button>
              <button
                onClick={() => {
                  setMoreOpen(false)
                  onToggleMagnet()
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center justify-between"
              >
                <span>Tự động khép hàng chính</span>
                <span className="text-[10px] font-semibold text-[#00C4CC]">{magnetEnabled ? 'BẬT' : 'TẮT'}</span>
              </button>
              {onChangeCanvasZoom && (
                <div className="sm:hidden px-2.5 py-1.5 flex items-center justify-between gap-2">
                  <span>Phóng to khung xem</span>
                  <select
                    aria-label="Phóng to khung xem (di động)"
                    value={canvasZoom}
                    onChange={(e) => {
                      onChangeCanvasZoom(e.target.value as CanvasZoomMode)
                      setMoreOpen(false)
                    }}
                    style={{
                      backgroundColor: 'var(--cc-surface-muted)',
                      borderColor: 'var(--cc-border)',
                      color: 'var(--cc-text-primary)',
                    }}
                    className="cursor-pointer text-[11px] font-medium px-1.5 py-0.5 rounded border outline-none"
                  >
                    <option value="fit">Vừa khung</option>
                    <option value="50%">50%</option>
                    <option value="100%">100%</option>
                    <option value="150%">150%</option>
                    <option value="200%">200%</option>
                  </select>
                </div>
              )}
              <div className="my-1 border-t" style={{ borderColor: 'var(--cc-border)' }} />
              <button
                disabled={!hasSelection}
                onClick={() => {
                  setMoreOpen(false)
                  onSplitClip()
                }}
                className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center justify-between"
              >
                <span>Tách đoạn</span>
              </button>
              <button
                disabled={!hasSelection}
                onClick={() => {
                  setMoreOpen(false)
                  onDuplicateClip()
                }}
                className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center justify-between"
              >
                <span>Nhân đôi</span>
              </button>
              <button
                disabled={!hasSelection}
                onClick={() => {
                  setMoreOpen(false)
                  onDeleteClip()
                }}
                className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-500/15 text-left text-rose-500 flex items-center justify-between"
              >
                <span>Xóa đoạn</span>
              </button>
              <div className="my-1 border-t" style={{ borderColor: 'var(--cc-border)' }} />
              <button
                onClick={() => {
                  setMoreOpen(false)
                  onOpenShortcuts()
                }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-left flex items-center gap-2"
              >
                <Keyboard className="w-3.5 h-3.5 opacity-70" /> Phím tắt
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenExport}
          style={{
            backgroundColor: 'var(--cc-export-bg)',
            color: 'var(--cc-export-fg)',
          }}
          className="cursor-pointer min-w-[54px] sm:min-w-[83px] h-[32px] px-2.5 sm:px-3 rounded-[8px] text-[12px] font-bold hover:opacity-90 flex items-center justify-center gap-1.5 transition-opacity shrink-0 focus-visible:outline-2 focus-visible:outline-[#00C4CC]"
        >
          Xuất
        </button>
      </div>
    </header>
  )
}
