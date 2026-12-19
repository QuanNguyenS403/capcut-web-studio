import rawCatalog from '../data/concat_catalog.json'

export interface CatalogEffectParam {
  key: string
  label: string
  min: number
  max: number
  default: number
  step: number
  unit: string
  options?: string[] | null
}

export interface CatalogEffect {
  id: string
  name: string
  kind: 'filter' | 'effect' | 'transition' | 'audio' | string
  category: string
  order: number
  intensityKey?: string | null
  description: string
  params: CatalogEffectParam[]
  hasLut?: boolean
  hasShader?: boolean
}

export interface CatalogTextPreset {
  id: string
  name: string
  language: string
  order: number
  style: Record<string, unknown>
}

export interface AnimationPreset {
  id: string
  name: string
  group: 'in' | 'out' | 'combo'
  description: string
}

export interface SpeedCurvePreset {
  id: string
  name: string
  points: { x: number; y: number }[]
}

export interface StickerPreset {
  id: string
  name: string
  category: 'Badge' | 'Social' | 'Shape' | 'Neon' | 'Arrow'
  svg: string
}

export const CONCAT_EFFECTS: CatalogEffect[] = (rawCatalog.effects || []) as CatalogEffect[]
export const CONCAT_TEXT_PRESETS: CatalogTextPreset[] = (rawCatalog.textPresets || []) as CatalogTextPreset[]

export const FILTER_PRESETS = CONCAT_EFFECTS.filter((e) => e.kind === 'filter')

export const VIDEO_EFFECT_PRESETS = CONCAT_EFFECTS.filter((e) => e.kind === 'effect')

export const TRANSITION_PRESETS: CatalogEffect[] = [
  ...CONCAT_EFFECTS.filter((e) => e.kind === 'transition'),
  ...(CONCAT_EFFECTS.filter((e) => e.kind === 'transition').length < 8
    ? [
        { id: 'capcut.cross-dissolve', name: 'Cross Dissolve', kind: 'transition', category: 'Basic', order: 1, description: 'Smooth opacity blend between clips', params: [] },
        { id: 'capcut.flash-white', name: 'White Flash', kind: 'transition', category: 'Light', order: 2, description: 'Bright camera flash cut', params: [] },
        { id: 'capcut.whip-left', name: 'Whip Pan Left', kind: 'transition', category: 'Movement', order: 3, description: 'Fast horizontal whip motion', params: [] },
        { id: 'capcut.whip-right', name: 'Whip Pan Right', kind: 'transition', category: 'Movement', order: 4, description: 'Fast right slide whip', params: [] },
        { id: 'capcut.zoom-in', name: 'Zoom In Cut', kind: 'transition', category: 'Movement', order: 5, description: 'Dynamic punch-in zoom', params: [] },
        { id: 'capcut.glitch-cut', name: 'Glitch Cut', kind: 'transition', category: 'Glitch', order: 6, description: 'RGB split digital cut', params: [] },
        { id: 'capcut.clock-wipe', name: 'Clock Wipe', kind: 'transition', category: 'Wipe', order: 7, description: 'Radial clock sweep', params: [] },
        { id: 'capcut.spin-blur', name: 'Spin Cut', kind: 'transition', category: 'Movement', order: 8, description: '360° rotational transition', params: [] },
      ]
    : []),
]

export const ANIMATION_PRESETS: AnimationPreset[] = [
  { id: 'none', name: 'None', group: 'in', description: 'No entrance animation' },
  { id: 'fade-in', name: 'Fade In', group: 'in', description: 'Smooth opacity reveal' },
  { id: 'zoom-in', name: 'Zoom In', group: 'in', description: 'Scale up smoothly' },
  { id: 'mini-zoom', name: 'Mini Zoom', group: 'in', description: 'Subtle cinematic zoom' },
  { id: 'slide-up', name: 'Slide Up', group: 'in', description: 'Rise from bottom' },
  { id: 'slide-down', name: 'Slide Down', group: 'in', description: 'Drop from top' },
  { id: 'slide-left', name: 'Slide Left', group: 'in', description: 'Enter from right' },
  { id: 'slide-right', name: 'Slide Right', group: 'in', description: 'Enter from left' },
  { id: 'pop-bounce', name: 'Pop Bounce', group: 'in', description: 'Spring overshoot pop' },
  { id: 'spin-in', name: 'Spin In', group: 'in', description: 'Rotate & scale in' },

  { id: 'none', name: 'None', group: 'out', description: 'No exit animation' },
  { id: 'fade-out', name: 'Fade Out', group: 'out', description: 'Smooth fade away' },
  { id: 'zoom-out', name: 'Zoom Out', group: 'out', description: 'Shrink out' },
  { id: 'slide-out-left', name: 'Slide Left', group: 'out', description: 'Exit to left' },
  { id: 'slide-out-right', name: 'Slide Right', group: 'out', description: 'Exit to right' },
  { id: 'slide-out-down', name: 'Drop Out', group: 'out', description: 'Drop downward' },
  { id: 'spin-out', name: 'Spin Out', group: 'out', description: 'Spin & shrink' },

  { id: 'none', name: 'None', group: 'combo', description: 'No loop motion' },
  { id: 'pulse', name: 'Beat Pulse', group: 'combo', description: 'Rhythmic scale pulse' },
  { id: 'float', name: 'Gentle Float', group: 'combo', description: 'Smooth levitation' },
  { id: 'shake', name: 'Camera Shake', group: 'combo', description: 'Handheld energy shake' },
  { id: 'wobble', name: 'Wobble Tilt', group: 'combo', description: 'Playful tilt oscillation' },
  { id: 'pendulum', name: 'Pendulum', group: 'combo', description: 'Swinging motion' },
  { id: 'glitch-jitter', name: 'Glitch Jitter', group: 'combo', description: 'Micro digital jitter' },
]

