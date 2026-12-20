import {
  DEFAULT_MAKEUP_CONFIG,
  DEFAULT_RESHAPE_CONFIG,
  DEFAULT_RETOUCH_BODY,
  DEFAULT_RETOUCH_FACE,
  type AiRemixStyle,
  type Clip,
  type ExpressionPreset,
  type MakeupConfig,
  type MimicMotionPreset,
  type RelightPreset,
  type ReshapeConfig,
  type RetouchBodyConfig,
  type RetouchFaceConfig,
  type StabilizeLevel,
} from '../types/editor'

export interface SkinTonePreset {
  id: string
  name: string
  hex: string
}

export const SKIN_TONE_PRESETS: SkinTonePreset[] = [
  { id: 'none', name: 'Không', hex: 'transparent' },
  { id: 'porcelain', name: 'Trắng sứ', hex: '#FCE4D8' },
  { id: 'ivory', name: 'Trắng hồng', hex: '#F9D5C5' },
  { id: 'peach', name: 'Đào ấm', hex: '#F3C2A6' },
  { id: 'natural', name: 'Tự nhiên', hex: '#EBC0A3' },
  { id: 'beige', name: 'Be dịu', hex: '#E2B493' },
  { id: 'honey', name: 'Mật ong', hex: '#D79F78' },
  { id: 'tan', name: 'Nâu nắng', hex: '#C6865C' },
  { id: 'caramel', name: 'Caramel', hex: '#A96B46' },
  { id: 'cocoa', name: 'Nâu trầm', hex: '#7C4B32' },
]

export interface SliderSpec<T extends string = string> {
  key: T
  label: string
  min: number
  max: number
  defaultValue: number
}

export const RETOUCH_FACE_SLIDERS: SliderSpec<
  Exclude<keyof RetouchFaceConfig, 'skinToneId' | 'skinToneWarmth' | 'skinToneIntensity'>
>[] = [
  { key: 'auto', label: 'Tự động', min: 0, max: 100, defaultValue: 0 },
  { key: 'smooth', label: 'Mịn da', min: 0, max: 100, defaultValue: 0 },
  { key: 'brighten', label: 'Làm trắng / Sáng da', min: 0, max: 100, defaultValue: 0 },
  { key: 'clear', label: 'Làm sạch da / Giảm mụn', min: 0, max: 100, defaultValue: 0 },
  { key: 'darkCircles', label: 'Quầng thâm', min: 0, max: 100, defaultValue: 0 },
  { key: 'smileLines', label: 'Rãnh cười', min: 0, max: 100, defaultValue: 0 },
  { key: 'wrinkles', label: 'Xóa nếp nhăn', min: 0, max: 100, defaultValue: 0 },
  { key: 'whiteTeeth', label: 'Trắng răng', min: 0, max: 100, defaultValue: 0 },
  { key: 'brightenEyes', label: 'Sáng mắt', min: 0, max: 100, defaultValue: 0 },
]

export type MakeupCategoryId =
  | 'looks'
  | 'lipstick'
  | 'blush'
  | 'eyeshadow'
  | 'eyelashes'
  | 'eyeliner'
  | 'eyebrows'
  | 'contour'
  | 'highlight'
  | 'freckles'
  | 'pupils'

export interface MakeupCategoryMeta {
  id: MakeupCategoryId
  label: string
}

export const MAKEUP_CATEGORIES: MakeupCategoryMeta[] = [
  { id: 'looks', label: 'Bộ trang điểm' },
  { id: 'lipstick', label: 'Son môi' },
  { id: 'blush', label: 'Má hồng' },
  { id: 'eyeshadow', label: 'Phấn mắt' },
  { id: 'eyelashes', label: 'Lông mi' },
  { id: 'eyeliner', label: 'Kẻ mắt' },
  { id: 'eyebrows', label: 'Chân mày' },
  { id: 'contour', label: 'Tạo khối' },
  { id: 'highlight', label: 'Bắt sáng' },
  { id: 'freckles', label: 'Tàn nhang' },
  { id: 'pupils', label: 'Màu mắt / Lens' },
]

export interface MakeupPresetItem {
  id: string
  name: string
  color?: string
}

export interface MakeupLookPreset {
  id: string
  name: string
  previewColor: string
  patch: Partial<Omit<MakeupConfig, 'lookId' | 'lookIntensity'>>
}

