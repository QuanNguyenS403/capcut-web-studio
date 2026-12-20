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
import { ASPECT_RATIOS, type AspectRatio, type Project, type UiPreferences } from '../../types/editor'
import { getProjectDuration } from '../../engine/projectUtils'
import { getWorkspaceId } from '../../engine/db'

interface HomeViewProps {
  projects: Project[]
  activeProjectId: string
  uiPrefs?: UiPreferences
  onOpenProject: (proj: Project) => void
  onCreateProject: (ratio: AspectRatio) => void
  onCreateDemoProject?: (ratio: AspectRatio) => void
  onRenameProject: (id: string, name: string) => void
  onDuplicateProject: (proj: Project) => void
  onDeleteProject: (id: string) => void
  onExportBundle: (proj: Project) => void
  onImportBundle: (file: File) => void
  onImportCapCutDraft: (file: File) => void
  onBackToEditor: () => void
}

const RATIO_TEMPLATES: { ratio: AspectRatio; title: string; subtitle: string; badge: string }[] = [
  { ratio: '16:9', title: '16:9 Ngang (YouTube)', subtitle: '1920 × 1080', badge: 'Ngang' },
  { ratio: '9:16', title: '9:16 Dọc (Reels / TikTok)', subtitle: '1080 × 1920', badge: 'Dọc' },
  { ratio: '1:1', title: '1:1 Vuông', subtitle: '1080 × 1080', badge: 'Vuông' },
  { ratio: '3:4', title: '3:4 Chân dung', subtitle: '1080 × 1440', badge: 'Dọc 3:4' },
]