export const SPEED_CURVE_PRESETS: SpeedCurvePreset[] = [
  { id: 'none', name: 'Normal (1x)', points: [{ x: 0, y: 1 }, { x: 0.5, y: 1 }, { x: 1, y: 1 }] },
  { id: 'montage', name: 'Montage', points: [{ x: 0, y: 2.2 }, { x: 0.35, y: 0.4 }, { x: 0.7, y: 0.4 }, { x: 1, y: 2.5 }] },
  { id: 'hero', name: 'Hero', points: [{ x: 0, y: 2.8 }, { x: 0.45, y: 0.3 }, { x: 0.65, y: 0.3 }, { x: 1, y: 2.8 }] },
  { id: 'bullet', name: 'Bullet', points: [{ x: 0, y: 3.5 }, { x: 0.3, y: 0.25 }, { x: 0.8, y: 0.25 }, { x: 1, y: 3.2 }] },
  { id: 'jump-cut', name: 'Jump Cut', points: [{ x: 0, y: 1.8 }, { x: 0.25, y: 0.6 }, { x: 0.5, y: 2.4 }, { x: 0.75, y: 0.5 }, { x: 1, y: 1.8 }] },
  { id: 'flash-in', name: 'Flash In', points: [{ x: 0, y: 4.0 }, { x: 0.3, y: 1.0 }, { x: 1, y: 1.0 }] },
  { id: 'flash-out', name: 'Flash Out', points: [{ x: 0, y: 1.0 }, { x: 0.7, y: 1.0 }, { x: 1, y: 4.0 }] },
]