export const MAKEUP_LOOK_PRESETS: MakeupLookPreset[] = [
  { id: 'none', name: 'Không', previewColor: 'transparent', patch: {} },
  {
    id: 'natural-glow',
    name: 'Tự nhiên',
    previewColor: '#e8958a',
    patch: {
      lipstick: { presetId: 'coral-pink', color: '#db7077', intensity: 45, finish: 'velvet' },
      blush: { presetId: 'peach-blush', color: '#ef9288', intensity: 40, style: 'classic' },
      eyebrows: { presetId: 'natural-brow', color: '#4d3b31', intensity: 35 },
      highlight: { presetId: 'dew', color: '#fff6ea', intensity: 30 },
    },
  },
  {
    id: 'pure-dew',
    name: 'Trong veo',
    previewColor: '#f3a1a8',
    patch: {
      lipstick: { presetId: 'nude-peach', color: '#e28884', intensity: 55, finish: 'gloss' },
      blush: { presetId: 'rose-petal', color: '#f28c99', intensity: 50, style: 'sunkissed' },
      eyeshadow: { presetId: 'peach-shimmer', color: '#d89b8c', intensity: 35 },
      highlight: { presetId: 'pearl', color: '#fff8f2', intensity: 45 },
    },
  },
  {
    id: 'peach-milk',
    name: 'Hồng đào',
    previewColor: '#f08b7e',
    patch: {
      lipstick: { presetId: 'burnt-orange', color: '#d96b57', intensity: 65, finish: 'velvet' },
      blush: { presetId: 'apricot', color: '#f49078', intensity: 58, style: 'lifted' },
      eyeshadow: { presetId: 'terracotta', color: '#c47964', intensity: 50 },
      eyelashes: { presetId: 'natural-curl', color: '#1b1718', intensity: 45 },
    },
  },
  {
    id: 'classic-chic',
    name: 'Cổ điển',
    previewColor: '#b92b3b',
    patch: {
      lipstick: { presetId: 'classic-red', color: '#b92b3b', intensity: 82, finish: 'matte' },
      blush: { presetId: 'soft-rose', color: '#d97682', intensity: 40, style: 'classic' },
      eyeliner: { presetId: 'cat-eye', color: '#181416', intensity: 72 },
      eyelashes: { presetId: 'thick-glam', color: '#141112', intensity: 65 },
      contour: { presetId: 'vline', color: '#785240', intensity: 45 },
    },
  },
  {
    id: 'k-idol',
    name: 'Hàn Quốc',
    previewColor: '#e46c7d',
    patch: {
      lipstick: { presetId: 'cherry-red', color: '#cf384d', intensity: 68, finish: 'gloss' },
      blush: { presetId: 'pink-berry', color: '#eb7d93', intensity: 52, style: 'classic' },
      eyeshadow: { presetId: 'rose-brown', color: '#a8716e', intensity: 45 },
      eyebrows: { presetId: 'korean-straight', color: '#4c3a30', intensity: 50 },
      eyelashes: { presetId: 'doll-lash', color: '#1b1718', intensity: 60 },
    },
  },
  {
    id: 'sunkissed-summer',
    name: 'Ánh nắng',
    previewColor: '#d97348',
    patch: {
      lipstick: { presetId: 'earthy-rose', color: '#b85b56', intensity: 60, finish: 'matte' },
      blush: { presetId: 'sunburn-coral', color: '#e66c5a', intensity: 68, style: 'sunkissed' },
      freckles: { presetId: 'summer-sun', color: '#8f593b', intensity: 55 },
      contour: { presetId: 'sculpt-pro', color: '#78503d', intensity: 50 },
      highlight: { presetId: 'golden', color: '#ffecc4', intensity: 55 },
    },
  },
  {
    id: 'glamour-night',
    name: 'Quyến rũ',
    previewColor: '#8d243b',
    patch: {
      lipstick: { presetId: 'wine-plum', color: '#7c2036', intensity: 85, finish: 'velvet' },
      eyeshadow: { presetId: 'smoky-brown', color: '#6b4942', intensity: 75 },
      eyeliner: { presetId: 'sharp-wing', color: '#121012', intensity: 80 },
      eyelashes: { presetId: 'long-tail', color: '#121012', intensity: 75 },
      contour: { presetId: 'sculpt-pro', color: '#6f4a3a', intensity: 60 },
      pupils: { presetId: 'smoky-gray', color: '#7b8794', intensity: 55 },
    },
  },
]

