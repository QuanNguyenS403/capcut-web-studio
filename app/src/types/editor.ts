export type AspectRatio = 'original' | '16:9' | '4:3' | '2:1' | '9:16' | '1:1' | '3:4' | '4:5' | '21:9'

export const PROJECT_SCHEMA_VERSION = 2
export const TIME_TICKS_PER_SEC = 1_000_000

export function secToTicks(sec: number): number {
  if (!Number.isFinite(sec)) return 0
  return Math.round(sec * TIME_TICKS_PER_SEC)
}

export function ticksToSec(ticks: number): number {
  if (!Number.isFinite(ticks)) return 0
  return Number((ticks / TIME_TICKS_PER_SEC).toFixed(6))
}

export function frameIndexAt(sec: number, fps: number): number {
  const safeFps = Math.max(1, fps || 30)
  return Math.max(0, Math.floor((sec + 1e-6) * safeFps))
}

export function frameTimeAt(frameIndex: number, fps: number): number {
  const safeFps = Math.max(1, fps || 30)
  return ticksToSec(Math.round((Math.max(0, frameIndex) / safeFps) * TIME_TICKS_PER_SEC))
}

export function clipContainsTime(start: number, duration: number, time: number): boolean {
  const t = secToTicks(time)
  const s = secToTicks(start)
  const e = s + Math.max(0, secToTicks(duration))
  return t >= s && t < e
}

export type TrackType = 'video' | 'overlay' | 'adjustment' | 'effect' | 'sticker' | 'text' | 'audio'

export type ClipKind = 'video' | 'image' | 'audio' | 'text' | 'sticker' | 'effect' | 'color' | 'adjustment'

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'difference'

export type MaskShape = 'none' | 'linear' | 'mirror' | 'circle' | 'rect' | 'star' | 'heart'

export type AudioEffectPreset =
  | 'none'
  | 'chipmunk'
  | 'robot'
  | 'deep'
  | 'telephone'
  | 'echo'
  | 'radio'
  | 'lofi'

export type KeyframeProperty =
  | 'x'
  | 'y'
  | 'scale'
  | 'rotation'
  | 'opacity'
  | 'volume'
  | 'brightness'
  | 'contrast'
  | 'saturation'

export interface Keyframe {
  id: string
  time: number // relative to clip start (seconds)
  property: KeyframeProperty
  value: number
  easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out'
}

export interface ClipAnimation {
  inId: string
  inDuration: number
  outId: string
  outDuration: number
  comboId: string
}

export interface ClipTransition {
  id: string
  name: string
  duration: number
}

export interface ChromaKeyConfig {
  enabled: boolean
  color: string
  similarity: number // 0..100
  smoothness: number // 0..100
  spill: number // 0..100
}

export interface MaskConfig {
  shape: MaskShape
  x: number // -100..100
  y: number // -100..100
  width: number // 5..100
  height: number // 5..100
  rotation: number // -180..180
  feather: number // 0..100
  invert: boolean
}

export interface ColorAdjustment {
  brightness: number // -100..100
  contrast: number // -100..100
  saturation: number // -100..100
  exposure: number // -100..100
  highlights: number // -100..100
  shadows: number // -100..100
  temperature: number // -100..100
  tint: number // -100..100
  hue: number // -180..180
  sharpen: number // 0..100
  fade: number // 0..100
  vignette: number // 0..100
  grain: number // 0..100
  blur: number // 0..100
}

export interface SpeedConfig {
  rate: number // 0.1..10
  curveId: string // 'none' | 'montage' | 'hero' | 'bullet' | 'jump-cut' | 'flash-in' | 'flash-out' | 'custom'
  points: { x: number; y: number }[] // normalized x: 0..1, y: 0.1..5
  reverse: boolean
}

export interface TextStyleConfig {
  content: string
  fontFamily: string
  fontSize: number
  fontWeight: number
  italic: boolean
  align: 'left' | 'center' | 'right'
  color: string
  strokeColor: string
  strokeWidth: number
  shadowColor: string
  shadowBlur: number
  shadowOffsetX: number
  shadowOffsetY: number
  bgEnabled: boolean
  bgColor: string
  bgOpacity: number
  bgRadius: number
  bgPadding: number
  letterSpacing: number
  lineHeight: number
}

