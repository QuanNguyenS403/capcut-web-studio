import React from 'react'
import { AlertTriangle, CheckCircle2, FolderPlus, HardDrive, Link2, RefreshCw, Sparkles, Trash2, X } from 'lucide-react'
import { COMMAND_REGISTRY, getCommandShortcut, isMacPlatform, type CommandId } from '../../engine/commands'
import type { MediaAsset, Project, UiPreferences } from '../../types/editor'

interface ProjectsModalProps {
  open: boolean
  projects: Project[]
  activeId: string
  uiPrefs?: UiPreferences
  onClose: () => void
  onSelectProject: (proj: Project) => void
  onNewProject: () => void
  onLoadDemoProject?: () => void
  onDeleteProject: (id: string) => void
}

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  open,
  projects,
  activeId,
  uiPrefs,
  onClose,
  onSelectProject,
  onNewProject,
  onLoadDemoProject,
  onDeleteProject,
}) => {
  if (!open) return null
  const isLegacy = uiPrefs?.uiMode === 'legacy'
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isLegacy ? 'Workspace Projects' : 'Quản lý dự án'}
        style={isLegacy ? undefined : { backgroundColor: 'var(--cc-surface-elevated)', borderColor: 'var(--cc-border)', color: 'var(--cc-text-primary)' }}
        className={`w-full max-w-lg max-h-[90dvh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${isLegacy ? 'bg-[#18181c] border-white/15 text-white' : ''}`}
      >
        <div className="px-4 sm:px-5 py-3.5 border-b flex items-center justify-between shrink-0" style={isLegacy ? { borderColor: 'rgba(255,255,255,0.08)' } : { borderColor: 'var(--cc-border)' }}>
          <h2 className="text-sm font-bold">{isLegacy ? 'Workspace Projects' : 'Quản lý dự án'}</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="cursor-pointer p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 opacity-70">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 flex-1 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                onNewProject()
                onClose()
              }}
              className="cursor-pointer py-2.5 px-3 rounded-xl bg-[#00C4CC]/15 hover:bg-[#00C4CC]/25 border border-[#00C4CC]/35 text-[#00A8B0] text-xs font-semibold flex items-center justify-center gap-2"
            >
              <FolderPlus className="w-4 h-4" /> {isLegacy ? 'Create New Project' : 'Tạo dự án mới'}
            </button>
            {onLoadDemoProject && (
              <button
                type="button"
                onClick={() => {
                  onLoadDemoProject()
                  onClose()
                }}
                style={isLegacy ? undefined : { backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                className="cursor-pointer py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4 text-[#00C4CC]" /> Dùng thử dự án mẫu
              </button>
            )}
          </div>

          {projects.map((p) => (
            <div
              key={p.id}
              style={
                isLegacy
                  ? undefined
                  : {
                      backgroundColor: p.id === activeId ? 'rgba(0,196,204,0.1)' : 'var(--cc-surface-muted)',
                      borderColor: p.id === activeId ? 'var(--cc-accent)' : 'var(--cc-border)',
                    }
              }
              className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                isLegacy ? (p.id === activeId ? 'bg-cyan-500/10 border-cyan-400/50' : 'bg-zinc-900 border-white/10') : ''
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectProject(p)
                  onClose()
                }}
                className="cursor-pointer flex-1 text-left min-w-0"
              >
                <div className="text-xs font-semibold truncate">{p.name}</div>
                <div className="text-[10px] opacity-70">
                  {p.aspectRatio} · {p.width}×{p.height} · {p.tracks.length} hàng · v{p.schemaVersion || 1}
                </div>
              </button>
              {projects.length > 1 && (
                <button
                  type="button"
                  onClick={() => onDeleteProject(p.id)}
                  className="cursor-pointer p-1.5 rounded hover:bg-rose-500/20 opacity-65 hover:text-rose-500"
                  title={isLegacy ? 'Delete Project' : 'Xóa dự án'}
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

export const ShortcutsModal: React.FC<{ open: boolean; uiPrefs?: UiPreferences; onClose: () => void }> = ({
  open,
  uiPrefs,
  onClose,
}) => {
  if (!open) return null
  const isLegacy = uiPrefs?.uiMode === 'legacy'
  const mac = isMacPlatform()
  const order: CommandId[] = [
    'play-pause',
    'split',
    'undo',
    'redo',
    'select-all',
    'copy',
    'cut',
    'paste',
    'duplicate',
    'delete',
    'ripple-delete',
    'frame-prev',
    'frame-next',
    'tool-select',
    'tool-hand',
    'canvas-zoom-fit',
    'canvas-zoom-50',
    'canvas-zoom-100',
    'canvas-zoom-200',
    'timeline-zoom-in',
    'timeline-zoom-out',
    'nudge-up',
    'nudge-down',
    'detach-audio',
    'fullscreen',
    'freeze',
    'marker',
  ]

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isLegacy ? 'Keyboard Shortcuts' : 'Phím tắt bàn phím'}
        onClick={(e) => e.stopPropagation()}
        style={isLegacy ? undefined : { backgroundColor: 'var(--cc-surface-elevated)', borderColor: 'var(--cc-border)', color: 'var(--cc-text-primary)' }}
        className={`w-full max-w-lg max-h-[90dvh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${isLegacy ? 'bg-[#18181c] border-white/15 text-white' : ''}`}
      >
        <div className="px-4 sm:px-5 py-3.5 border-b flex items-center justify-between shrink-0" style={isLegacy ? { borderColor: 'rgba(255,255,255,0.08)' } : { borderColor: 'var(--cc-border)' }}>
          <h2 className="text-sm font-bold">{isLegacy ? 'Keyboard Shortcuts' : `Phím tắt (${mac ? 'macOS' : 'Windows / Linux'})`}</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="cursor-pointer p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 opacity-70">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 space-y-1.5 text-xs flex-1 overflow-y-auto">
          {order.map((cmdId) => {
            const spec = COMMAND_REGISTRY[cmdId]
            const key = getCommandShortcut(cmdId, mac)
            return (
              <div key={cmdId} className="flex items-center justify-between py-1.5 border-b last:border-0" style={{ borderColor: isLegacy ? 'rgba(255,255,255,0.06)' : 'var(--cc-border)' }}>
                <div>
                  <span className="font-medium">{isLegacy ? spec.labelEn : spec.labelVi}</span>
                  <span className="ml-2 text-[10px] opacity-50">{spec.category}</span>
                </div>
                <kbd
                  style={isLegacy ? undefined : { backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                  className={`px-2 py-0.5 rounded border font-mono text-[11px] text-[#00A8B0] ${isLegacy ? 'bg-[#111113] border-white/15 text-[#00E5FF]' : ''}`}
                >
                  {key}
                </kbd>
              </div>
            )
          })}
          <div className="pt-2 text-[10px] opacity-65">
            Nhấn Esc để đóng hộp thoại hoặc bảng đang mở. Giữ Shift + cuộn chuột để cuộn ngang timeline.
          </div>
        </div>
      </div>
    </div>
  )
}

interface DiagnosticsModalProps {
  open: boolean
  project: Project
  serverOnline: boolean
  ffmpegAvailable: boolean
  storageInfo?: { metadata: string; objects: string; persistent: boolean }
  brokenMediaIds: string[]
  hasRecoverySnapshot: boolean
  onClose: () => void
  onUpdateProject: (patch: Partial<Project>) => void
  onRelinkMedia: (assetId: string, file: File) => void
  onRestoreRecovery: () => void
  onForceSave: () => void
}

export const DiagnosticsModal: React.FC<DiagnosticsModalProps> = ({
  open,
  project,
  serverOnline,
  ffmpegAvailable,
  storageInfo,
  brokenMediaIds,
  hasRecoverySnapshot,
  onClose,
  onUpdateProject,
  onRelinkMedia,
  onRestoreRecovery,
  onForceSave,
}) => {
  if (!open) return null
  const missingAssets: MediaAsset[] = project.media.filter((m) => brokenMediaIds.includes(m.id) || m.status === 'error')

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Chẩn đoán & Cài đặt dự án"
        onClick={(e) => e.stopPropagation()}
        style={{ backgroundColor: 'var(--cc-surface-elevated)', borderColor: 'var(--cc-border)', color: 'var(--cc-text-primary)' }}
        className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b flex items-center justify-between shrink-0" style={{ borderColor: 'var(--cc-border)' }}>
          <h2 className="text-sm font-bold flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[#00C4CC]" /> Cài đặt dự án & Chẩn đoán
          </h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="cursor-pointer p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 opacity-70">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs flex-1 overflow-y-auto">
          <div className="p-3 rounded-xl border space-y-2" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
            <div className="font-bold">Thông số dự án</div>
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2 rounded-lg border" style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }}>
                <div className="text-[10px] opacity-65">Độ phân giải</div>
                <div className="font-mono font-semibold">{project.width} × {project.height}</div>
              </div>
              <div className="p-2 rounded-lg border" style={{ backgroundColor: 'var(--cc-surface)', borderColor: 'var(--cc-border)' }}>
                <div className="text-[10px] opacity-65">Tốc độ khung hình</div>
                <select
                  value={project.fps}
                  onChange={(e) => onUpdateProject({ fps: Number(e.target.value) })}
                  className="bg-transparent font-mono font-semibold outline-none w-full"
                >
                  <option value={24}>24 fps</option>
                  <option value={30}>30 fps</option>
                  <option value={60}>60 fps</option>
                </select>
              </div>
            </div>
            <div className="text-[10px] opacity-70">
              Phiên bản dữ liệu: v{project.schemaVersion || 2} · Bản sửa đổi: #{project.revision || 1}
            </div>
          </div>

          <div className="p-3 rounded-xl border space-y-1.5" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
            <div className="font-bold">Trạng thái bộ xử lý</div>
            <div className="flex items-center justify-between">
              <span>Máy chủ lưu trữ cục bộ</span>
              <span className="flex items-center gap-1 font-semibold">
                {serverOnline ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> : <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />}
                {serverOnline ? 'Đang kết nối' : 'Ngoại tuyến (dùng IndexedDB)'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Bộ mã hóa FFmpeg</span>
              <span className="font-semibold">{ffmpegAvailable ? 'Sẵn sàng (MP4/MOV/GIF/MP3)' : 'Không khả dụng (chỉ WebM/WAV)'}</span>
            </div>
            {serverOnline && storageInfo && (
              <div className="flex items-center justify-between">
                <span>Lưu trữ bền vững (Cloud)</span>
                <span className="font-semibold">
                  {storageInfo.persistent
                    ? 'PostgreSQL + R2/S3 (Bền vững 100%)'
                    : `${storageInfo.metadata === 'postgres' ? 'PostgreSQL' : 'JSON cục bộ'} + ${storageInfo.objects === 's3' ? 'R2/S3' : 'Ổ đĩa máy chủ'}`}
                </span>
              </div>
            )}
          </div>

          {/* Missing Media Relink Center (T22) */}
          <div className="p-3 rounded-xl border space-y-2" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
            <div className="font-bold flex items-center justify-between">
              <span>Nguồn bị mất liên kết ({missingAssets.length})</span>
            </div>
            {missingAssets.length === 0 ? (
              <div className="text-[11px] opacity-70">Tất cả tệp nguồn của dự án đều hợp lệ.</div>
            ) : (
              missingAssets.map((m) => (
                <div key={m.id} className="p-2 rounded-lg border flex items-center justify-between gap-2" style={{ backgroundColor: 'var(--cc-surface)', borderColor: '#f43f5e' }}>
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{m.name}</div>
                    <div className="text-[10px] text-rose-500 truncate">{m.errorMessage || 'Không thể tải tệp nguồn'}</div>
                  </div>
                  <label className="cursor-pointer px-2.5 py-1 rounded-lg bg-[#00C4CC] text-white font-semibold text-[11px] flex items-center gap-1 shrink-0">
                    <Link2 className="w-3 h-3" /> Liên kết lại
                    <input
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) onRelinkMedia(m.id, f)
                        e.target.value = ''
                      }}
                    />
                  </label>
                </div>
              ))
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onForceSave}
              style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}
              className="cursor-pointer flex-1 py-2 rounded-lg border font-semibold flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Lưu thủ công ngay
            </button>
            {hasRecoverySnapshot && (
              <button
                type="button"
                onClick={onRestoreRecovery}
                className="cursor-pointer flex-1 py-2 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-600 dark:text-amber-300 font-semibold"
              >
                Khôi phục bản sao gần nhất
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

interface FixturesModalProps {
  open: boolean
  onClose: () => void
  onLoadFixture: (code: 'F0' | 'F1' | 'F2' | 'F3' | 'F5') => void
}

export const FixturesModal: React.FC<FixturesModalProps> = ({ open, onClose, onLoadFixture }) => {
  if (!open) return null
  const items: { code: 'F0' | 'F1' | 'F2' | 'F3' | 'F5'; title: string; desc: string }[] = [
    { code: 'F0', title: 'F0 · Dự án trống', desc: 'Không có nguồn, không clip, kiểm tra trạng thái mờ của lệnh.' },
    { code: 'F1', title: 'F1 · Ảnh vuông 1080×1080 trong 9:16 (5s)', desc: 'Cảnh chuẩn đối chiếu tâm khung, viền chọn, 4 tay nắm và nền.' },
    { code: 'F2', title: 'F2 · Hai clip 5s (30fps) + Beep', desc: 'Kiểm tra tách ở 2s, kéo mép, chuyển tiếp giữa A và B.' },
    { code: 'F3', title: 'F3 · Đa lớp tiếng Việt', desc: 'F2 + ảnh trong suốt + chữ “Cà phê sáng ở Hà Nội” + nhạc 6s + 2 marker.' },
    { code: 'F5', title: 'F5 · Dự án cũ + mất nguồn', desc: 'Kiểm tra di chuyển schema v1→v2, liên kết lại nguồn bị mất và phông thiếu.' },
  ]
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Bộ mẫu kiểm thử"
        onClick={(e) => e.stopPropagation()}
        style={{ backgroundColor: 'var(--cc-surface-elevated)', borderColor: 'var(--cc-border)', color: 'var(--cc-text-primary)' }}
        className="w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--cc-border)' }}>
          <h2 className="text-sm font-bold">Bộ mẫu kiểm thử đối chiếu (Mục 8)</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="cursor-pointer p-1 rounded hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 space-y-2 text-xs">
          {items.map((it) => (
            <button
              key={it.code}
              type="button"
              onClick={() => {
                onLoadFixture(it.code)
                onClose()
              }}
              style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
              className="cursor-pointer w-full p-3 rounded-xl border hover:border-[#00C4CC] text-left space-y-0.5"
            >
              <div className="font-bold">{it.title}</div>
              <div className="text-[11px] opacity-70">{it.desc}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