export const STICKER_PRESETS: StickerPreset[] = [
  {
    id: 'stk-subscribe',
    name: 'Subscribe Pill',
    category: 'Social',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 96"><rect x="4" y="4" width="312" height="88" rx="44" fill="#ef4444" stroke="#ffffff" stroke-width="5"/><polygon points="52,30 52,66 84,48" fill="#ffffff"/><text x="104" y="60" font-family="Inter, sans-serif" font-weight="900" font-size="34" fill="#ffffff">SUBSCRIBE</text></svg>`,
  },
  {
    id: 'stk-live',
    name: 'LIVE Badge',
    category: 'Badge',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 90"><rect x="4" y="4" width="212" height="82" rx="18" fill="#dc2626" stroke="#fecaca" stroke-width="4"/><circle cx="48" cy="45" r="14" fill="#ffffff"/><text x="80" y="58" font-family="Inter, sans-serif" font-weight="900" font-size="40" fill="#ffffff">LIVE</text></svg>`,
  },
  {
    id: 'stk-star-burst',
    name: 'Gold Star',
    category: 'Shape',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180"><polygon points="90,10 114,62 170,68 128,107 140,164 90,136 40,164 52,107 10,68 66,62" fill="#facc15" stroke="#fef08a" stroke-width="6" stroke-linejoin="round"/></svg>`,
  },
  {
    id: 'stk-heart',
    name: 'Neon Heart',
    category: 'Neon',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180"><path d="M90 154 C90 154 20 110 20 60 C20 34 40 18 62 18 C76 18 85 26 90 36 C95 26 104 18 118 18 C140 18 160 34 160 60 C160 110 90 154 90 154 Z" fill="#ec4899" stroke="#fbcfe8" stroke-width="6"/></svg>`,
  },
  {
    id: 'stk-arrow',
    name: 'Neon Arrow',
    category: 'Arrow',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 120"><path d="M16 60 L150 60 M115 24 L175 60 L115 96" fill="none" stroke="#22d3ee" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  },
  {
    id: 'stk-rec',
    name: 'REC Frame',
    category: 'Badge',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><path d="M12 45 L12 12 L45 12 M275 12 L308 12 L308 45 M12 135 L12 168 L45 168 M275 168 L308 168 L308 135" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round"/><circle cx="42" cy="42" r="10" fill="#ef4444"/><text x="62" y="50" font-family="monospace" font-weight="800" font-size="24" fill="#ffffff">REC 4K</text></svg>`,
  },
  {
    id: 'stk-pro',
    name: '100% Free Badge',
    category: 'Badge',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 90"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#06b6d4"/><stop offset="100%" stop-color="#8b5cf6"/></linearGradient></defs><rect x="4" y="4" width="232" height="82" rx="20" fill="url(#g)"/><text x="120" y="57" text-anchor="middle" font-family="Inter, sans-serif" font-weight="900" font-size="32" fill="#ffffff">PRO UNLOCKED</text></svg>`,
  },
  {
    id: 'stk-flame',
    name: 'Trending Fire',
    category: 'Neon',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180"><path d="M95 14 C122 44 146 72 146 108 C146 142 122 166 90 166 C58 166 34 142 34 108 C34 86 46 68 58 54 C58 70 68 78 76 78 C66 56 76 32 95 14 Z" fill="#f97316" stroke="#fde047" stroke-width="5"/></svg>`,
  },
]

export const SFX_CATALOG = [
  { id: 'sfx-whoosh', name: 'Cinematic Whoosh', category: 'Transition', duration: 0.9 },
  { id: 'sfx-impact', name: 'Sub Bass Impact', category: 'Hit', duration: 1.4 },
  { id: 'sfx-pop', name: 'Bubble Pop', category: 'UI', duration: 0.35 },
  { id: 'sfx-glitch', name: 'Digital Glitch Zap', category: 'Glitch', duration: 0.65 },
  { id: 'sfx-bell', name: 'Notification Ding', category: 'UI', duration: 0.8 },
  { id: 'sfx-riser', name: 'Tension Riser', category: 'Transition', duration: 2.0 },
  { id: 'sfx-shutter', name: 'Camera Shutter', category: 'Photo', duration: 0.3 },
  { id: 'sfx-lofi-beat', name: 'Lo-Fi Chill Beat Loop', category: 'Music', duration: 8.0 },
  { id: 'sfx-synth-wave', name: 'Cyber Synth Pulse', category: 'Music', duration: 8.0 },
]

export function getFilterCss(filterId?: string, intensity = 100): string {
  if (!filterId) return ''
  const t = Math.max(0, Math.min(1, intensity / 100))
  const id = filterId.toLowerCase()
  const lerp = (base: number, target: number) => (base + (target - base) * t).toFixed(3)

  if (id.includes('noir') || id.includes('mono') || id.includes('bw') || id.includes('silver')) {
    return `grayscale(${lerp(0, 1)}) contrast(${lerp(1, 1.32)}) brightness(${lerp(1, 0.96)})`
  }
  if (id.includes('teal') || id.includes('cyber') || id.includes('neon') || id.includes('city')) {
    return `contrast(${lerp(1, 1.25)}) saturate(${lerp(1, 1.45)}) hue-rotate(${(14 * t).toFixed(1)}deg)`
  }
  if (id.includes('warm') || id.includes('autumn') || id.includes('bronze') || id.includes('golden') || id.includes('sunset')) {
    return `sepia(${lerp(0, 0.35)}) saturate(${lerp(1, 1.35)}) brightness(${lerp(1, 1.06)})`
  }
  if (id.includes('cool') || id.includes('aqua') || id.includes('ice') || id.includes('blue')) {
    return `saturate(${lerp(1, 1.18)}) hue-rotate(${(-18 * t).toFixed(1)}deg) brightness(${lerp(1, 1.04)})`
  }
  if (id.includes('vhs') || id.includes('retro') || id.includes('vintage') || id.includes('sepia')) {
    return `sepia(${lerp(0, 0.42)}) contrast(${lerp(1, 1.15)}) saturate(${lerp(1, 1.3)})`
  }
  if (id.includes('bleach')) {
    return `saturate(${lerp(1, 0.55)}) contrast(${lerp(1, 1.45)}) brightness(${lerp(1, 0.95)})`
  }
  if (id.includes('vivid') || id.includes('pop') || id.includes('bright') || id.includes('hdr')) {
    return `contrast(${lerp(1, 1.22)}) saturate(${lerp(1, 1.5)}) brightness(${lerp(1, 1.08)})`
  }
  if (id.includes('pastel') || id.includes('clean') || id.includes('blush') || id.includes('soft')) {
    return `brightness(${lerp(1, 1.1)}) contrast(${lerp(1, 0.92)}) saturate(${lerp(1, 1.15)})`
  }
  // Generic cinematic LUT curve
  return `contrast(${lerp(1, 1.14)}) saturate(${lerp(1, 1.22)})`
}
