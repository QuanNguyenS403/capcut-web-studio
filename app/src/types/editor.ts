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

export type StabilizeLevel = 'recommended' | 'minimal' | 'most_stable'

export interface StabilizeConfig {
  enabled: boolean
  level: StabilizeLevel
  progress: number // 0..100
  status: 'idle' | 'analyzing' | 'ready' | 'error'
  cropScale: number // >= 1.0 auto crop zoom to avoid black borders
  cacheKey?: string
  errorMessage?: string
}

export type RetouchFaceTarget = 'all' | 'face1' | 'face2'
export type RetouchTabId = 'face' | 'makeup' | 'reshape' | 'body'

export interface RetouchFaceConfig {
  skinToneId: string // 'none' or preset id
  skinToneWarmth: number // -50..50, default 0
  skinToneIntensity: number // 0..100, default 70
  smooth: number // 0..100
  smileLines: number // 0..100
  darkCircles: number // 0..100
  brighten: number // 0..100
  whiteTeeth: number // 0..100
  clear: number // 0..100
  brightenEyes: number // 0..100
  wrinkles: number // 0..100
  auto: number // 0..100
}

export type LipstickFinish = 'matte' | 'velvet' | 'gloss'
export type BlushStyle = 'classic' | 'sunkissed' | 'lifted'

export interface MakeupCategorySetting {
  presetId: string
  color?: string
  intensity: number // 0..100
}

export interface MakeupConfig {
  lookId: string
  lookIntensity: number // 0..100, default 80
  lipstick: MakeupCategorySetting & { finish: LipstickFinish }
  blush: MakeupCategorySetting & { style: BlushStyle }
  eyeshadow: MakeupCategorySetting
  eyelashes: MakeupCategorySetting
  eyeliner: MakeupCategorySetting
  eyebrows: MakeupCategorySetting
  contour: MakeupCategorySetting
  highlight: MakeupCategorySetting
  freckles: MakeupCategorySetting
  pupils: MakeupCategorySetting
}

export interface ReshapeConfig {
  // Khuôn mặt (9)
  faceSlim: number // -50..50
  faceJaw: number // 0..100
  faceCheekbones: number // 0..100
  faceChinLength: number // -50..50
  faceShorten: number // 0..100
  faceLower: number // -50..50
  faceMiddle: number // -50..50
  faceUpper: number // -50..50
  faceHairline: number // -50..50
  // Mắt (4)
  eyeSize: number // 0..100
  eyeDistance: number // -50..50
  eyeInner: number // 0..100
  eyePosition: number // -50..50
  // Mũi (5)
  noseWidth: number // 0..100
  noseBridge: number // -50..50
  noseHeight: number // -50..50
  noseRoot: number // -50..50
  noseSize: number // -50..50
  // Miệng (3)
  mouthSize: number // -50..50
  mouthPosition: number // -50..50
  mouthSmile: number // -50..50
  // Chân mày (4)
  browDistance: number // -50..50
  browPosition: number // -50..50
  browShape: number // -50..50
  browTilt: number // -50..50
}

export interface RetouchBodyConfig {
  overall: number // -100..100
  head: number // 0..100
  neck: number // 0..100
  arms: number // 0..100
  shoulders: number // -50..50
  torso: number // 0..100
  waist: number // 0..100
  legs: number // 0..100
  chest: number // -50..50
  hips: number // -50..50
  smooth: number // 0..100
  brighten: number // 0..100
}

export interface VideoQualityConfig {
  enabled: boolean
  level: 'hd' | 'uhd'
  sharpen: number // 0..100
  denoise: number // 0..100
}

export interface ClipChangeBgConfig {
  mode: 'none' | 'color' | 'blur' | 'image'
  color: string
  blurAmount: number // 0..100
  imageSrc?: string
}

export interface AiRemoveRegion {
  id: string
  x: number // 0..100 (%)
  y: number // 0..100 (%)
  radius: number // 3..35 (% of min dimension)
}

export interface AiRemoveConfig {
  enabled: boolean
  regions: AiRemoveRegion[]
}

export interface AiExpandConfig {
  enabled: boolean
  mode: 'blur' | 'mirror'
  amount: number // 0..50 (%)
}

export type AiRemixStyle = 'none' | 'anime' | 'oil' | 'sketch' | 'cyberpunk' | 'popart' | 'pixel'

export interface AiRemixConfig {
  style: AiRemixStyle
  intensity: number // 0..100
}

export interface EyeContactConfig {
  enabled: boolean
  intensity: number // 0..100
}

export type RelightPreset = 'none' | 'warm-sunset' | 'studio-key' | 'neon-cyan' | 'rim-pink' | 'soft-fill'

export interface RelightConfig {
  enabled: boolean
  preset: RelightPreset
  intensity: number // 0..100
  angle: number // -180..180
}

export interface MotionBlurConfig {
  enabled: boolean
  blur: number // 0..100
  blend: number // 0..100
  direction: 'both' | 'forward' | 'backward'
}