export const HomeView: React.FC<HomeViewProps> = ({
  projects,
  activeProjectId,
  uiPrefs,
  onOpenProject,
  onCreateProject,
  onCreateDemoProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onExportBundle,
  onImportBundle,
  onImportCapCutDraft,
  onBackToEditor,
}) => {
  const isLegacy = uiPrefs?.uiMode === 'legacy'
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const wsId = getWorkspaceId()

  const commitRename = (id: string) => {
    const trimmed = draftName.trim()
    if (trimmed) onRenameProject(id, trimmed)
    setRenamingId(null)
  }

  if (isLegacy) {
    return (
      <div className="h-[100dvh] w-screen bg-[#111113] text-zinc-100 flex flex-col overflow-hidden select-none">
        <header className="min-h-12 shrink-0 bg-[#18181c] border-b border-white/[0.08] px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#00C4CC] to-[#00E5FF] flex items-center justify-center text-[#111113] shrink-0">
                <Scissors className="w-4 h-4 stroke-[2.4]" />
              </div>
              <span className="font-bold text-base tracking-tight text-white">CapCut</span>
              <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[#00C4CC]/15 text-[#00E5FF] border border-[#00C4CC]/30">Space</span>
            </div>
            <span className="hidden sm:inline-block text-[11px] text-zinc-400 bg-[#222227] px-2.5 py-1 rounded-full border border-white/[0.06]">
              Workspace: {wsId.slice(0, 14)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <label className="cursor-pointer px-3 py-1.5 rounded-lg bg-[#222227] border border-white/[0.08] text-xs font-medium text-zinc-200 flex items-center gap-1.5">
              <FolderOpen className="w-3.5 h-3.5 text-[#00E5FF]" /> Import Project (.json)
              <input type="file" accept=".json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onImportBundle(f); e.target.value = '' }} />
            </label>
            <button onClick={onBackToEditor} className="cursor-pointer px-3.5 py-1.5 rounded-lg bg-[#222227] border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5">
              <Play className="w-3.5 h-3.5 text-[#00E5FF]" /> Back to Editor
            </button>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-6 max-w-6xl w-full mx-auto space-y-6">
          <section className="rounded-2xl bg-gradient-to-br from-[#18181c] via-[#1c1f26] to-[#132227] border border-white/[0.08] p-6 flex flex-col lg:flex-row items-center justify-between gap-6">
            <div className="space-y-3 max-w-md">
              <h1 className="text-2xl font-bold text-white">Start creating</h1>
              <button onClick={() => onCreateProject('16:9')} className="cursor-pointer px-6 py-3 rounded-xl font-bold text-sm text-[#111113] bg-gradient-to-r from-[#00C4CC] to-[#00E5FF] inline-flex items-center gap-2">
                <Plus className="w-4 h-4" /> Create project
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1">
              {[
                { ratio: '16:9' as AspectRatio, title: '16:9 YouTube' },
                { ratio: '9:16' as AspectRatio, title: '9:16 TikTok / Reels' },
                { ratio: '1:1' as AspectRatio, title: '1:1 Instagram' },
                { ratio: '4:5' as AspectRatio, title: '4:5 Portrait' },
              ].map((tpl) => (
                <button key={tpl.ratio} onClick={() => onCreateProject(tpl.ratio)} className="cursor-pointer p-3.5 rounded-xl bg-[#222227] border border-white/[0.08] text-left">
                  <div className="text-xs font-semibold text-white">{tpl.title}</div>
                </button>
              ))}
            </div>
          </section>
          <section className="space-y-4">
            <h2 className="text-sm font-bold text-white">Recent Projects ({projects.length})</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {projects.map((proj) => (
                <div key={proj.id} className="rounded-2xl bg-[#18181c] border border-white/[0.08] p-3.5 flex items-center justify-between gap-2">
                  <button onClick={() => onOpenProject(proj)} className="cursor-pointer text-left text-xs font-semibold text-white truncate">{proj.name}</button>
                  {projects.length > 1 && (
                    <button onClick={() => onDeleteProject(proj.id)} title="Delete Project" className="cursor-pointer p-1.5 rounded-lg text-zinc-400 hover:text-rose-400">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </main>
      </div>
    )
  }

  return (
    <div
      style={{ backgroundColor: 'var(--cc-stage-bg)', color: 'var(--cc-text-primary)' }}
      className="h-[100dvh] w-screen flex flex-col overflow-hidden select-none"
    >
      <header
        style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }}
        className="min-h-14 shrink-0 border-b px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#090C14] dark:bg-white text-white dark:text-[#090C14] flex items-center justify-center shrink-0">
              <Scissors className="w-4 h-4 stroke-[2.2]" />
            </div>
            <span className="font-bold text-base tracking-tight">Web Studio</span>
          </div>
          <span
            style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)', color: 'var(--cc-text-secondary)' }}
            className="hidden sm:inline-block text-[11px] px-2.5 py-1 rounded-full border"
          >
            Không gian cục bộ: {wsId.slice(0, 12)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label
            style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
            className="cursor-pointer px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 hover:border-[#00C4CC]"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#00C4CC]" />
            <span>Mở gói dự án (.json)</span>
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

          <label
            style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
            className="cursor-pointer px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 hover:border-[#00C4CC]"
          >
            <FileJson className="w-3.5 h-3.5 text-amber-500" />
            <span>Nhập CapCut Draft</span>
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
            type="button"
            onClick={onBackToEditor}
            style={{ backgroundColor: 'var(--cc-export-bg)', color: 'var(--cc-export-fg)' }}
            className="cursor-pointer px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 hover:opacity-90"
          >
            <Play className="w-3.5 h-3.5" /> Quay lại trình dựng
          </button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 max-w-6xl w-full mx-auto space-y-6">
        {/* Create New Blank Project vs Try Demo */}
        <section
          style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }}
          className="rounded-2xl border p-5 sm:p-6 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-6 shadow-sm"
        >
          <div className="space-y-3 max-w-md">
            <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--cc-text-primary)' }}>Bắt đầu dựng video</h1>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--cc-text-secondary)' }}>
              Tạo dự án trống để tự nhập tệp của bạn, hoặc mở dự án mẫu để thử nghiệm bố cục, hiệu ứng và xuất tệp cục bộ.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onCreateProject('16:9')}
                style={{ backgroundColor: 'var(--cc-export-bg)', color: 'var(--cc-export-fg)' }}
                className="cursor-pointer px-5 py-2.5 rounded-xl font-bold text-xs inline-flex items-center gap-2 hover:opacity-90"
              >
                <Plus className="w-4 h-4" /> Tạo dự án mới
              </button>
              {onCreateDemoProject && (
                <button
                  type="button"
                  onClick={() => onCreateDemoProject('16:9')}
                  style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                  className="cursor-pointer px-4 py-2.5 rounded-xl border font-semibold text-xs inline-flex items-center gap-1.5 hover:border-[#00C4CC]"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#00C4CC]" /> Dùng thử mẫu
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1">
            {RATIO_TEMPLATES.map((tpl) => (
              <button
                key={tpl.ratio}
                type="button"
                onClick={() => onCreateProject(tpl.ratio)}
                style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                className="cursor-pointer group p-3.5 rounded-xl border hover:border-[#00C4CC] text-left flex flex-col justify-between gap-3 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#00C4CC]/15 text-[#00A8B0]">
                    {tpl.badge}
                  </span>
                  <Plus className="w-3.5 h-3.5 opacity-50 group-hover:text-[#00C4CC]" />
                </div>
                <div>
                  <div className="text-xs font-semibold">{tpl.title}</div>
                  <div className="text-[10px] opacity-65 mt-0.5">{tpl.subtitle}</div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Recent Projects Grid */}
        <section className="space-y-4">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <Film className="w-4 h-4 text-[#00C4CC]" /> Dự án gần đây ({projects.length})
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((proj) => {
              const dur = getProjectDuration(proj)
              const isActive = proj.id === activeProjectId
              return (
                <div
                  key={proj.id}
                  style={{
                    backgroundColor: 'var(--cc-surface)',
                    borderColor: isActive ? 'var(--cc-accent)' : 'var(--cc-border)',
                  }}
                  className="group rounded-2xl border overflow-hidden transition-all flex flex-col shadow-sm"
                >
                  <div
                    onClick={() => onOpenProject(proj)}
                    className="cursor-pointer aspect-video bg-slate-900 relative overflow-hidden flex items-center justify-center"
                  >
                    {proj.thumbnail ? (
                      <img src={proj.thumbnail} alt={proj.name} className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300" />
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-slate-400">
                        <Film className="w-8 h-8" />
                        <span className="text-[10px]">{ASPECT_RATIOS[proj.aspectRatio]?.viLabel || proj.aspectRatio}</span>
                      </div>
                    )}
                    <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 text-[10px] font-mono text-white">
                      {proj.aspectRatio} · {proj.width}×{proj.height}
                    </div>
                    <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-[10px] font-mono text-[#00E5FF]">
                      {dur.toFixed(1)}s
                    </div>
                    {isActive && (
                      <div className="absolute top-2 right-2 px-2 py-0.5 rounded bg-[#00C4CC] text-white text-[10px] font-bold">
                        Đang mở
                      </div>
                    )}
                  </div>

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
                          style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-accent)' }}
                          className="w-full text-xs font-semibold px-2 py-1 rounded border outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenProject(proj)}
                          className="cursor-pointer text-left w-full text-xs font-semibold hover:text-[#00C4CC] truncate block"
                        >
                          {proj.name}
                        </button>
                      )}
                      <div className="text-[10px] opacity-65 mt-0.5">
                        {proj.tracks.length} lớp · {new Date(proj.updatedAt).toLocaleDateString('vi-VN')}
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => { setRenamingId(proj.id); setDraftName(proj.name) }}
                        title="Đổi tên"
                        aria-label={`Đổi tên ${proj.name}`}
                        className="cursor-pointer p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 opacity-70 hover:opacity-100"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDuplicateProject(proj)}
                        title="Nhân bản"
                        aria-label={`Nhân bản ${proj.name}`}
                        className="cursor-pointer p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 opacity-70 hover:opacity-100"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onExportBundle(proj)}
                        title="Tải gói dự án (.json)"
                        aria-label={`Tải gói ${proj.name}`}
                        className="cursor-pointer p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 opacity-70 hover:text-[#00C4CC]"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {projects.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteProject(proj.id)}
                          title="Xóa dự án"
                          aria-label={`Xóa ${proj.name}`}
                          className="cursor-pointer p-1.5 rounded-lg hover:bg-rose-500/15 opacity-70 hover:text-rose-500"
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
