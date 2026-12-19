import React, { useState } from 'react'
import {
  Copy,
  Download,
  FileJson,
  Film,
  FolderOpen,
  Pencil,
  Play,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { ASPECT_RATIOS, type AspectRatio, type Project } from '../../types/editor'
import { getProjectDuration } from '../../engine/projectUtils'
import { getWorkspaceId } from '../../engine/db'

interface HomeViewProps {
  projects: Project[]
  activeProjectId: string
  onOpenProject: (proj: Project) => void
  onCreateProject: (ratio: AspectRatio) => void
  onRenameProject: (id: string, name: string) => void
  onDuplicateProject: (proj: Project) => void
  onDeleteProject: (id: string) => void
  onExportBundle: (proj: Project) => void
  onImportBundle: (file: File) => void
  onImportCapCutDraft: (file: File) => void
  onBackToEditor: () => void
}

const RATIO_TEMPLATES: { ratio: AspectRatio; title: string; subtitle: string; badge: string }[] = [
  { ratio: '16:9', title: '16:9 YouTube', subtitle: '1920 × 1080 Widescreen', badge: 'Landscape' },
  { ratio: '9:16', title: '9:16 TikTok / Reels', subtitle: '1080 × 1920 Vertical', badge: 'Shorts' },
  { ratio: '1:1', title: '1:1 Instagram', subtitle: '1080 × 1080 Square', badge: 'Feed' },
  { ratio: '4:5', title: '4:5 Portrait', subtitle: '1080 × 1350 Social', badge: 'Portrait' },
]

export const HomeView: React.FC<HomeViewProps> = ({
  projects,
  activeProjectId,
  onOpenProject,
  onCreateProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onExportBundle,
  onImportBundle,
  onImportCapCutDraft,
  onBackToEditor,
}) => {
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const wsId = getWorkspaceId()

  const commitRename = (id: string) => {
    const trimmed = draftName.trim()
    if (trimmed) onRenameProject(id, trimmed)
    setRenamingId(null)
  }

  return (
    <div className="h-[100dvh] w-screen bg-[#111113] text-zinc-100 flex flex-col overflow-hidden select-none">
      {/* Home Header */}
      <header className="min-h-12 shrink-0 bg-[#18181c] border-b border-white/[0.08] px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#00C4CC] to-[#00E5FF] flex items-center justify-center text-[#111113] shrink-0">
              <Scissors className="w-4 h-4 stroke-[2.4]" />
            </div>
            <span className="font-bold text-base tracking-tight text-white">CapCut</span>
            <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[#00C4CC]/15 text-[#00E5FF] border border-[#00C4CC]/30">
              Space
            </span>
          </div>
          <span className="hidden sm:inline-block text-[11px] text-zinc-400 bg-[#222227] px-2.5 py-1 rounded-full border border-white/[0.06]">
            Workspace: {wsId.slice(0, 14)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <label className="cursor-pointer px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#222227] hover:bg-zinc-700/70 border border-white/[0.08] text-[11px] sm:text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition-colors">
            <FolderOpen className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
            <span>Import Project (.json)</span>
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) onImportBundle(f)
                e.target.value = ''
              }}
            />
          </label>

          <label className="cursor-pointer px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#222227] hover:bg-zinc-700/70 border border-white/[0.08] text-[11px] sm:text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition-colors">
            <FileJson className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Import CapCut Draft</span>
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) onImportCapCutDraft(f)
                e.target.value = ''
              }}
            />
          </label>

          <button
            onClick={onBackToEditor}
            className="cursor-pointer px-3 sm:px-3.5 py-1.5 rounded-lg bg-[#222227] hover:bg-zinc-700 border border-white/10 text-[11px] sm:text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" /> Back to Editor
          </button>
        </div>
      </header>

      {/* Main Home Content */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 max-w-6xl w-full mx-auto space-y-6 sm:space-y-8">
        {/* Hero Create Banner + Quick Aspect Ratio Templates */}
        <section className="rounded-2xl bg-gradient-to-br from-[#18181c] via-[#1c1f26] to-[#132227] border border-white/[0.08] p-4 sm:p-6 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-5 sm:gap-6">
          <div className="space-y-3 max-w-md">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#00C4CC]/15 border border-[#00C4CC]/30 text-[11px] font-semibold text-[#00E5FF]">
              <Sparkles className="w-3 h-3" /> All Pro Video & AI Tools Unlocked
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">Start creating</h1>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Launch a new timeline with multi-track editing, real beat detection, motion tracking, TTS voiceover, and 4K H.264 export.
            </p>
            <button
              onClick={() => onCreateProject('16:9')}
              className="cursor-pointer px-6 py-3 rounded-xl font-bold text-sm text-[#111113] bg-gradient-to-r from-[#00C4CC] to-[#00E5FF] hover:brightness-110 shadow-lg shadow-[#00C4CC]/25 inline-flex items-center gap-2 transition-all"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" /> Create project
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1">
            {RATIO_TEMPLATES.map((tpl) => (
              <button
                key={tpl.ratio}
                onClick={() => onCreateProject(tpl.ratio)}
                className="cursor-pointer group p-3.5 rounded-xl bg-[#222227]/90 hover:bg-[#2a2a31] border border-white/[0.08] hover:border-[#00E5FF]/50 text-left flex flex-col justify-between gap-3 transition-all"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#00C4CC]/15 text-[#00E5FF]">
                    {tpl.badge}
                  </span>
                  <Plus className="w-3.5 h-3.5 text-zinc-500 group-hover:text-[#00E5FF] transition-colors" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-white">{tpl.title}</div>
                  <div className="text-[10px] text-zinc-400 mt-0.5">{tpl.subtitle}</div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Recent Projects Grid */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Film className="w-4 h-4 text-[#00E5FF]" /> Recent Projects ({projects.length})
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((proj) => {
              const dur = getProjectDuration(proj)
              const isActive = proj.id === activeProjectId
              return (
                <div
                  key={proj.id}
                  className={`group rounded-2xl bg-[#18181c] border overflow-hidden transition-all flex flex-col ${
                    isActive
                      ? 'border-[#00E5FF]/60 ring-1 ring-[#00E5FF]/25'
                      : 'border-white/[0.08] hover:border-white/25'
                  }`}
                >
                  {/* Visual Cover Thumbnail */}
                  <div
                    onClick={() => onOpenProject(proj)}
                    className="cursor-pointer aspect-video bg-[#111113] relative overflow-hidden flex items-center justify-center"
                  >
                    {proj.thumbnail ? (
                      <img src={proj.thumbnail} alt={proj.name} className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300" />
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-zinc-600">
                        <Film className="w-8 h-8" />
                        <span className="text-[10px]">{ASPECT_RATIOS[proj.aspectRatio]?.label || proj.aspectRatio}</span>
                      </div>
                    )}
                    <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 backdrop-blur-sm text-[10px] font-mono text-zinc-200 border border-white/10">
                      {proj.aspectRatio} · {proj.width}×{proj.height} · {proj.fps}fps
                    </div>
                    <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-[10px] font-mono text-[#00E5FF]">
                      {dur.toFixed(1)}s
                    </div>
                    {isActive && (
                      <div className="absolute top-2 right-2 px-2 py-0.5 rounded bg-[#00C4CC] text-[#111113] text-[10px] font-bold">
                        Active
                      </div>
                    )}
                  </div>

                  {/* Metadata & Actions */}
                  <div className="p-3.5 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {renamingId === proj.id ? (
                        <input
                          autoFocus
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          onBlur={() => commitRename(proj.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(proj.id)
                            if (e.key === 'Escape') setRenamingId(null)
                          }}
                          className="w-full bg-[#111113] text-xs font-semibold text-white px-2 py-1 rounded border border-[#00E5FF] outline-none"
                        />
                      ) : (
                        <button
                          onClick={() => onOpenProject(proj)}
                          className="cursor-pointer text-left w-full text-xs font-semibold text-white hover:text-[#00E5FF] truncate block"
                        >
                          {proj.name}
                        </button>
                      )}
                      <div className="text-[10px] text-zinc-400 mt-0.5">
                        {proj.tracks.length} tracks · Updated {new Date(proj.updatedAt).toLocaleDateString()}
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                      <button
                        onClick={() => {
                          setRenamingId(proj.id)
                          setDraftName(proj.name)
                        }}
                        title="Rename Project"
                        aria-label={`Rename ${proj.name}`}
                        className="cursor-pointer p-2 sm:p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onDuplicateProject(proj)}
                        title="Duplicate Project"
                        aria-label={`Duplicate ${proj.name}`}
                        className="cursor-pointer p-2 sm:p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onExportBundle(proj)}
                        title="Export Project Bundle (.json)"
                        aria-label={`Export ${proj.name}`}
                        className="cursor-pointer p-2 sm:p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-[#00E5FF]"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {projects.length > 1 && (
                        <button
                          onClick={() => onDeleteProject(proj.id)}
                          title="Delete Project"
                          aria-label={`Delete ${proj.name}`}
                          className="cursor-pointer p-2 sm:p-1.5 rounded-lg hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </main>
    </div>
  )
}