export const LIPSTICK_PRESETS: MakeupPresetItem[] = [
  { id: 'none', name: 'Không', color: 'transparent' },
  { id: 'classic-red', name: 'Đỏ cổ điển', color: '#b92b3b' },
  { id: 'earthy-rose', name: 'Hồng đất', color: '#b56368' },
  { id: 'burnt-orange', name: 'Cam cháy', color: '#cc583c' },
  { id: 'wine-plum', name: 'Đỏ rượu', color: '#7c2036' },
  { id: 'coral-pink', name: 'Hồng san hô', color: '#e46c78' },
  { id: 'nude-peach', name: 'Nude đào', color: '#d88c82' },
  { id: 'cherry-red', name: 'Đỏ cherry', color: '#cf2a42' },
  { id: 'berry-plum', name: 'Mận chín', color: '#8f3056' },
]

export const BLUSH_PRESETS: MakeupPresetItem[] = [
  { id: 'none', name: 'Không', color: 'transparent' },
  { id: 'peach-blush', name: 'Đào dịu', color: '#ef9288' },
  { id: 'rose-petal', name: 'Cánh hồng', color: '#ee7b8c' },
  { id: 'apricot', name: 'Cam mơ', color: '#f38e6d' },
  { id: 'sunburn-coral', name: 'San hô nắng', color: '#e66c5a' },
  { id: 'pink-berry', name: 'Hồng baby', color: '#f082a4' },
  { id: 'terracotta-blush', name: 'Đất nung', color: '#c86d60' },
]

export const EYESHADOW_PRESETS: MakeupPresetItem[] = [
  { id: 'none', name: 'Không', color: 'transparent' },
  { id: 'natural-brown', name: 'Tự nhiên', color: '#9c715e' },
  { id: 'peach-shimmer', name: 'Hồng đào', color: '#d88f82' },
  { id: 'terracotta', name: 'Cam đất', color: '#b9694f' },
  { id: 'smoky-brown', name: 'Nâu khói', color: '#5e433d' },
  { id: 'gold-bronze', name: 'Vàng đồng', color: '#b9884a' },
  { id: 'lavender', name: 'Tím oải hương', color: '#8e6d99' },
]

export const EYELASH_PRESETS: MakeupPresetItem[] = [
  { id: 'none', name: 'Không' },
  { id: 'natural-curl', name: 'Tự nhiên' },
  { id: 'lifted-curl', name: 'Cong vút' },
  { id: 'thick-glam', name: 'Dày quyến rũ' },
  { id: 'doll-lash', name: 'Búp bê' },
  { id: 'long-tail', name: 'Đuôi dài' },
]

export const EYELINER_PRESETS: MakeupPresetItem[] = [
  { id: 'none', name: 'Không', color: 'transparent' },
  { id: 'natural-line', name: 'Tự nhiên', color: '#1f1a1c' },
  { id: 'cat-eye', name: 'Mắt mèo', color: '#141112' },
  { id: 'elongated', name: 'Kéo dài', color: '#181416' },
  { id: 'sharp-wing', name: 'Sắc nét', color: '#100e0f' },
  { id: 'soft-brown', name: 'Nâu dịu', color: '#4a332a' },
]

export const EYEBROW_PRESETS: MakeupPresetItem[] = [
  { id: 'none', name: 'Không', color: 'transparent' },
  { id: 'natural-brow', name: 'Tự nhiên', color: '#46352d' },
  { id: 'korean-straight', name: 'Ngang Hàn', color: '#4c3a30' },
  { id: 'soft-arch', name: 'Cong nhẹ', color: '#3b2b24' },
  { id: 'sharp-brow', name: 'Sắc nét', color: '#2b201c' },
  { id: 'ash-brown', name: 'Nâu khói', color: '#5c5048' },
]

export const CONTOUR_PRESETS: MakeupPresetItem[] = [
  { id: 'none', name: 'Không' },
  { id: 'natural-contour', name: 'Tự nhiên' },
  { id: 'vline', name: 'Mặt V-line' },
  { id: 'nose-bridge', name: 'Sống mũi cao' },
  { id: 'sculpt-pro', name: 'Chuyên nghiệp' },
]