export interface AppliedEffect {
  instanceId: string
  effectId: string
  name: string
  kind: 'filter' | 'effect' | 'transition' | 'audio'
  intensity: number // 0..100
  params: Record<string, number | string>
}

export interface Clip {
  id: string
  trackId: string
  name: string
  kind: ClipKind
  mediaId?: string
  src?: string
  start: number // seconds on timeline
  duration: number // seconds on timeline
  sourceStart: number // trim offset in source media
  sourceDuration?: number
  durationVerified?: boolean
  color?: string

  // Transform & Compositing
  x: number // -500..500 (normalized offset % of canvas half-width, 0=center)
  y: number
  scale: number // 10..400 (%)
  rotation: number // -360..360
  flipH: boolean
  flipV: boolean
  opacity: number // 0..100
  blendMode: BlendMode
  cornerRadius: number // 0..50 (%)

  // Crop
  cropLeft: number // 0..45 (%)
  cropRight: number
  cropTop: number
  cropBottom: number

  // Enhance & Cutout
  smartCutout: boolean
  beautySmooth: number // 0..100
  stabilize: boolean
  chromaKey: ChromaKeyConfig
  mask: MaskConfig

  // Speed & Time
  speed: SpeedConfig

  // Color & Effects
  adjustments: ColorAdjustment
  filterId?: string
  filterIntensity: number
  effects: AppliedEffect[]
  transitionIn?: ClipTransition
  animation: ClipAnimation
  keyframes: Keyframe[]

  // Audio
  volume: number // 0..200
  muted: boolean
  fadeIn: number // seconds
  fadeOut: number // seconds
  noiseReduction: boolean
  voiceIsolation: boolean
  audioEffect: AudioEffectPreset
  waveform?: number[]

  // Text & Sticker
  text?: TextStyleConfig
  stickerId?: string
  stickerSvg?: string

  // Compound & Motion Tracking
  compoundChildren?: Clip[]
  motionTrack?: {
    targetX: number
    targetY: number
    boxSize: number
    tracked: boolean
    keyframeCount?: number
  }
}

export interface Track {
  id: string
  name: string
  type: TrackType
  muted: boolean
  hidden: boolean
  locked: boolean
  clips: Clip[]
}

export interface TimelineTransition {
  id: string
  trackId: string
  leftClipId: string
  rightClipId: string
  transitionId: string
  name: string
  duration: number
}

export interface MediaAsset {
  id: string
  name: string
  kind: 'video' | 'image' | 'audio'
  src: string
  duration: number
  durationVerified?: boolean
  width?: number
  height?: number
  thumbnail?: string
  waveform?: number[]
  storedLocally?: boolean
  origin?: 'uploaded' | 'generated' | 'demo'
  status?: 'reading' | 'ready' | 'error'
  uploadStatus?: 'local-only' | 'uploading' | 'synced' | 'error'
  uploadProgress?: number
  fileSize?: number
  errorMessage?: string
  hasAudio?: boolean
  createdAt: string
}

export interface BeatMarker {
  id: string
  time: number
  label: string
  color: string
}

export interface TranscriptWord {
  id: string
  text: string
  start: number
  end: number
  markedForCut?: boolean
}

export interface Project {
  id: string
  schemaVersion?: number
  revision?: number
  name: string
  aspectRatio: AspectRatio
  width: number
  height: number
  originalWidth?: number
  originalHeight?: number
  fps: number
  tracks: Track[]
  media: MediaAsset[]
  markers: BeatMarker[]
  transitions?: TimelineTransition[]
  transcript?: TranscriptWord[]
  updatedAt: string
  importedFromCapCut?: boolean
  thumbnail?: string
  canvasBgMode?: 'color' | 'blur'
  canvasBgColor?: string
  recentBgColors?: string[]
  brandColors?: string[]
  unknownFields?: Record<string, unknown>
}

export interface UiPreferences {
  uiMode: 'capcut-vn' | 'legacy'
  theme: 'light' | 'dark'
  language: 'vi' | 'en'
  sidebarCollapsed: boolean
}

