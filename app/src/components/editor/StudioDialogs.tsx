import React from 'react'
import { FolderPlus, Trash2, X } from 'lucide-react'
import type { Project } from '../../types/editor'

interface ProjectsModalProps {
  open: boolean
  projects: Project[]
  activeId: string
  onClose: () => void
  onSelectProject: (proj: Project) => void
  onNewProject: () => void
  onDeleteProject: (id: string) => void
}

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  open,
  projects,
  activeId,
  onClose,
  onSelectProject,
  onNewProject,
  onDeleteProject,
}) => {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-2xl bg-[#18181c] border border-white/15 shadow-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <h2 className="text-sm font-bold text-white">Workspace Projects</h2>
          <button onClick={onClose} aria-label="Close" className="cursor-pointer p-1 rounded hover:bg-white/10 text-zinc-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 flex-1 overflow-y-auto">
          <button
            onClick={() => {
              onNewProject()
              onClose()
            }}
            className="cursor-pointer w-full py-2.5 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-2"
          >
            <FolderPlus className="w-4 h-4" /> Create New Project
          </button>

          {projects.map((p) => (
            <div
              key={p.id}
              className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                p.id === activeId ? 'bg-cyan-500/10 border-cyan-400/50' : 'bg-zinc-900 border-white/10'
              }`}
            >
              <button
                onClick={() => {
                  onSelectProject(p)
                  onClose()
                }}
                className="cursor-pointer flex-1 text-left min-w-0"
              >
                <div className="text-xs font-semibold text-white truncate">{p.name}</div>
                <div className="text-[10px] text-zinc-400">
                  {p.aspectRatio} · {p.width}×{p.height} · {p.tracks.length} tracks
                </div>
              </button>
              {projects.length > 1 && (
                <button
                  onClick={() => onDeleteProject(p.id)}
                  className="cursor-pointer p-1.5 rounded hover:bg-rose-500/20 text-zinc-500 hover:text-rose-400"
                  title="Delete Project"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export const ShortcutsModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  if (!open) return null
  const items = [
    ['Space', 'Play / Pause preview'],
    ['Ctrl + B', 'Split selected clip at playhead'],
    ['Ctrl + D', 'Duplicate selected clip'],
    ['Ctrl + Z / Ctrl + Y', 'Undo / Redo edit'],
    ['Delete / Backspace', 'Delete selected clip'],
    ['F', 'Freeze frame (insert 2s still)'],
    ['M', 'Add Beat Marker at playhead'],
    ['← / →', 'Step 1 frame backward / forward'],
  ]
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-2xl bg-[#18181c] border border-white/15 shadow-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <h2 className="text-sm font-bold text-white">Keyboard Shortcuts</h2>
          <button onClick={onClose} aria-label="Close" className="cursor-pointer p-1 rounded hover:bg-white/10 text-zinc-400">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 space-y-2 text-xs flex-1 overflow-y-auto">
          {items.map(([key, desc]) => (
            <div key={key} className="flex items-center justify-between py-1.5 border-b border-white/5 last:border-0">
              <span className="text-zinc-300">{desc}</span>
              <kbd className="px-2 py-0.5 rounded bg-[#111113] border border-white/15 font-mono text-[11px] text-[#00E5FF]">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