export interface LipSyncConfig {
  enabled: boolean
  script: string
  intensity: number // 0..100
}

export type MimicMotionPreset = 'none' | 'nod' | 'sway' | 'bounce' | 'tilt'

export interface MimicMotionConfig {
  preset: MimicMotionPreset
  intensity: number // 0..100
}

export type ExpressionPreset = 'none' | 'smile' | 'surprised' | 'wink' | 'cool'

export interface ExpressionConfig {
  preset: ExpressionPreset
  intensity: number // 0..100
}

export interface VideoTranslatorConfig {
  enabled: boolean
  sourceLang: string
  targetLang: string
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
  beautySmooth: number // 0..100 (synced with retouch.smooth)
  stabilize: boolean // synced with stabilizeConfig.enabled
  stabilizeConfig: StabilizeConfig
  retouchTarget: RetouchFaceTarget
  retouch: RetouchFaceConfig
  makeup: MakeupConfig
  reshape: ReshapeConfig
  retouchBody: RetouchBodyConfig
  chromaKey: ChromaKeyConfig
  mask: MaskConfig
  videoQuality?: VideoQualityConfig
  changeBg?: ClipChangeBgConfig
  aiRemove?: AiRemoveConfig
  aiExpand?: AiExpandConfig
  aiRemix?: AiRemixConfig
  eyeContact?: EyeContactConfig
  relight?: RelightConfig
  motionBlur?: MotionBlurConfig
  lipSync?: LipSyncConfig
  mimicMotion?: MimicMotionConfig
  expression?: ExpressionConfig
  videoTranslator?: VideoTranslatorConfig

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
  enhanceVoice?: number // 0..100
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

export const DEFAULT_STABILIZE_CONFIG: StabilizeConfig = {
  enabled: false,
  level: 'recommended',
  progress: 0,
  status: 'idle',
  cropScale: 1,
}

export const DEFAULT_RETOUCH_FACE: RetouchFaceConfig = {
  skinToneId: 'none',
  skinToneWarmth: 0,
  skinToneIntensity: 70,
  smooth: 0,
  smileLines: 0,
  darkCircles: 0,
  brighten: 0,
  whiteTeeth: 0,
  clear: 0,
  brightenEyes: 0,
  wrinkles: 0,
  auto: 0,
}

export const DEFAULT_MAKEUP_CONFIG: MakeupConfig = {
  lookId: 'none',
  lookIntensity: 80,
  lipstick: { presetId: 'none', color: '#c84b59', intensity: 0, finish: 'velvet' },
  blush: { presetId: 'none', color: '#ee7b82', intensity: 0, style: 'classic' },
  eyeshadow: { presetId: 'none', color: '#8f5f4f', intensity: 0 },
  eyelashes: { presetId: 'none', color: '#1b1718', intensity: 0 },
  eyeliner: { presetId: 'none', color: '#1c181a', intensity: 0 },
  eyebrows: { presetId: 'none', color: '#46352d', intensity: 0 },
  contour: { presetId: 'none', color: '#7a5442', intensity: 0 },
  highlight: { presetId: 'none', color: '#fff5e6', intensity: 0 },
  freckles: { presetId: 'none', color: '#8f593b', intensity: 0 },
  pupils: { presetId: 'none', color: '#6b4c35', intensity: 0 },
}

export const DEFAULT_RESHAPE_CONFIG: ReshapeConfig = {
  faceSlim: 0,
  faceJaw: 0,
  faceCheekbones: 0,
  faceChinLength: 0,
  faceShorten: 0,
  faceLower: 0,
  faceMiddle: 0,
  faceUpper: 0,
  faceHairline: 0,
  eyeSize: 0,
  eyeDistance: 0,
  eyeInner: 0,
  eyePosition: 0,
  noseWidth: 0,
  noseBridge: 0,
  noseHeight: 0,
  noseRoot: 0,
  noseSize: 0,
  mouthSize: 0,
  mouthPosition: 0,
  mouthSmile: 0,
  browDistance: 0,
  browPosition: 0,
  browShape: 0,
  browTilt: 0,
}

export const DEFAULT_RETOUCH_BODY: RetouchBodyConfig = {
  overall: 0,
  head: 0,
  neck: 0,
  arms: 0,
  shoulders: 0,
  torso: 0,
  waist: 0,
  legs: 0,
  chest: 0,
  hips: 0,
  smooth: 0,
  brighten: 0,
}

export function createDefaultClip(partial: Partial<Clip> & Pick<Clip, 'id' | 'trackId' | 'name' | 'kind' | 'start' | 'duration'>): Clip {
  const rawBeauty = partial.retouch?.smooth ?? partial.beautySmooth ?? 0
  const rawStabEnabled = partial.stabilizeConfig?.enabled ?? partial.stabilize ?? false
  const stabilizeConfig: StabilizeConfig = {
    ...DEFAULT_STABILIZE_CONFIG,
    ...(partial.stabilizeConfig || {}),
    enabled: rawStabEnabled,
  }
  const retouch: RetouchFaceConfig = {
    ...DEFAULT_RETOUCH_FACE,
    ...(partial.retouch || {}),
    smooth: rawBeauty,
  }
  const makeup: MakeupConfig = {
    ...DEFAULT_MAKEUP_CONFIG,
    ...(partial.makeup || {}),
    lipstick: { ...DEFAULT_MAKEUP_CONFIG.lipstick, ...(partial.makeup?.lipstick || {}) },
    blush: { ...DEFAULT_MAKEUP_CONFIG.blush, ...(partial.makeup?.blush || {}) },
    eyeshadow: { ...DEFAULT_MAKEUP_CONFIG.eyeshadow, ...(partial.makeup?.eyeshadow || {}) },
    eyelashes: { ...DEFAULT_MAKEUP_CONFIG.eyelashes, ...(partial.makeup?.eyelashes || {}) },
    eyeliner: { ...DEFAULT_MAKEUP_CONFIG.eyeliner, ...(partial.makeup?.eyeliner || {}) },
    eyebrows: { ...DEFAULT_MAKEUP_CONFIG.eyebrows, ...(partial.makeup?.eyebrows || {}) },
    contour: { ...DEFAULT_MAKEUP_CONFIG.contour, ...(partial.makeup?.contour || {}) },
    highlight: { ...DEFAULT_MAKEUP_CONFIG.highlight, ...(partial.makeup?.highlight || {}) },
    freckles: { ...DEFAULT_MAKEUP_CONFIG.freckles, ...(partial.makeup?.freckles || {}) },
    pupils: { ...DEFAULT_MAKEUP_CONFIG.pupils, ...(partial.makeup?.pupils || {}) },
  }
  const reshape: ReshapeConfig = {
    ...DEFAULT_RESHAPE_CONFIG,
    ...(partial.reshape || {}),
  }
  const retouchBody: RetouchBodyConfig = {
    ...DEFAULT_RETOUCH_BODY,
    ...(partial.retouchBody || {}),
  }
  const chromaKey: ChromaKeyConfig = {
    enabled: false,
    color: '#00ff00',
    similarity: 35,
    smoothness: 15,
    spill: 20,
    ...(partial.chromaKey || {}),
  }
  const mask: MaskConfig = {
    shape: 'none',
    x: 0,
    y: 0,
    width: 65,
    height: 65,
    rotation: 0,
    feather: 10,
    invert: false,
    ...(partial.mask || {}),
  }
  const speed: SpeedConfig = {
    rate: 1,
    curveId: 'none',
    points: [{ x: 0, y: 1 }, { x: 0.5, y: 1 }, { x: 1, y: 1 }],
    reverse: false,
    ...(partial.speed || {}),
  }
  const adjustments: ColorAdjustment = {
    ...DEFAULT_ADJUSTMENTS,
    ...(partial.adjustments || {}),
  }
  const animation: ClipAnimation = {
    inId: 'none',
    inDuration: 0.5,
    outId: 'none',
    outDuration: 0.5,
    comboId: 'none',
    ...(partial.animation || {}),
  }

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
    filterIntensity: 85,
    effects: [],
    keyframes: [],
    volume: 100,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    noiseReduction: false,
    voiceIsolation: false,
    enhanceVoice: 0,
    audioEffect: 'none',
    retouchTarget: 'all',
    videoQuality: { enabled: false, level: 'hd', sharpen: 45, denoise: 25, ...(partial.videoQuality || {}) },
    changeBg: { mode: 'none', color: '#0f172a', blurAmount: 45, ...(partial.changeBg || {}) },
    aiRemove: { enabled: false, regions: [], ...(partial.aiRemove || {}) },
    aiExpand: { enabled: false, mode: 'blur', amount: 18, ...(partial.aiExpand || {}) },
    aiRemix: { style: 'none', intensity: 80, ...(partial.aiRemix || {}) },
    eyeContact: { enabled: false, intensity: 75, ...(partial.eyeContact || {}) },
    relight: { enabled: false, preset: 'none', intensity: 65, angle: 35, ...(partial.relight || {}) },
    motionBlur: { enabled: false, blur: 55, blend: 50, direction: 'both', ...(partial.motionBlur || {}) },
    lipSync: { enabled: false, script: '', intensity: 75, ...(partial.lipSync || {}) },
    mimicMotion: { preset: 'none', intensity: 65, ...(partial.mimicMotion || {}) },
    expression: { preset: 'none', intensity: 70, ...(partial.expression || {}) },
    videoTranslator: { enabled: false, sourceLang: 'vi', targetLang: 'en', ...(partial.videoTranslator || {}) },
    ...partial,
    beautySmooth: rawBeauty,
    stabilize: rawStabEnabled,
    stabilizeConfig,
    retouch,
    makeup,
    reshape,
    retouchBody,
    chromaKey,
    mask,
    speed,
    adjustments,
    animation,
  }
}