export const DEFAULT_UI_PREFS: UiPreferences = {
  uiMode: 'capcut-vn',
  theme: 'light',
  language: 'vi',
  sidebarCollapsed: false,
}

export const PRIMARY_ASPECT_RATIOS: AspectRatio[] = ['original', '16:9', '4:3', '2:1', '9:16', '1:1', '3:4']
export const EXTENDED_ASPECT_RATIOS: AspectRatio[] = ['4:5', '21:9']

export const ASPECT_RATIOS: Record<AspectRatio, { label: string; viLabel: string; width: number; height: number }> = {
  original: { label: 'Original', viLabel: 'Gốc', width: 1920, height: 1080 },
  '16:9': { label: '16:9 Landscape', viLabel: '16:9 Ngang', width: 1920, height: 1080 },
  '4:3': { label: '4:3 Classic', viLabel: '4:3 Cổ điển', width: 1440, height: 1080 },
  '2:1': { label: '2:1 Univisium', viLabel: '2:1 Rộng', width: 2160, height: 1080 },
  '9:16': { label: '9:16 TikTok / Reels', viLabel: '9:16 Dọc', width: 1080, height: 1920 },
  '1:1': { label: '1:1 Square', viLabel: '1:1 Vuông', width: 1080, height: 1080 },
  '3:4': { label: '3:4 Portrait', viLabel: '3:4 Chân dung', width: 1080, height: 1440 },
  '4:5': { label: '4:5 Portrait', viLabel: '4:5 Dọc 4:5', width: 1080, height: 1350 },
  '21:9': { label: '21:9 Cinema', viLabel: '21:9 Điện ảnh', width: 2560, height: 1080 },
}

export const DEFAULT_ADJUSTMENTS: ColorAdjustment = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  highlights: 0,
  shadows: 0,
  temperature: 0,
  tint: 0,
  hue: 0,
  sharpen: 0,
  fade: 0,
  vignette: 0,
  grain: 0,
  blur: 0,
}

export const DEFAULT_TEXT_STYLE: TextStyleConfig = {
  content: 'CapCut Pro Studio',
  fontFamily: 'Inter Variable, sans-serif',
  fontSize: 64,
  fontWeight: 800,
  italic: false,
  align: 'center',
  color: '#ffffff',
  strokeColor: '#000000',
  strokeWidth: 4,
  shadowColor: 'rgba(0,0,0,0.65)',
  shadowBlur: 12,
  shadowOffsetX: 0,
  shadowOffsetY: 4,
  bgEnabled: false,
  bgColor: '#000000',
  bgOpacity: 65,
  bgRadius: 12,
  bgPadding: 18,
  letterSpacing: 0,
  lineHeight: 1.2,
}

export function createDefaultClip(partial: Partial<Clip> & Pick<Clip, 'id' | 'trackId' | 'name' | 'kind' | 'start' | 'duration'>): Clip {
  return {
    sourceStart: 0,
    x: 0,
    y: 0,
    scale: 100,
    rotation: 0,
    flipH: false,
    flipV: false,
    opacity: 100,
    blendMode: 'normal',
    cornerRadius: 0,
    cropLeft: 0,
    cropRight: 0,
    cropTop: 0,
    cropBottom: 0,
    smartCutout: false,
    beautySmooth: 0,
    stabilize: false,
    chromaKey: { enabled: false, color: '#00ff00', similarity: 35, smoothness: 15, spill: 20 },
    mask: { shape: 'none', x: 0, y: 0, width: 65, height: 65, rotation: 0, feather: 10, invert: false },
    speed: { rate: 1, curveId: 'none', points: [{ x: 0, y: 1 }, { x: 0.5, y: 1 }, { x: 1, y: 1 }], reverse: false },
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    filterIntensity: 85,
    effects: [],
    animation: { inId: 'none', inDuration: 0.5, outId: 'none', outDuration: 0.5, comboId: 'none' },
    keyframes: [],
    volume: 100,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    noiseReduction: false,
    voiceIsolation: false,
    audioEffect: 'none',
    ...partial,
  }
}