export const HIGHLIGHT_PRESETS: MakeupPresetItem[] = [
  { id: 'none', name: 'Không', color: 'transparent' },
  { id: 'natural-glow', name: 'Tự nhiên', color: '#fff7eb' },
  { id: 'dew', name: 'Sương mai', color: '#fff3e8' },
  { id: 'pearl', name: 'Ngọc trai', color: '#f8f5ff' },
  { id: 'golden', name: 'Ánh vàng', color: '#ffecc4' },
]

export const FRECKLE_PRESETS: MakeupPresetItem[] = [
  { id: 'none', name: 'Không' },
  { id: 'light', name: 'Nhẹ nhàng' },
  { id: 'summer-sun', name: 'Nắng hè' },
  { id: 'bold', name: 'Cá tính' },
  { id: 'fairy', name: 'Cổ tích' },
]

export const PUPIL_LENS_PRESETS: MakeupPresetItem[] = [
  { id: 'none', name: 'Không', color: 'transparent' },
  { id: 'amber', name: 'Nâu hổ phách', color: '#9c6628' },
  { id: 'smoky-gray', name: 'Xám khói', color: '#788491' },
  { id: 'ocean-blue', name: 'Xanh đại dương', color: '#3973a8' },
  { id: 'emerald', name: 'Ngọc lục bảo', color: '#2f8266' },
  { id: 'amethyst', name: 'Tím thạch anh', color: '#7a599c' },
  { id: 'honey-brown', name: 'Nâu mật ong', color: '#875736' },
]

export type ReshapeSubGroupId = 'face' | 'eyes' | 'nose' | 'mouth' | 'eyebrows'

export interface ReshapeGroupSpec {
  id: ReshapeSubGroupId
  label: string
  sliders: SliderSpec<keyof ReshapeConfig>[]
}

export const RESHAPE_GROUPS: ReshapeGroupSpec[] = [
  {
    id: 'face',
    label: 'Khuôn mặt',
    sliders: [
      { key: 'faceSlim', label: 'Thon gọn', min: -50, max: 50, defaultValue: 0 },
      { key: 'faceJaw', label: 'Đường hàm', min: 0, max: 100, defaultValue: 0 },
      { key: 'faceCheekbones', label: 'Gò má', min: 0, max: 100, defaultValue: 0 },
      { key: 'faceChinLength', label: 'Độ dài cằm', min: -50, max: 50, defaultValue: 0 },
      { key: 'faceShorten', label: 'Thu ngắn mặt', min: 0, max: 100, defaultValue: 0 },
      { key: 'faceLower', label: 'Phần dưới', min: -50, max: 50, defaultValue: 0 },
      { key: 'faceMiddle', label: 'Phần giữa', min: -50, max: 50, defaultValue: 0 },
      { key: 'faceUpper', label: 'Phần trên', min: -50, max: 50, defaultValue: 0 },
      { key: 'faceHairline', label: 'Đường chân tóc', min: -50, max: 50, defaultValue: 0 },
    ],
  },
  {
    id: 'eyes',
    label: 'Mắt',
    sliders: [
      { key: 'eyeSize', label: 'Kích thước', min: 0, max: 100, defaultValue: 0 },
      { key: 'eyeDistance', label: 'Khoảng cách', min: -50, max: 50, defaultValue: 0 },
      { key: 'eyeInner', label: 'Khóe mắt trong', min: 0, max: 100, defaultValue: 0 },
      { key: 'eyePosition', label: 'Vị trí', min: -50, max: 50, defaultValue: 0 },
    ],
  },
  {
    id: 'nose',
    label: 'Mũi',
    sliders: [
      { key: 'noseWidth', label: 'Độ rộng cánh mũi', min: 0, max: 100, defaultValue: 0 },
      { key: 'noseBridge', label: 'Sống mũi', min: -50, max: 50, defaultValue: 0 },
      { key: 'noseHeight', label: 'Chiều cao', min: -50, max: 50, defaultValue: 0 },
      { key: 'noseRoot', label: 'Gốc mũi', min: -50, max: 50, defaultValue: 0 },
      { key: 'noseSize', label: 'Kích thước', min: -50, max: 50, defaultValue: 0 },
    ],
  },
  {
    id: 'mouth',
    label: 'Miệng',
    sliders: [
      { key: 'mouthSize', label: 'Kích thước', min: -50, max: 50, defaultValue: 0 },
      { key: 'mouthPosition', label: 'Vị trí', min: -50, max: 50, defaultValue: 0 },
      { key: 'mouthSmile', label: 'Khóe cười', min: -50, max: 50, defaultValue: 0 },
    ],
  },
  {
    id: 'eyebrows',
    label: 'Chân mày',
    sliders: [
      { key: 'browDistance', label: 'Khoảng cách', min: -50, max: 50, defaultValue: 0 },
      { key: 'browPosition', label: 'Vị trí', min: -50, max: 50, defaultValue: 0 },
      { key: 'browShape', label: 'Dáng mày', min: -50, max: 50, defaultValue: 0 },
      { key: 'browTilt', label: 'Độ nghiêng', min: -50, max: 50, defaultValue: 0 },
    ],
  },
]

