import React, { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  Crown,
  Download,
  FileJson,
  FolderOpen,
  HardDrive,
  Home,
  Keyboard,
  Menu,
  Plus,
  Scissors,
  Upload,
} from 'lucide-react'
import type { Project } from '../../types/editor'
import { getWorkspaceId } from '../../engine/db'

interface TopBarProps {
  project: Project
  canUndo: boolean
  canRedo: boolean
  hasSelection: boolean
  snapEnabled: boolean
  magnetEnabled: boolean
  showSafeZones: boolean
  serverOnline: boolean
  ffmpegAvailable: boolean
  savedAtLabel: string
  onRename: (name: string) => void
  onOpenHome: () => void
  onNewProject: () => void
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
}

export const TopBar: React.FC<TopBarProps> = ({
  project,
  canUndo,
  canRedo,
  hasSelection,
  snapEnabled,
  magnetEnabled,
  showSafeZones,
  serverOnline,
  ffmpegAvailable,
  savedAtLabel,
  onRename,
  onOpenHome,
  onNewProject,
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
}) => {
  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState(project.name)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const mediaInputRef = useRef<HTMLInputElement>(null)
  const draftInputRef = useRef<HTMLInputElement>(null)
  const bundleInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const handleOutside = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    if (menuOpen) window.addEventListener('pointerdown', handleOutside)
    return () => window.removeEventListener('pointerdown', handleOutside)
  }, [menuOpen])

  const commitName = () => {
    setEditingName(false)
    const trimmed = draftName.trim()
    if (trimmed && trimmed !== project.name) onRename(trimmed)
    else setDraftName(project.name)
  }

  const wsShort = getWorkspaceId().slice(0, 12)

  return (
    <header className="h-[44px] shrink-0 bg-[#18181c] border-b border-white/[0.08] px-2 sm:px-3 flex items-center justify-between gap-1.5 sm:gap-3 select-none relative z-30">
      {/* Hidden file inputs for Menu actions */}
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

      {/* Left: CapCut Mark, Menu Dropdown, Home */}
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

        {/* Menu Dropdown */}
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
            <div className="absolute left-0 top-full mt-1.5 w-64 max-w-[calc(100vw-16px)] rounded-xl bg-[#18181c] border border-white/15 shadow-2xl shadow-black/70 p-1.5 text-xs z-50">
              <div className="px-2.5 py-1.5 mb-1 rounded-lg bg-[#111113] border border-white/[0.06] flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase text-[#00E5FF] flex items-center gap-1">
                  <Crown className="w-3 h-3" /> PRO UNLOCKED
                </span>
                <span className="text-[10px] font-mono text-zinc-400">
                  {project.width}×{project.height} · {project.fps}fps
                </span>
              </div>
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">File</div>
              <button
                onClick={() => { setMenuOpen(false); onNewProject() }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center justify-between"
              >
                <span className="flex items-center gap-2"><Plus className="w-3.5 h-3.5 text-[#00E5FF]" /> New Project</span>
              </button>
              <button
                onClick={() => { setMenuOpen(false); onOpenProjects() }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2"
              >
                <FolderOpen className="w-3.5 h-3.5 text-zinc-400" /> Open Projects Manager
              </button>
              <button
                onClick={() => { setMenuOpen(false); mediaInputRef.current?.click() }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2"
              >
                <Upload className="w-3.5 h-3.5 text-zinc-400" /> Import Media...
              </button>
              <button
                onClick={() => { setMenuOpen(false); draftInputRef.current?.click() }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2"
              >
                <FileJson className="w-3.5 h-3.5 text-amber-400" /> Import CapCut draft_content.json
              </button>
              <button
                onClick={() => { setMenuOpen(false); bundleInputRef.current?.click() }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2"
              >
                <FolderOpen className="w-3.5 h-3.5 text-emerald-400" /> Import Project Bundle (.json)
              </button>
              <button
                onClick={() => { setMenuOpen(false); onExportProjectBundle() }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2"
              >
                <Download className="w-3.5 h-3.5 text-[#00E5FF]" /> Export Project JSON
              </button>

              <div className="my-1 border-t border-white/[0.08]" />
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Edit</div>
              <button
                disabled={!canUndo}
                onClick={() => { setMenuOpen(false); onUndo() }}
                className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center justify-between"
              >
                <span>Undo</span><kbd className="text-[10px] text-zinc-500">Ctrl+Z</kbd>
              </button>
              <button
                disabled={!canRedo}
                onClick={() => { setMenuOpen(false); onRedo() }}
                className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center justify-between"
              >
                <span>Redo</span><kbd className="text-[10px] text-zinc-500">Ctrl+Y</kbd>
              </button>
              <button
                disabled={!hasSelection}
                onClick={() => { setMenuOpen(false); onSplitClip() }}
                className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center justify-between"
              >
                <span>Split Clip</span><kbd className="text-[10px] text-zinc-500">Ctrl+B</kbd>
              </button>
              <button
                disabled={!hasSelection}
                onClick={() => { setMenuOpen(false); onDuplicateClip() }}
                className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center justify-between"
              >
                <span>Duplicate Clip</span><kbd className="text-[10px] text-zinc-500">Ctrl+D</kbd>
              </button>
              <button
                disabled={!hasSelection}
                onClick={() => { setMenuOpen(false); onDeleteClip() }}
                className="cursor-pointer disabled:opacity-35 w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-500/15 text-left text-rose-300 flex items-center justify-between"
              >
                <span>Delete Clip</span><kbd className="text-[10px] text-zinc-500">Del</kbd>
              </button>

              <div className="my-1 border-t border-white/[0.08]" />
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">View</div>
              <button
                onClick={() => { setMenuOpen(false); onToggleSafeZones() }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center justify-between"
              >
                <span>Safe Zone Overlay</span>
                <span className="text-[10px] text-[#00E5FF]">{showSafeZones ? 'ON' : 'OFF'}</span>
              </button>
              <button
                onClick={() => { setMenuOpen(false); onToggleSnap() }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center justify-between"
              >
                <span>Timeline Snap</span>
                <span className="text-[10px] text-[#00E5FF]">{snapEnabled ? 'ON' : 'OFF'}</span>
              </button>
              <button
                onClick={() => { setMenuOpen(false); onToggleMagnet() }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center justify-between"
              >
                <span>Main Track Magnet</span>
                <span className="text-[10px] text-[#00E5FF]">{magnetEnabled ? 'ON' : 'OFF'}</span>
              </button>
              <button
                onClick={() => { setMenuOpen(false); onOpenShortcuts() }}
                className="cursor-pointer w-full px-2.5 py-1.5 rounded-lg hover:bg-[#222227] text-left text-zinc-200 flex items-center gap-2"
              >
                <Keyboard className="w-3.5 h-3.5 text-zinc-400" /> Keyboard Shortcuts
              </button>
            </div>
          )}
        </div>

        <button
          onClick={onOpenHome}
          aria-label="Home"
          title="CapCut Home Space"
          className="cursor-pointer px-2 sm:px-2.5 py-1 rounded-md text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#222227] border border-white/[0.08] flex items-center gap-1.5 transition-colors shrink-0"
        >
          <Home className="w-3.5 h-3.5 text-[#00E5FF]" />
          <span className="hidden sm:inline">Home</span>
        </button>
      </div>

      {/* Center: Inline Editable Title + Auto-Saved Status */}
      <div className="flex items-center gap-2.5 min-w-0">
        {editingName ? (
          <input
            autoFocus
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
            className="bg-[#111113] text-white text-xs font-medium px-2 sm:px-2.5 py-1 rounded border border-[#00E5FF] outline-none w-28 sm:w-48"
          />
        ) : (
          <button
            onClick={() => {
              setDraftName(project.name)
              setEditingName(true)
            }}
            className="cursor-pointer text-xs font-semibold text-zinc-100 hover:text-white truncate max-w-[110px] sm:max-w-[200px] px-1.5 sm:px-2 py-1 rounded hover:bg-[#222227]"
            title="Click to rename project"
          >
            {project.name}
          </button>
        )}

        <div
          className="hidden md:flex items-center gap-1 text-[11px] text-zinc-400 whitespace-nowrap"
          title={`Isolated Workspace: ${wsShort}`}
        >
          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
          <span>{savedAtLabel}</span>
        </div>
      </div>

      {/* Right: Resolution/FPS Summary, Local Storage Status, Shortcuts, Export */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <span className="hidden lg:inline-block text-[11px] font-mono text-zinc-400 px-2 py-1 rounded bg-[#222227] border border-white/[0.06]">
          {project.width}×{project.height} · {project.fps}fps
        </span>

        <div
          className="hidden xl:flex items-center gap-1.5 px-2 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-300"
          title={`Workspace ${wsShort} · Storage inside D:\\Capcut\\data`}
        >
          <HardDrive className="w-3 h-3" />
          <span>{serverOnline ? (ffmpegAvailable ? 'FFmpeg Ready' : 'Workspace Synced') : 'Local IndexedDB'}</span>
        </div>

        <button
          onClick={onOpenShortcuts}
          aria-label="Keyboard Shortcuts"
          title="Keyboard Shortcuts"
          className="hidden sm:inline-flex cursor-pointer p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-[#222227] border border-white/[0.08] transition-colors"
        >
          <Keyboard className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={onOpenExport}
          className="cursor-pointer px-2.5 sm:px-3.5 py-1.5 rounded-md text-[11px] sm:text-xs font-bold text-[#111113] bg-gradient-to-r from-[#00C4CC] to-[#00E5FF] hover:brightness-110 shadow-sm shadow-[#00C4CC]/25 flex items-center gap-1 sm:gap-1.5 transition-all whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 stroke-[2.3]" />
          Export 4K
        </button>
      </div>
    </header>
  )
}
