export type CommandId =
  | 'play-pause'
  | 'split'
  | 'undo'
  | 'redo'
  | 'select-all'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'duplicate'
  | 'delete'
  | 'ripple-delete'
  | 'frame-prev'
  | 'frame-next'
  | 'timeline-zoom-in'
  | 'timeline-zoom-out'
  | 'tool-select'
  | 'tool-hand'
  | 'canvas-zoom-in'
  | 'canvas-zoom-out'
  | 'canvas-zoom-fit'
  | 'canvas-zoom-50'
  | 'canvas-zoom-100'
  | 'canvas-zoom-200'
  | 'nudge-up'
  | 'nudge-down'
  | 'nudge-left'
  | 'nudge-right'
  | 'detach-audio'
  | 'fullscreen'
  | 'freeze'
  | 'marker'
  | 'snap'
  | 'magnet'

export interface CommandSpec {
  id: CommandId
  labelVi: string
  labelEn: string
  macShortcut: string
  winShortcut: string
  category: 'Phát & Điều hướng' | 'Chỉnh sửa' | 'Vùng dựng' | 'Timeline'
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '')
}

export const COMMAND_REGISTRY: Record<CommandId, CommandSpec> = {
  'play-pause': {
    id: 'play-pause',
    labelVi: 'Phát / Tạm dừng',
    labelEn: 'Play / Pause',
    macShortcut: 'Space',
    winShortcut: 'Space',
    category: 'Phát & Điều hướng',
  },
  split: {
    id: 'split',
    labelVi: 'Tách đoạn tại đầu phát',
    labelEn: 'Split Clip',
    macShortcut: '⌘B',
    winShortcut: 'Ctrl+B',
    category: 'Timeline',
  },
  undo: {
    id: 'undo',
    labelVi: 'Hoàn tác',
    labelEn: 'Undo',
    macShortcut: '⌘Z',
    winShortcut: 'Ctrl+Z',
    category: 'Chỉnh sửa',
  },
  redo: {
    id: 'redo',
    labelVi: 'Làm lại',
    labelEn: 'Redo',
    macShortcut: '⇧⌘Z',
    winShortcut: 'Ctrl+Y',
    category: 'Chỉnh sửa',
  },
  'select-all': {
    id: 'select-all',
    labelVi: 'Chọn tất cả clip',
    labelEn: 'Select All',
    macShortcut: '⌘A',
    winShortcut: 'Ctrl+A',
    category: 'Chỉnh sửa',
  },
  copy: {
    id: 'copy',
    labelVi: 'Sao chép clip',
    labelEn: 'Copy Clip',
    macShortcut: '⌘C',
    winShortcut: 'Ctrl+C',
    category: 'Chỉnh sửa',
  },
  cut: {
    id: 'cut',
    labelVi: 'Cắt clip',
    labelEn: 'Cut Clip',
    macShortcut: '⌘X',
    winShortcut: 'Ctrl+X',
    category: 'Chỉnh sửa',
  },
  paste: {
    id: 'paste',
    labelVi: 'Dán clip tại đầu phát',
    labelEn: 'Paste Clip',
    macShortcut: '⌘V',
    winShortcut: 'Ctrl+V',
    category: 'Chỉnh sửa',
  },
  duplicate: {
    id: 'duplicate',
    labelVi: 'Nhân đôi clip',
    labelEn: 'Duplicate Clip',
    macShortcut: '⌘D',
    winShortcut: 'Ctrl+D',
    category: 'Chỉnh sửa',
  },
  delete: {
    id: 'delete',
    labelVi: 'Xóa đối tượng đã chọn',
    labelEn: 'Delete Clip',
    macShortcut: 'Del / ⌫',
    winShortcut: 'Delete / Backspace',
    category: 'Timeline',
  },
  'ripple-delete': {
    id: 'ripple-delete',
    labelVi: 'Xóa và khép khoảng trống',
    labelEn: 'Ripple Delete',
    macShortcut: '⇧⌫',
    winShortcut: 'Shift+Del',
    category: 'Timeline',
  },
  'frame-prev': {
    id: 'frame-prev',
    labelVi: 'Lùi 1 frame',
    labelEn: 'Previous Frame',
    macShortcut: '⌘←',
    winShortcut: 'Ctrl+←',
    category: 'Phát & Điều hướng',
  },
  'frame-next': {
    id: 'frame-next',
    labelVi: 'Tiến 1 frame',
    labelEn: 'Next Frame',
    macShortcut: '⌘→',
    winShortcut: 'Ctrl+→',
    category: 'Phát & Điều hướng',
  },
  'timeline-zoom-in': {
    id: 'timeline-zoom-in',
    labelVi: 'Phóng to timeline',
    labelEn: 'Zoom In Timeline',
    macShortcut: '⌘+',
    winShortcut: 'Ctrl++',
    category: 'Timeline',
  },
  'timeline-zoom-out': {
    id: 'timeline-zoom-out',
    labelVi: 'Thu nhỏ timeline',
    labelEn: 'Zoom Out Timeline',
    macShortcut: '⌘−',
    winShortcut: 'Ctrl+-',
    category: 'Timeline',
  },
  'tool-select': {
    id: 'tool-select',
    labelVi: 'Công cụ Chọn',
    labelEn: 'Select Tool',
    macShortcut: 'V',
    winShortcut: 'V',
    category: 'Vùng dựng',
  },
  'tool-hand': {
    id: 'tool-hand',
    labelVi: 'Công cụ Bàn tay (kéo khung nhìn)',
    labelEn: 'Hand Tool',
    macShortcut: 'H',
    winShortcut: 'H',
    category: 'Vùng dựng',
  },
  'canvas-zoom-in': {
    id: 'canvas-zoom-in',
    labelVi: 'Phóng to khung xem',
    labelEn: 'Zoom In Canvas',
    macShortcut: '⇧+',
    winShortcut: 'Shift++',
    category: 'Vùng dựng',
  },
  'canvas-zoom-out': {
    id: 'canvas-zoom-out',
    labelVi: 'Thu nhỏ khung xem',
    labelEn: 'Zoom Out Canvas',
    macShortcut: '⇧−',
    winShortcut: 'Shift+-',
    category: 'Vùng dựng',
  },
  'canvas-zoom-fit': {
    id: 'canvas-zoom-fit',
    labelVi: 'Vừa khung xem',
    labelEn: 'Fit Canvas',
    macShortcut: '⇧F',
    winShortcut: 'Shift+F',
    category: 'Vùng dựng',
  },
  'canvas-zoom-50': {
    id: 'canvas-zoom-50',
    labelVi: 'Khung xem 50%',
    labelEn: 'Zoom 50%',
    macShortcut: '⇧0',
    winShortcut: 'Shift+0',
    category: 'Vùng dựng',
  },
  'canvas-zoom-100': {
    id: 'canvas-zoom-100',
    labelVi: 'Khung xem 100%',
    labelEn: 'Zoom 100%',
    macShortcut: '⇧1',
    winShortcut: 'Shift+1',
    category: 'Vùng dựng',
  },
  'canvas-zoom-200': {
    id: 'canvas-zoom-200',
    labelVi: 'Khung xem 200%',
    labelEn: 'Zoom 200%',
    macShortcut: '⇧2',
    winShortcut: 'Shift+2',
    category: 'Vùng dựng',
  },
  'nudge-up': {
    id: 'nudge-up',
    labelVi: 'Dịch đối tượng lên 1 px',
    labelEn: 'Nudge Up 1px',
    macShortcut: '↑',
    winShortcut: '↑',
    category: 'Vùng dựng',
  },
  'nudge-down': {
    id: 'nudge-down',
    labelVi: 'Dịch đối tượng xuống 1 px',
    labelEn: 'Nudge Down 1px',
    macShortcut: '↓',
    winShortcut: '↓',
    category: 'Vùng dựng',
  },
  'nudge-left': {
    id: 'nudge-left',
    labelVi: 'Dịch đối tượng sang trái 1 px',
    labelEn: 'Nudge Left 1px',
    macShortcut: '←',
    winShortcut: '←',
    category: 'Vùng dựng',
  },
  'nudge-right': {
    id: 'nudge-right',
    labelVi: 'Dịch đối tượng sang phải 1 px',
    labelEn: 'Nudge Right 1px',
    macShortcut: '→',
    winShortcut: '→',
    category: 'Vùng dựng',
  },
  'detach-audio': {
    id: 'detach-audio',
    labelVi: 'Tách / khôi phục âm thanh',
    labelEn: 'Detach / Restore Audio',
    macShortcut: '⇧⌘S',
    winShortcut: 'Ctrl+Shift+S',
    category: 'Timeline',
  },
  fullscreen: {
    id: 'fullscreen',
    labelVi: 'Xem toàn màn hình',
    labelEn: 'Fullscreen Preview',
    macShortcut: '⇧⌘F',
    winShortcut: 'Ctrl+Shift+F',
    category: 'Phát & Điều hướng',
  },
  freeze: {
    id: 'freeze',
    labelVi: 'Đóng băng khung hình (2s)',
    labelEn: 'Freeze Frame',
    macShortcut: 'F',
    winShortcut: 'F',
    category: 'Timeline',
  },
  marker: {
    id: 'marker',
    labelVi: 'Thêm dấu mốc tại đầu phát',
    labelEn: 'Add Beat Marker',
    macShortcut: 'M',
    winShortcut: 'M',
    category: 'Timeline',
  },
  snap: {
    id: 'snap',
    labelVi: 'Bật / tắt hít điểm',
    labelEn: 'Toggle Snap',
    macShortcut: 'N',
    winShortcut: 'N',
    category: 'Timeline',
  },
  magnet: {
    id: 'magnet',
    labelVi: 'Bật / tắt tự động khép hàng chính',
    labelEn: 'Toggle Main Track Magnet',
    macShortcut: 'S',
    winShortcut: 'S',
    category: 'Timeline',
  },
}

export function getCommandShortcut(id: CommandId, mac = isMacPlatform()): string {
  const spec = COMMAND_REGISTRY[id]
  return mac ? spec.macShortcut : spec.winShortcut
}

export function getCommandTooltip(id: CommandId, lang: 'vi' | 'en' = 'vi', mac = isMacPlatform()): string {
  const spec = COMMAND_REGISTRY[id]
  const label = lang === 'vi' ? spec.labelVi : spec.labelEn
  const key = mac ? spec.macShortcut : spec.winShortcut
  return `${label} (${key})`
}