export const BODY_SLIDER_SPECS: SliderSpec<keyof RetouchBodyConfig>[] = [
  { key: 'overall', label: 'Tỷ lệ tổng thể', min: -100, max: 100, defaultValue: 0 },
  { key: 'head', label: 'Đầu', min: 0, max: 100, defaultValue: 0 },
  { key: 'neck', label: 'Cổ', min: 0, max: 100, defaultValue: 0 },
  { key: 'arms', label: 'Cánh tay', min: 0, max: 100, defaultValue: 0 },
  { key: 'shoulders', label: 'Vai rộng', min: -50, max: 50, defaultValue: 0 },
  { key: 'torso', label: 'Thân người', min: 0, max: 100, defaultValue: 0 },
  { key: 'waist', label: 'Eo', min: 0, max: 100, defaultValue: 0 },
  { key: 'legs', label: 'Chân dài', min: 0, max: 100, defaultValue: 0 },
  { key: 'chest', label: 'Ngực', min: -50, max: 50, defaultValue: 0 },
  { key: 'hips', label: 'Hông', min: -50, max: 50, defaultValue: 0 },
  { key: 'smooth', label: 'Mịn da', min: 0, max: 100, defaultValue: 0 },
  { key: 'brighten', label: 'Sáng da', min: 0, max: 100, defaultValue: 0 },
]

export const STABILIZE_LEVELS: { id: StabilizeLevel; label: string; desc: string }[] = [
  { id: 'recommended', label: 'Khuyến nghị', desc: 'Cân bằng giữa độ mượt và khung hình' },
  { id: 'minimal', label: 'Cắt tối thiểu', desc: 'Giữ tối đa góc quay gốc, giảm rung nhẹ' },
  { id: 'most_stable', label: 'Ổn định nhất', desc: 'Chống rung tối đa, tự thu phóng gọn viền' },
]

export const AI_REMIX_STYLES: { id: AiRemixStyle; label: string; preview: string }[] = [
  { id: 'none', label: 'Gốc', preview: 'transparent' },
  { id: 'anime', label: 'Anime', preview: '#f472b6' },
  { id: 'oil', label: 'Sơn dầu', preview: '#f59e0b' },
  { id: 'sketch', label: 'Phác thảo', preview: '#94a3b8' },
  { id: 'cyberpunk', label: 'Cyberpunk', preview: '#06b6d4' },
  { id: 'popart', label: 'Pop Art', preview: '#ec4899' },
  { id: 'pixel', label: 'Pixel Art', preview: '#8b5cf6' },
]

export const RELIGHT_PRESETS: { id: RelightPreset; label: string; color: string }[] = [
  { id: 'none', label: 'Không', color: 'transparent' },
  { id: 'warm-sunset', label: 'Hoàng hôn ấm', color: '#fb923c' },
  { id: 'studio-key', label: 'Ánh sáng Studio', color: '#fef3c7' },
  { id: 'neon-cyan', label: 'Neon Cyan', color: '#22d3ee' },
  { id: 'rim-pink', label: 'Viền hồng Rim', color: '#f472b6' },
  { id: 'soft-fill', label: 'Bù sáng dịu', color: '#e2e8f0' },
]

export const MIMIC_MOTION_PRESETS: { id: MimicMotionPreset; label: string }[] = [
  { id: 'none', label: 'Không' },
  { id: 'nod', label: 'Gật đầu nhẹ' },
  { id: 'sway', label: 'Đung đưa' },
  { id: 'bounce', label: 'Nhún nhịp' },
  { id: 'tilt', label: 'Nghiêng đầu' },
]

export const EXPRESSION_PRESETS: { id: ExpressionPreset; label: string }[] = [
  { id: 'none', label: 'Gốc' },
  { id: 'smile', label: 'Cười rạng rỡ' },
  { id: 'surprised', label: 'Ngạc nhiên' },
  { id: 'wink', label: 'Nháy mắt' },
  { id: 'cool', label: 'Lạnh lùng' },
]

export const TRANSLATOR_LANGUAGES: { code: string; label: string }[] = [
  { code: 'vi', label: 'Tiếng Việt' },
  { code: 'en', label: 'English' },
  { code: 'zh', label: '中文' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
]

export function hasActiveRetouchFace(clip: Clip): boolean {
  const r = clip.retouch
  if (!r) return clip.beautySmooth > 0
  if (clip.beautySmooth > 0 || r.smooth > 0) return true
  if (r.skinToneId !== 'none' && r.skinToneIntensity > 0) return true
  return (
    r.auto > 0 ||
    r.brighten > 0 ||
    r.clear > 0 ||
    r.darkCircles > 0 ||
    r.smileLines > 0 ||
    r.wrinkles > 0 ||
    r.whiteTeeth > 0 ||
    r.brightenEyes > 0
  )
}

export function hasActiveMakeup(clip: Clip): boolean {
  const m = clip.makeup
  if (!m) return false
  if (m.lookId !== 'none' && m.lookIntensity > 0) return true
  return (
    (m.lipstick.presetId !== 'none' && m.lipstick.intensity > 0) ||
    (m.blush.presetId !== 'none' && m.blush.intensity > 0) ||
    (m.eyeshadow.presetId !== 'none' && m.eyeshadow.intensity > 0) ||
    (m.eyelashes.presetId !== 'none' && m.eyelashes.intensity > 0) ||
    (m.eyeliner.presetId !== 'none' && m.eyeliner.intensity > 0) ||
    (m.eyebrows.presetId !== 'none' && m.eyebrows.intensity > 0) ||
    (m.contour.presetId !== 'none' && m.contour.intensity > 0) ||
    (m.highlight.presetId !== 'none' && m.highlight.intensity > 0) ||
    (m.freckles.presetId !== 'none' && m.freckles.intensity > 0) ||
    (m.pupils.presetId !== 'none' && m.pupils.intensity > 0)
  )
}

export function hasActiveReshape(clip: Clip): boolean {
  const rs = clip.reshape
  if (!rs) return false
  return Object.values(rs).some((v) => v !== 0)
}

export function hasActiveBody(clip: Clip): boolean {
  const b = clip.retouchBody
  if (!b) return false
  return Object.values(b).some((v) => v !== 0)
}

export function hasFaceExpressionOrEyeEffect(clip: Clip): boolean {
  return Boolean(
    (clip.eyeContact?.enabled && clip.eyeContact.intensity > 0) ||
      (clip.expression?.preset && clip.expression.preset !== 'none' && clip.expression.intensity > 0) ||
      (clip.lipSync?.enabled && clip.lipSync.intensity > 0)
  )
}

export function hasAnyBeautyEffect(clip: Clip): boolean {
  return (
    hasActiveRetouchFace(clip) ||
    hasActiveMakeup(clip) ||
    hasActiveReshape(clip) ||
    hasActiveBody(clip) ||
    hasFaceExpressionOrEyeEffect(clip)
  )
}

export function createResetBeautyPatch(): Pick<
  Clip,
  'beautySmooth' | 'retouchTarget' | 'retouch' | 'makeup' | 'reshape' | 'retouchBody'
> {
  return {
    beautySmooth: 0,
    retouchTarget: 'all',
    retouch: { ...DEFAULT_RETOUCH_FACE },
    makeup: structuredClone(DEFAULT_MAKEUP_CONFIG),
    reshape: { ...DEFAULT_RESHAPE_CONFIG },
    retouchBody: { ...DEFAULT_RETOUCH_BODY },
  }
}

export function getBeautySignature(clip: Clip): string {
  return JSON.stringify({
    t: clip.retouchTarget,
    bs: clip.beautySmooth,
    r: clip.retouch,
    m: clip.makeup,
    rs: clip.reshape,
    b: clip.retouchBody,
    ec: clip.eyeContact,
    ex: clip.expression,
    ls: clip.lipSync,
  })
}
