import React, { useState } from 'react'
import {
  Activity,
  AudioWaveform,
  Crosshair,
  Diamond,
  FlipHorizontal2,
  FlipVertical2,
  Gauge,
  Layers,
  Palette,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Video,
  Volume2,
  Wand2,
  X,
} from 'lucide-react'
import { ANIMATION_PRESETS, FILTER_PRESETS, SPEED_CURVE_PRESETS } from '../../engine/catalog'
import { STABILIZE_LEVELS } from '../../engine/retouchCatalog'
import { TEXT_EFFECT_PRESETS } from './AssetSidebar'
import { RetouchPanel } from './RetouchPanel'
import {
  ASPECT_RATIOS,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_STABILIZE_CONFIG,
  DEFAULT_TEXT_STYLE,
  type AspectRatio,
  type AudioEffectPreset,
  type BlendMode,
  type Clip,
  type ColorAdjustment,
  type KeyframeProperty,
  type MaskShape,
  type Project,
  type StabilizeLevel,
  type UiPreferences,
} from '../../types/editor'

type LegacyInspectorTab = 'video' | 'speed' | 'animation' | 'adjust' | 'audio' | 'text' | 'tracking'
export type CapCutPropertyGroup = 'basic' | 'background' | 'smart' | 'animation' | 'audio' | 'speed' | 'text' | 'tracking'

interface InspectorPanelProps {
  clip: Clip | null
  project?: Project
  uiPrefs?: UiPreferences
  playheadTime: number
  trackingBusy?: boolean
  embedded?: boolean
  activeGroup?: CapCutPropertyGroup | null
  onChangeActiveGroup?: (group: CapCutPropertyGroup | null) => void
  onBeginUndoStep?: () => void
  onUpdateClip: (clipId: string, patch: Partial<Clip>) => void
  onUpdateProject?: (patch: Partial<Project>) => void
  onToggleKeyframe: (clipId: string, property: KeyframeProperty, value: number) => void
  onRemoveEffect: (clipId: string, instanceId: string) => void
  onTrackClipMotion?: (clipId: string, targetX: number, targetY: number, boxSize: number) => void
  onClearMotionTrack?: (clipId: string) => void
  onAnalyzeClipBeats?: (clip: Clip) => void
  onSpeakTextClip?: (clip: Clip) => void
  compareRetouchOriginal?: boolean
  onToggleCompareRetouch?: (val: boolean) => void
  onToggleStabilize?: (clip: Clip, enabled: boolean, level?: StabilizeLevel) => void
  onApplyBeautyToAllClips?: (sourceClip: Clip) => void
}

const SliderRow: React.FC<{
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  keyframeActive?: boolean
  onKeyframe?: () => void
  onChange: (val: number) => void
}> = ({ label, value, min, max, step = 1, unit = '', keyframeActive, onKeyframe, onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span className="opacity-85">{label}</span>
      <div className="flex items-center gap-1.5">
        <span className="font-mono opacity-75">
          {value}
          {unit}
        </span>
        {onKeyframe && (
          <button
            type="button"
            onClick={onKeyframe}
            title="Thêm / xóa keyframe tại đầu phát"
            className={`cursor-pointer p-0.5 rounded transition-colors ${
              keyframeActive ? 'text-[#00C4CC]' : 'opacity-40 hover:opacity-85'
            }`}
          >
            <Diamond className={`w-3 h-3 ${keyframeActive ? 'fill-[#00C4CC]' : ''}`} />
          </button>
        )}
      </div>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full accent-[#00C4CC] h-1.5 rounded-lg cursor-pointer"
    />
  </div>
)

function getDefaultLegacyTabForKind(kind: Clip['kind']): LegacyInspectorTab {
  if (kind === 'text') return 'text'
  if (kind === 'audio') return 'audio'
  if (kind === 'adjustment') return 'adjust'
  return 'video'
}

function getLegacyTabsForClip(clip: Clip): { id: LegacyInspectorTab; label: string; icon: React.ComponentType<{ className?: string }> }[] {
  if (clip.kind === 'text') {
    return [
      { id: 'text', label: 'Text', icon: Type },
      { id: 'video', label: 'Video', icon: Video },
      { id: 'animation', label: 'Anim', icon: Sparkles },
      { id: 'tracking', label: 'Track', icon: Crosshair },
    ]
  }
  if (clip.kind === 'audio') {
    return [
      { id: 'audio', label: 'Basic', icon: AudioWaveform },
      { id: 'speed', label: 'Speed', icon: Gauge },
    ]
  }
  if (clip.kind === 'adjustment') {
    return [{ id: 'adjust', label: 'Adjust', icon: Palette }]
  }
  return [
    { id: 'video', label: 'Video', icon: Video },
    ...(clip.kind === 'video' ? [{ id: 'audio' as const, label: 'Audio', icon: AudioWaveform }] : []),
    { id: 'speed', label: 'Speed', icon: Gauge },
    { id: 'animation', label: 'Anim', icon: Sparkles },
    { id: 'tracking', label: 'Track', icon: Crosshair },
    { id: 'adjust', label: 'Adjust', icon: Palette },
  ]
}

function getCapCutGroupsForClip(clip: Clip): { id: CapCutPropertyGroup; label: string; icon: React.ComponentType<{ className?: string }> }[] {
  if (clip.kind === 'image' || clip.kind === 'color' || clip.kind === 'sticker') {
    // Section 4.2 & G09: Image has 4 groups (Cơ bản, Nền, Công cụ thông minh, Hiệu ứng động), NO Speed/Track!
    return [
      { id: 'basic', label: 'Cơ bản', icon: Sliders },
      { id: 'background', label: 'Nền', icon: Layers },
      { id: 'smart', label: 'Thông minh', icon: Wand2 },
      { id: 'animation', label: 'Hiệu ứng động', icon: Sparkles },
    ]
  }
  if (clip.kind === 'text') {
    return [
      { id: 'text', label: 'Văn bản', icon: Type },
      { id: 'basic', label: 'Cơ bản', icon: Sliders },
      { id: 'animation', label: 'Hiệu ứng động', icon: Sparkles },
    ]
  }
  if (clip.kind === 'audio') {
    return [
      { id: 'audio', label: 'Âm thanh', icon: AudioWaveform },
      { id: 'speed', label: 'Tốc độ', icon: Gauge },
    ]
  }
  if (clip.kind === 'adjustment' || clip.kind === 'effect') {
    return [{ id: 'basic', label: 'Điều chỉnh', icon: Palette }]
  }
  // Video clip
  return [
    { id: 'basic', label: 'Cơ bản', icon: Sliders },
    { id: 'background', label: 'Nền', icon: Layers },
    { id: 'smart', label: 'Thông minh', icon: Wand2 },
    { id: 'animation', label: 'Hiệu ứng động', icon: Sparkles },
    { id: 'audio', label: 'Âm thanh', icon: AudioWaveform },
    { id: 'speed', label: 'Tốc độ', icon: Gauge },
    { id: 'tracking', label: 'Theo dõi', icon: Crosshair },
  ]
}

const RECOMMENDED_BG_COLORS = ['#000000', '#FFFFFF', '#090C14', '#EFF3F5', '#00C4CC', '#1E293B', '#F43F5E', '#F59E0B']

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  clip,
  project,
  uiPrefs,
  playheadTime,
  trackingBusy = false,
  embedded = false,
  activeGroup: controlledGroup,
  onChangeActiveGroup,
  onBeginUndoStep,
  onUpdateClip,
  onUpdateProject,
  onToggleKeyframe,
  onRemoveEffect,
  onTrackClipMotion,
  onClearMotionTrack,
  onAnalyzeClipBeats,
  onSpeakTextClip,
  compareRetouchOriginal,
  onToggleCompareRetouch,
  onToggleStabilize,
  onApplyBeautyToAllClips,
}) => {
  const isLegacy = uiPrefs?.uiMode === 'legacy'
  const [internalCompareBefore, setInternalCompareBefore] = useState(false)
  const compareBefore = compareRetouchOriginal ?? internalCompareBefore
  const handleToggleCompare = (val: boolean) => {
    setInternalCompareBefore(val)
    onToggleCompareRetouch?.(val)
  }

  const [legacyTab, setLegacyTab] = useState<LegacyInspectorTab>(() => (clip ? getDefaultLegacyTabForKind(clip.kind) : 'video'))
  const [internalGroup, setInternalGroup] = useState<CapCutPropertyGroup | null>(null)
  const activeGroup = controlledGroup !== undefined ? controlledGroup : internalGroup
  const setActiveGroup = (g: CapCutPropertyGroup | null) => {
    setInternalGroup(g)
    onChangeActiveGroup?.(g)
  }

  const [prevClipKey, setPrevClipKey] = useState<string | null>(() => (clip ? `${clip.id}:${clip.kind}` : null))
  const [videoSub, setVideoSub] = useState<'basic' | 'cutout' | 'mask' | 'enhance'>('basic')
  const [colorSub, setColorSub] = useState<'basic' | 'hsl' | 'curves'>('basic')
  const [animSub, setAnimSub] = useState<'in' | 'out' | 'combo'>('in')
  const [trackTargetX, setTrackTargetX] = useState(0)
  const [trackTargetY, setTrackTargetY] = useState(0)
  const [trackBoxSize, setTrackBoxSize] = useState(16)
  const [smartExpandNote, setSmartExpandNote] = useState(false)

  const clipKey = clip ? `${clip.id}:${clip.kind}` : null
  if (clipKey !== prevClipKey) {
    setPrevClipKey(clipKey)
    if (clip) {
      setLegacyTab(getDefaultLegacyTabForKind(clip.kind))
      setVideoSub('basic')
      setTrackTargetX(clip.motionTrack?.targetX ?? clip.x)
      setTrackTargetY(clip.motionTrack?.targetY ?? clip.y)
      setTrackBoxSize(clip.motionTrack?.boxSize ?? 16)
      if (!isLegacy && activeGroup) {
        const valid = getCapCutGroupsForClip(clip)
        if (!valid.some((g) => g.id === activeGroup)) {
          setActiveGroup(valid[0]?.id ?? null)
        }
      }
    }
  }

  // ==================== LEGACY INSPECTOR MODE (FOR ROLLBACK & LEGACY TESTS) ====================
  if (isLegacy) {
    if (!clip) {
      return (
        <aside
          className={
            embedded
              ? 'w-full h-full bg-[#141418] flex flex-col overflow-hidden select-none'
              : 'w-[324px] shrink-0 bg-[#18181c] border-l border-white/[0.08] flex flex-col h-full overflow-hidden select-none'
          }
        >
          {!embedded && (
            <div className="px-3 py-2.5 border-b border-white/[0.08] flex items-center justify-between">
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-[#00E5FF]" /> Project Details
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#222227] text-zinc-400">Inspector Ready</span>
            </div>
          )}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
            {project ? (
              <>
                <div className="space-y-1">
                  <label className="text-[11px] text-zinc-400">Project Name</label>
                  <input value={project.name} onChange={(e) => onUpdateProject?.({ name: e.target.value })} className="w-full bg-[#111113] text-white px-2.5 py-1.5 rounded-lg border border-white/[0.08]" />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-zinc-400">Aspect Ratio</label>
                  <select
                    value={project.aspectRatio}
                    onChange={(e) => {
                      const ratio = e.target.value as AspectRatio
                      onUpdateProject?.({ aspectRatio: ratio, width: ASPECT_RATIOS[ratio].width, height: ASPECT_RATIOS[ratio].height })
                    }}
                    className="cursor-pointer w-full bg-[#111113] text-zinc-100 px-2.5 py-1.5 rounded-lg border border-white/[0.08]"
                  >
                    {(Object.keys(ASPECT_RATIOS) as AspectRatio[]).map((ratio) => (
                      <option key={ratio} value={ratio}>{ASPECT_RATIOS[ratio].label}</option>
                    ))}
                  </select>
                </div>
                <div className="pt-2 border-t border-white/[0.08] space-y-2.5">
                  <div className="text-[11px] font-semibold text-zinc-300">Canvas Background Fill</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button onClick={() => onUpdateProject?.({ canvasBgMode: 'color' })} className="cursor-pointer py-1.5 rounded-lg text-[11px] bg-[#222227] border border-white/[0.08] text-zinc-300">Solid Color</button>
                    <button onClick={() => onUpdateProject?.({ canvasBgMode: 'blur' })} className="cursor-pointer py-1.5 rounded-lg text-[11px] bg-[#222227] border border-white/[0.08] text-zinc-300">Blur Fill</button>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-xs text-zinc-500 text-center py-8">Select a clip to edit its details.</p>
            )}
          </div>
        </aside>
      )
    }

    const localTime = Math.max(0, playheadTime - clip.start)
    const hasKf = (prop: KeyframeProperty) => clip.keyframes.some((k) => k.property === prop && Math.abs(k.time - localTime) < 0.08)
    const updateAdj = (key: keyof ColorAdjustment, val: number) => onUpdateClip(clip.id, { adjustments: { ...clip.adjustments, [key]: val } })
    const tabs = getLegacyTabsForClip(clip)
    const activeTab: LegacyInspectorTab = tabs.some((t) => t.id === legacyTab) ? legacyTab : getDefaultLegacyTabForKind(clip.kind)

    return (
      <aside className={embedded ? 'w-full h-full bg-[#141418] flex flex-col overflow-hidden select-none' : 'w-[324px] shrink-0 bg-[#18181c] border-l border-white/[0.08] flex flex-col h-full overflow-hidden select-none'}>
        {!embedded && (
          <div className="px-3 py-2 border-b border-white/[0.08] flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white truncate">{clip.name}</span>
            <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-[#222227] text-[#00E5FF] shrink-0">{clip.kind}</span>
          </div>
        )}
        <div className="grid border-b border-white/[0.08] bg-[#111113] px-1 pt-1 gap-0.5 shrink-0" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((t) => {
            const Icon = t.icon
            const active = activeTab === t.id
            return (
              <button key={t.id} onClick={() => setLegacyTab(t.id)} className={`cursor-pointer min-w-0 min-h-[36px] py-1.5 px-0.5 rounded-t-md text-[10px] font-medium flex flex-col items-center justify-center gap-0.5 ${active ? 'bg-[#18181c] text-[#00E5FF] border-t border-x border-white/[0.08]' : 'text-zinc-400 hover:text-white'}`}>
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-full">{t.label}</span>
              </button>
            )
          })}
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {activeTab === 'video' && (
            <>
              <div className="grid grid-cols-4 gap-1 bg-[#111113] p-1 rounded-lg">
                {(['basic', 'cutout', 'mask', 'enhance'] as const).map((sub) => (
                  <button key={sub} onClick={() => setVideoSub(sub)} className={`cursor-pointer py-1 rounded text-[11px] font-medium capitalize ${videoSub === sub ? 'bg-[#00C4CC] text-[#111113] font-semibold' : 'text-zinc-400'}`}>{sub}</button>
                ))}
              </div>
              {videoSub === 'basic' && (
                <div className="space-y-3">
                  <SliderRow label="Scale" value={clip.scale} min={10} max={350} unit="%" keyframeActive={hasKf('scale')} onKeyframe={() => onToggleKeyframe(clip.id, 'scale', clip.scale)} onChange={(scale) => onUpdateClip(clip.id, { scale })} />
                  <SliderRow label="Position X" value={clip.x} min={-200} max={200} unit="%" keyframeActive={hasKf('x')} onKeyframe={() => onToggleKeyframe(clip.id, 'x', clip.x)} onChange={(x) => onUpdateClip(clip.id, { x })} />
                  <SliderRow label="Position Y" value={clip.y} min={-200} max={200} unit="%" keyframeActive={hasKf('y')} onKeyframe={() => onToggleKeyframe(clip.id, 'y', clip.y)} onChange={(y) => onUpdateClip(clip.id, { y })} />
                  <SliderRow label="Rotation" value={clip.rotation} min={-180} max={180} unit="°" keyframeActive={hasKf('rotation')} onKeyframe={() => onToggleKeyframe(clip.id, 'rotation', clip.rotation)} onChange={(rotation) => onUpdateClip(clip.id, { rotation })} />
                  <SliderRow label="Opacity" value={clip.opacity} min={0} max={100} unit="%" keyframeActive={hasKf('opacity')} onKeyframe={() => onToggleKeyframe(clip.id, 'opacity', clip.opacity)} onChange={(opacity) => onUpdateClip(clip.id, { opacity })} />
                  <div className="space-y-1">
                    <label className="text-[11px] text-zinc-300">Blend Mode</label>
                    <select value={clip.blendMode} onChange={(e) => onUpdateClip(clip.id, { blendMode: e.target.value as BlendMode })} className="cursor-pointer w-full bg-[#222227] text-xs text-zinc-200 p-1.5 rounded border border-white/[0.08]">
                      {(['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'difference'] as BlendMode[]).map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
              {videoSub === 'cutout' && (
                <div className="space-y-3">
                  <label className="cursor-pointer flex items-center justify-between p-2 rounded bg-[#222227] border border-white/[0.08] text-xs">
                    <span>Smart Cutout (Local)</span>
                    <input
                      type="checkbox"
                      checked={clip.smartCutout}
                      onChange={(e) => onUpdateClip(clip.id, { smartCutout: e.target.checked })}
                      className="accent-[#00E5FF]"
                    />
                  </label>
                  <label className="cursor-pointer flex items-center justify-between p-2 rounded bg-[#222227] border border-white/[0.08] text-xs">
                    <span>Chroma Key</span>
                    <input
                      type="checkbox"
                      checked={clip.chromaKey.enabled}
                      onChange={(e) => onUpdateClip(clip.id, { chromaKey: { ...clip.chromaKey, enabled: e.target.checked } })}
                      className="accent-[#00E5FF]"
                    />
                  </label>
                  {clip.chromaKey.enabled && (
                    <div className="space-y-2">
                      <SliderRow label="Similarity" value={clip.chromaKey.similarity} min={5} max={100} onChange={(similarity) => onUpdateClip(clip.id, { chromaKey: { ...clip.chromaKey, similarity } })} />
                      <SliderRow label="Smoothness" value={clip.chromaKey.smoothness} min={0} max={100} onChange={(smoothness) => onUpdateClip(clip.id, { chromaKey: { ...clip.chromaKey, smoothness } })} />
                    </div>
                  )}
                </div>
              )}
              {videoSub === 'enhance' && (
                <div className="space-y-3">
                  {clip.kind === 'video' && (
                    <div className="p-2 rounded bg-[#222227] border border-white/[0.08] space-y-2">
                      <label className="cursor-pointer flex items-center justify-between text-xs">
                        <span>Stabilize Video</span>
                        <input
                          type="checkbox"
                          checked={Boolean(clip.stabilizeConfig?.enabled ?? clip.stabilize)}
                          onChange={(e) => {
                            if (onToggleStabilize) onToggleStabilize(clip, e.target.checked)
                            else onUpdateClip(clip.id, { stabilize: e.target.checked, stabilizeConfig: { ...(clip.stabilizeConfig || DEFAULT_STABILIZE_CONFIG), enabled: e.target.checked } })
                          }}
                          className="accent-[#00E5FF]"
                        />
                      </label>
                    </div>
                  )}
                  <SliderRow
                    label="Beauty Smooth"
                    value={clip.retouch?.smooth ?? clip.beautySmooth}
                    min={0}
                    max={100}
                    unit="%"
                    onChange={(smooth) =>
                      onUpdateClip(clip.id, {
                        beautySmooth: smooth,
                        retouch: { ...clip.retouch, smooth },
                      })
                    }
                  />
                  <SliderRow
                    label="Skin Brighten"
                    value={clip.retouch?.brighten ?? 0}
                    min={0}
                    max={100}
                    unit="%"
                    onChange={(brighten) =>
                      onUpdateClip(clip.id, {
                        retouch: { ...clip.retouch, brighten },
                      })
                    }
                  />
                </div>
              )}
              {videoSub === 'mask' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['none', 'circle', 'rect', 'star', 'heart', 'linear', 'mirror'] as MaskShape[]).map((shape) => (
                      <button key={shape} onClick={() => onUpdateClip(clip.id, { mask: { ...clip.mask, shape } })} className={`cursor-pointer py-1.5 rounded text-[11px] capitalize border ${clip.mask.shape === shape ? 'bg-[#00C4CC]/20 border-[#00E5FF] text-[#00E5FF]' : 'bg-[#222227] border-white/[0.08] text-zinc-300'}`}>{shape}</button>
                    ))}
                  </div>
                  <label className="cursor-pointer flex items-center justify-between p-2 rounded bg-[#222227] border border-white/[0.08] text-xs">
                    <span>Invert Mask</span>
                    <input type="checkbox" checked={clip.mask.invert} onChange={(e) => onUpdateClip(clip.id, { mask: { ...clip.mask, invert: e.target.checked } })} className="accent-[#00E5FF]" />
                  </label>
                </div>
              )}
            </>
          )}
          {activeTab === 'adjust' && (
            <div className="space-y-2.5">
              {clip.kind === 'adjustment' && (
                <div className="space-y-1">
                  <label className="text-[11px] text-zinc-400">Adjustment Filter Preset</label>
                  <select value={clip.filterId || ''} onChange={(e) => onUpdateClip(clip.id, { filterId: e.target.value || undefined })} className="cursor-pointer w-full bg-[#222227] text-xs text-zinc-100 p-1.5 rounded border border-white/[0.08]">
                    <option value="">None (Manual Sliders)</option>
                    {FILTER_PRESETS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                </div>
              )}
              <SliderRow label="Brightness" value={clip.adjustments.brightness} min={-100} max={100} onChange={(v) => updateAdj('brightness', v)} />
              <SliderRow label="Contrast" value={clip.adjustments.contrast} min={-100} max={100} onChange={(v) => updateAdj('contrast', v)} />
              <SliderRow label="Saturation" value={clip.adjustments.saturation} min={-100} max={100} onChange={(v) => updateAdj('saturation', v)} />
            </div>
          )}
          {activeTab === 'audio' && (
            <div className="space-y-3">
              <SliderRow label="Volume" value={clip.volume} min={0} max={200} unit="%" onChange={(volume) => onUpdateClip(clip.id, { volume })} />
              <div className="text-[11px] font-semibold text-zinc-300">Voice Changer Effects</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(['none', 'chipmunk', 'robot', 'deep', 'telephone', 'echo', 'radio', 'lofi'] as AudioEffectPreset[]).map((fx) => (
                  <button key={fx} onClick={() => onUpdateClip(clip.id, { audioEffect: fx })} className="cursor-pointer py-1.5 px-2 rounded text-xs capitalize border bg-[#222227] border-white/[0.08] text-zinc-300">{fx}</button>
                ))}
              </div>
            </div>
          )}
          {activeTab === 'text' && (
            <div className="space-y-3">
              <label className="text-[11px] text-zinc-300">Text Content</label>
              <textarea rows={3} value={(clip.text ?? DEFAULT_TEXT_STYLE).content} onChange={(e) => onUpdateClip(clip.id, { name: e.target.value.slice(0, 24) || 'Text', text: { ...(clip.text ?? DEFAULT_TEXT_STYLE), content: e.target.value } })} className="w-full bg-[#111113] text-xs text-white p-2 rounded border border-white/[0.08]" />
            </div>
          )}
        </div>
      </aside>
    )
  }

  // ==================== TARGET CAPCUT WEB FLOATING PROPERTY RAIL & DRAWER ====================
  if (!clip) {
    if (!embedded) return null
    return (
      <div className="p-4 text-xs text-center opacity-70">
        Chọn một đoạn trên timeline hoặc khung xem để chỉnh sửa thuộc tính.
      </div>
    )
  }

  const groups = getCapCutGroupsForClip(clip)
  const localTime = Math.max(0, playheadTime - clip.start)
  const hasKf = (prop: KeyframeProperty) =>
    clip.keyframes.some((k) => k.property === prop && Math.abs(k.time - localTime) < 0.08)
  const updateAdj = (key: keyof ColorAdjustment, val: number) =>
    onUpdateClip(clip.id, { adjustments: { ...clip.adjustments, [key]: val } })

  const activeGroupSpec = groups.find((g) => g.id === activeGroup) || null

  const renderDrawerBody = () => {
    if (!activeGroupSpec) return null
    const gid = activeGroupSpec.id

    if (gid === 'basic') {
      return (
        <div className="space-y-4">
          {clip.kind !== 'adjustment' && clip.kind !== 'effect' && (
            <>
              {/* Transform */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold">Biến đổi</span>
                  <button
                    type="button"
                    onClick={() => onUpdateClip(clip.id, { x: 0, y: 0, scale: 100, rotation: 0, flipH: false, flipV: false, cornerRadius: 0 })}
                    className="cursor-pointer text-[10px] text-[#00A8B0] hover:underline flex items-center gap-1"
                  >
                    <RotateCcw className="w-2.5 h-2.5" /> Đặt lại
                  </button>
                </div>
                <SliderRow label="Tỉ lệ" value={clip.scale} min={10} max={350} unit="%" keyframeActive={hasKf('scale')} onKeyframe={() => onToggleKeyframe(clip.id, 'scale', clip.scale)} onChange={(scale) => onUpdateClip(clip.id, { scale })} />
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-[11px]">
                    <span className="opacity-75">Vị trí X</span>
                    <input
                      type="number"
                      value={clip.x}
                      onChange={(e) => onUpdateClip(clip.id, { x: Number(e.target.value) || 0 })}
                      style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                      className="w-full px-2 py-1 rounded border font-mono text-[11px]"
                    />
                  </label>
                  <label className="space-y-1 text-[11px]">
                    <span className="opacity-75">Vị trí Y</span>
                    <input
                      type="number"
                      value={clip.y}
                      onChange={(e) => onUpdateClip(clip.id, { y: Number(e.target.value) || 0 })}
                      style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                      className="w-full px-2 py-1 rounded border font-mono text-[11px]"
                    />
                  </label>
                </div>
                <SliderRow label="Xoay" value={clip.rotation} min={-180} max={180} unit="°" keyframeActive={hasKf('rotation')} onKeyframe={() => onToggleKeyframe(clip.id, 'rotation', clip.rotation)} onChange={(rotation) => onUpdateClip(clip.id, { rotation })} />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdateClip(clip.id, { flipH: !clip.flipH })}
                    style={{ borderColor: 'var(--cc-border)', backgroundColor: clip.flipH ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface-muted)' }}
                    className="cursor-pointer py-1.5 rounded-lg border text-[11px] flex items-center justify-center gap-1"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" /> Lật ngang
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateClip(clip.id, { flipV: !clip.flipV })}
                    style={{ borderColor: 'var(--cc-border)', backgroundColor: clip.flipV ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface-muted)' }}
                    className="cursor-pointer py-1.5 rounded-lg border text-[11px] flex items-center justify-center gap-1"
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" /> Lật dọc
                  </button>
                </div>
              </div>

              {/* Hòa trộn & Độ mờ */}
              <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--cc-border)' }}>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold">Hòa trộn</span>
                  <button
                    type="button"
                    onClick={() => onUpdateClip(clip.id, { blendMode: 'normal', opacity: 100 })}
                    className="cursor-pointer text-[10px] text-[#00A8B0] hover:underline"
                  >
                    Đặt lại
                  </button>
                </div>
                <select
                  aria-label="Chế độ hòa trộn"
                  value={clip.blendMode}
                  onChange={(e) => onUpdateClip(clip.id, { blendMode: e.target.value as BlendMode })}
                  style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                  className="cursor-pointer w-full text-xs p-1.5 rounded-lg border"
                >
                  <option value="normal">Bình thường</option>
                  <option value="multiply">Nhân (Multiply)</option>
                  <option value="screen">Sáng (Screen)</option>
                  <option value="overlay">Phủ (Overlay)</option>
                  <option value="darken">Tối hơn</option>
                  <option value="lighten">Sáng hơn</option>
                  <option value="color-dodge">Tránh màu</option>
                  <option value="difference">Hiệu số</option>
                </select>
                <SliderRow label="Độ mờ" value={clip.opacity} min={0} max={100} unit="%" keyframeActive={hasKf('opacity')} onKeyframe={() => onToggleKeyframe(clip.id, 'opacity', clip.opacity)} onChange={(opacity) => onUpdateClip(clip.id, { opacity })} />
                <SliderRow label="Bo góc" value={clip.cornerRadius} min={0} max={50} unit="%" onChange={(cornerRadius) => onUpdateClip(clip.id, { cornerRadius })} />
              </div>

              {/* Mặt nạ */}
              <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--cc-border)' }}>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold">Mặt nạ</span>
                  {clip.mask.shape !== 'none' && (
                    <button
                      type="button"
                      onClick={() => onUpdateClip(clip.id, { mask: { ...clip.mask, shape: 'none', invert: false } })}
                      className="cursor-pointer text-[10px] text-[#00A8B0] hover:underline"
                    >
                      Gỡ mặt nạ
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {([
                    ['none', 'Không'],
                    ['circle', 'Tròn'],
                    ['rect', 'Chữ nhật'],
                    ['star', 'Sao'],
                    ['heart', 'Tim'],
                    ['linear', 'Tuyến'],
                    ['mirror', 'Gương'],
                  ] as [MaskShape, string][]).map(([shape, label]) => (
                    <button
                      key={shape}
                      type="button"
                      onClick={() => onUpdateClip(clip.id, { mask: { ...clip.mask, shape } })}
                      style={{
                        borderColor: clip.mask.shape === shape ? 'var(--cc-accent)' : 'var(--cc-border)',
                        backgroundColor: clip.mask.shape === shape ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface-muted)',
                      }}
                      className="cursor-pointer py-1.5 rounded-lg text-[10px] font-medium border"
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {clip.mask.shape !== 'none' && (
                  <div className="space-y-2">
                    <SliderRow label="Rộng mặt nạ" value={clip.mask.width} min={5} max={100} unit="%" onChange={(width) => onUpdateClip(clip.id, { mask: { ...clip.mask, width } })} />
                    <SliderRow label="Cao mặt nạ" value={clip.mask.height} min={5} max={100} unit="%" onChange={(height) => onUpdateClip(clip.id, { mask: { ...clip.mask, height } })} />
                    <SliderRow label="Làm mờ viền" value={clip.mask.feather} min={0} max={100} unit="%" onChange={(feather) => onUpdateClip(clip.id, { mask: { ...clip.mask, feather } })} />
                    <label className="cursor-pointer flex items-center justify-between text-[11px]">
                      <span>Đảo ngược mặt nạ</span>
                      <input type="checkbox" checked={clip.mask.invert} onChange={(e) => onUpdateClip(clip.id, { mask: { ...clip.mask, invert: e.target.checked } })} className="accent-[#00C4CC]" />
                    </label>
                  </div>
                )}
              </div>

              {/* Ổn định (Stabilize - chỉ dành cho video theo chuẩn CapCut Cơ bản) */}
              {clip.kind === 'video' && (
                <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--cc-border)' }}>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[11px] font-bold">Ổn định</div>
                      <div className="text-[10px] opacity-65">Chống rung video & tự bù viền đen</div>
                    </div>
                    <label className="cursor-pointer flex items-center gap-1.5 text-[11px]">
                      <input
                        type="checkbox"
                        aria-label="Bật ổn định video"
                        checked={Boolean(clip.stabilizeConfig?.enabled ?? clip.stabilize)}
                        onChange={(e) => {
                          const enabled = e.target.checked
                          if (onToggleStabilize) {
                            onToggleStabilize(clip, enabled, clip.stabilizeConfig?.level || 'recommended')
                          } else {
                            onBeginUndoStep?.()
                            onUpdateClip(clip.id, {
                              stabilize: enabled,
                              stabilizeConfig: {
                                ...(clip.stabilizeConfig || DEFAULT_STABILIZE_CONFIG),
                                enabled,
                                status: enabled ? 'ready' : 'idle',
                                progress: enabled ? 100 : 0,
                                cropScale: enabled ? 1.08 : 1,
                              },
                            })
                          }
                        }}
                        className="accent-[#00C4CC]"
                      />
                    </label>
                  </div>

                  {(clip.stabilizeConfig?.enabled ?? clip.stabilize) && (
                    <div className="space-y-2 p-2 rounded-lg border" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}>
                      <div className="text-[10px] font-semibold opacity-75">Cấp độ ổn định</div>
                      <div className="grid grid-cols-3 gap-1">
                        {STABILIZE_LEVELS.map((lvl) => {
                          const currentLevel = clip.stabilizeConfig?.level || 'recommended'
                          const active = currentLevel === lvl.id
                          return (
                            <button
                              key={lvl.id}
                              type="button"
                              title={lvl.desc}
                              onClick={() => {
                                if (onToggleStabilize) {
                                  onToggleStabilize(clip, true, lvl.id)
                                } else {
                                  onBeginUndoStep?.()
                                  onUpdateClip(clip.id, {
                                    stabilize: true,
                                    stabilizeConfig: {
                                      ...(clip.stabilizeConfig || DEFAULT_STABILIZE_CONFIG),
                                      enabled: true,
                                      level: lvl.id,
                                      status: 'ready',
                                      progress: 100,
                                      cropScale: lvl.id === 'minimal' ? 1.04 : lvl.id === 'most_stable' ? 1.15 : 1.08,
                                    },
                                  })
                                }
                              }}
                              style={{
                                borderColor: active ? 'var(--cc-accent)' : 'var(--cc-border)',
                                backgroundColor: active ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface)',
                              }}
                              className="cursor-pointer py-1.5 px-1 rounded-md border text-[10px] font-semibold leading-tight text-center flex items-center justify-center"
                            >
                              {lvl.label}
                            </button>
                          )
                        })}
                      </div>

                      {clip.stabilizeConfig?.status === 'analyzing' && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] opacity-80">
                            <span>Đang phân tích chuyển động...</span>
                            <span className="font-mono">{clip.stabilizeConfig.progress}%</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                            <div
                              className="h-full bg-[#00C4CC] transition-all duration-150"
                              style={{ width: `${clip.stabilizeConfig.progress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {clip.stabilizeConfig?.status === 'ready' && (
                        <div className="flex items-center justify-between text-[10px] text-[#00A8B0]">
                          <span>Đã ổn định (100%)</span>
                          <span className="font-mono">
                            Cắt khung: {Math.round((clip.stabilizeConfig.cropScale || 1.08) * 100)}%
                          </span>
                        </div>
                      )}

                      {clip.stabilizeConfig?.status === 'error' && (
                        <div className="text-[10px] text-rose-500">
                          {clip.stabilizeConfig.errorMessage || 'Không phân tích được video để chống rung'}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Điều chỉnh màu sắc: Cơ bản / HSL / Đường cong */}
          <div className="pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--cc-border)' }}>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold">Điều chỉnh màu sắc</span>
              <button
                type="button"
                onClick={() => onUpdateClip(clip.id, { adjustments: { ...DEFAULT_ADJUSTMENTS } })}
                className="cursor-pointer text-[10px] text-[#00A8B0] hover:underline"
              >
                Đặt lại
              </button>
            </div>

            {clip.kind === 'adjustment' && (
              <select
                aria-label="Bộ lọc lớp điều chỉnh"
                value={clip.filterId || ''}
                onChange={(e) => onUpdateClip(clip.id, { filterId: e.target.value || undefined })}
                style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                className="cursor-pointer w-full text-xs p-1.5 rounded-lg border"
              >
                <option value="">Không dùng bộ lọc</option>
                {FILTER_PRESETS.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            )}

            <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg" style={{ backgroundColor: 'var(--cc-surface-muted)' }}>
              {([
                ['basic', 'Cơ bản'],
                ['hsl', 'HSL'],
                ['curves', 'Đường cong'],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setColorSub(id)}
                  className={`cursor-pointer py-1 rounded-md text-[10px] font-semibold ${
                    colorSub === id ? 'bg-[#00C4CC] text-white' : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {colorSub === 'basic' && (
              <div className="space-y-2.5">
                <SliderRow label="Độ sáng" value={clip.adjustments.brightness} min={-100} max={100} keyframeActive={hasKf('brightness')} onKeyframe={() => onToggleKeyframe(clip.id, 'brightness', clip.adjustments.brightness)} onChange={(v) => updateAdj('brightness', v)} />
                <SliderRow label="Tương phản" value={clip.adjustments.contrast} min={-100} max={100} keyframeActive={hasKf('contrast')} onKeyframe={() => onToggleKeyframe(clip.id, 'contrast', clip.adjustments.contrast)} onChange={(v) => updateAdj('contrast', v)} />
                <SliderRow label="Bão hòa" value={clip.adjustments.saturation} min={-100} max={100} keyframeActive={hasKf('saturation')} onKeyframe={() => onToggleKeyframe(clip.id, 'saturation', clip.adjustments.saturation)} onChange={(v) => updateAdj('saturation', v)} />
                <SliderRow label="Phơi sáng" value={clip.adjustments.exposure} min={-100} max={100} onChange={(v) => updateAdj('exposure', v)} />
                <SliderRow label="Nhiệt độ" value={clip.adjustments.temperature} min={-100} max={100} onChange={(v) => updateAdj('temperature', v)} />
                <SliderRow label="Làm nét" value={clip.adjustments.sharpen} min={0} max={100} onChange={(v) => updateAdj('sharpen', v)} />
                <SliderRow label="Tối góc" value={clip.adjustments.vignette} min={0} max={100} onChange={(v) => updateAdj('vignette', v)} />
                <SliderRow label="Giảm nhiễu ảnh / Hạt" value={clip.adjustments.grain} min={0} max={100} onChange={(v) => updateAdj('grain', v)} />
                <SliderRow label="Làm mờ" value={clip.adjustments.blur} min={0} max={100} onChange={(v) => updateAdj('blur', v)} />
              </div>
            )}

            {colorSub === 'hsl' && (
              <div className="space-y-2.5">
                <SliderRow label="Sắc độ (Hue)" value={clip.adjustments.hue} min={-180} max={180} unit="°" onChange={(v) => updateAdj('hue', v)} />
                <SliderRow label="Tông màu (Tint)" value={clip.adjustments.tint} min={-100} max={100} onChange={(v) => updateAdj('tint', v)} />
                <SliderRow label="Độ bão hòa HSL" value={clip.adjustments.saturation} min={-100} max={100} onChange={(v) => updateAdj('saturation', v)} />
              </div>
            )}

            {colorSub === 'curves' && (
              <div className="space-y-2">
                <div className="p-2 rounded-lg border" style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}>
                  <svg viewBox="0 0 180 90" className="w-full h-20">
                    <line x1="0" y1="90" x2="180" y2="0" stroke="currentColor" strokeOpacity="0.18" strokeDasharray="3 3" />
                    <path
                      d={`M 0 90 Q 45 ${70 - clip.adjustments.shadows * 0.2}, 90 ${45 - clip.adjustments.brightness * 0.2} T 180 ${Math.max(2, 10 - clip.adjustments.highlights * 0.15)}`}
                      fill="none"
                      stroke="#00C4CC"
                      strokeWidth="2.5"
                    />
                  </svg>
                </div>
                <SliderRow label="Vùng tối (Shadows)" value={clip.adjustments.shadows} min={-100} max={100} onChange={(v) => updateAdj('shadows', v)} />
                <SliderRow label="Vùng sáng (Highlights)" value={clip.adjustments.highlights} min={-100} max={100} onChange={(v) => updateAdj('highlights', v)} />
                <SliderRow label="Phai màu (Fade)" value={clip.adjustments.fade} min={0} max={100} onChange={(v) => updateAdj('fade', v)} />
              </div>
            )}
          </div>

          {clip.effects.length > 0 && (
            <div className="pt-3 border-t space-y-1.5" style={{ borderColor: 'var(--cc-border)' }}>
              <div className="text-[11px] font-bold">Hiệu ứng đã áp dụng ({clip.effects.length})</div>
              {clip.effects.map((ef) => (
                <div key={ef.instanceId} style={{ backgroundColor: 'var(--cc-surface-muted)' }} className="flex items-center justify-between px-2 py-1.5 rounded-lg text-xs">
                  <span className="truncate">{ef.name}</span>
                  <button type="button" onClick={() => onRemoveEffect(clip.id, ef.instanceId)} className="cursor-pointer opacity-60 hover:text-rose-500">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )
    }

    if (gid === 'background') {
      const recentColors = project?.recentBgColors || ['#000000', '#FFFFFF', '#0F172A', '#00C4CC']
      const brandColors = project?.brandColors || ['#090C14', '#00C4CC', '#F2F5F7']
      const currentColor = project?.canvasBgColor || '#000000'
      const applyBgColor = (hex: string) => {
        const nextRecent = [hex, ...recentColors.filter((c) => c.toLowerCase() !== hex.toLowerCase())].slice(0, 6)
        onUpdateProject?.({ canvasBgMode: 'color', canvasBgColor: hex, recentBgColors: nextRecent })
      }
      return (
        <div className="space-y-4">
          <div className="p-2 rounded-lg text-[11px]" style={{ backgroundColor: 'var(--cc-surface-muted)', color: 'var(--cc-text-secondary)' }}>
            Phạm vi: Nền khung xuất của dự án (áp dụng quanh ảnh/video không kín khung).
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onUpdateProject?.({ canvasBgMode: 'color' })}
              style={{
                borderColor: (project?.canvasBgMode || 'color') === 'color' ? 'var(--cc-accent)' : 'var(--cc-border)',
                backgroundColor: (project?.canvasBgMode || 'color') === 'color' ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface-muted)',
              }}
              className="cursor-pointer py-1.5 rounded-lg text-[11px] font-semibold border"
            >
              Màu nền
            </button>
            <button
              type="button"
              onClick={() => onUpdateProject?.({ canvasBgMode: 'blur' })}
              style={{
                borderColor: project?.canvasBgMode === 'blur' ? 'var(--cc-accent)' : 'var(--cc-border)',
                backgroundColor: project?.canvasBgMode === 'blur' ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface-muted)',
              }}
              className="cursor-pointer py-1.5 rounded-lg text-[11px] font-semibold border"
            >
              Mờ nền
            </button>
          </div>

          {(project?.canvasBgMode || 'color') === 'color' && (
            <>
              <div className="flex items-center justify-between p-2 rounded-lg border" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}>
                <span className="text-[11px] font-medium">Bộ chọn màu</span>
                <input
                  type="color"
                  aria-label="Chọn màu nền"
                  value={currentColor}
                  onChange={(e) => applyBgColor(e.target.value)}
                  className="w-8 h-6 rounded bg-transparent cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold opacity-75">Gần đây</div>
                <div className="flex flex-wrap gap-1.5">
                  {recentColors.map((hex) => (
                    <button
                      key={`rec-${hex}`}
                      type="button"
                      onClick={() => applyBgColor(hex)}
                      title={hex}
                      style={{ backgroundColor: hex }}
                      className={`cursor-pointer w-7 h-7 rounded-md border ${currentColor.toLowerCase() === hex.toLowerCase() ? 'ring-2 ring-[#00C4CC]' : 'border-black/15'}`}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold opacity-75">Màu thương hiệu</div>
                <div className="flex flex-wrap gap-1.5">
                  {brandColors.map((hex) => (
                    <button
                      key={`brand-${hex}`}
                      type="button"
                      onClick={() => applyBgColor(hex)}
                      title={hex}
                      style={{ backgroundColor: hex }}
                      className={`cursor-pointer w-7 h-7 rounded-md border ${currentColor.toLowerCase() === hex.toLowerCase() ? 'ring-2 ring-[#00C4CC]' : 'border-black/15'}`}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold opacity-75">Đề xuất</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {RECOMMENDED_BG_COLORS.map((hex) => (
                    <button
                      key={`sug-${hex}`}
                      type="button"
                      onClick={() => applyBgColor(hex)}
                      title={hex}
                      style={{ backgroundColor: hex }}
                      className={`cursor-pointer h-7 rounded-md border ${currentColor.toLowerCase() === hex.toLowerCase() ? 'ring-2 ring-[#00C4CC]' : 'border-black/15'}`}
                    />
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )
    }

    if (gid === 'smart') {
      return (
        <div className="space-y-3">
          {/* Làm đẹp / Retouch đầy đủ 4 tab (Khuôn mặt, Trang điểm, Định hình, Cơ thể) - chỉ cho video & image */}
          {(clip.kind === 'video' || clip.kind === 'image') && (
            <RetouchPanel
              clip={clip}
              compareBefore={compareBefore}
              onToggleCompareBefore={handleToggleCompare}
              onBeginUndoStep={onBeginUndoStep}
              onUpdateClip={onUpdateClip}
              onApplyBeautyToAllClips={onApplyBeautyToAllClips}
            />
          )}

          {/* Xóa nền: Tách chủ thể vs Lọc phông màu */}
          <div className="p-2.5 rounded-xl border space-y-2.5" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}>
            <div className="text-[11px] font-bold">Xóa nền</div>
            <label className="cursor-pointer flex items-center justify-between text-[11px]">
              <div>
                <div className="font-medium">Tách chủ thể (cục bộ)</div>
                <div className="text-[10px] opacity-65">Tách biên nền tự động trên trình duyệt</div>
              </div>
              <input
                type="checkbox"
                checked={clip.smartCutout}
                onChange={(e) => onUpdateClip(clip.id, { smartCutout: e.target.checked })}
                className="accent-[#00C4CC]"
              />
            </label>

            <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--cc-border)' }}>
              <label className="cursor-pointer flex items-center justify-between text-[11px]">
                <span className="font-medium">Lọc màu nền (Chroma Key)</span>
                <input
                  type="checkbox"
                  checked={clip.chromaKey.enabled}
                  onChange={(e) => onUpdateClip(clip.id, { chromaKey: { ...clip.chromaKey, enabled: e.target.checked } })}
                  className="accent-[#00C4CC]"
                />
              </label>
              {clip.chromaKey.enabled && (
                <>
                  <div className="flex items-center justify-between text-[11px]">
                    <span>Màu cần lọc</span>
                    <input
                      type="color"
                      value={clip.chromaKey.color}
                      onChange={(e) => onUpdateClip(clip.id, { chromaKey: { ...clip.chromaKey, color: e.target.value } })}
                      className="w-8 h-6 bg-transparent cursor-pointer"
                    />
                  </div>
                  <SliderRow label="Độ tương đồng" value={clip.chromaKey.similarity} min={5} max={100} onChange={(similarity) => onUpdateClip(clip.id, { chromaKey: { ...clip.chromaKey, similarity } })} />
                  <SliderRow label="Làm mềm viền" value={clip.chromaKey.smoothness} min={0} max={100} onChange={(smoothness) => onUpdateClip(clip.id, { chromaKey: { ...clip.chromaKey, smoothness } })} />
                </>
              )}
            </div>
          </div>

          {/* Điều chỉnh ánh sáng */}
          <div className="p-2.5 rounded-xl border space-y-2" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}>
            <div className="text-[11px] font-bold">Điều chỉnh ánh sáng</div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onUpdateClip(clip.id, {
                    adjustments: { ...clip.adjustments, exposure: 16, contrast: 12, highlights: -8, shadows: 14, sharpen: 25 },
                  })
                }
                className="cursor-pointer flex-1 py-1.5 rounded-lg bg-[#00C4CC] text-white text-[11px] font-semibold"
              >
                Áp dụng
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateClip(clip.id, {
                    adjustments: { ...clip.adjustments, exposure: 0, contrast: 0, highlights: 0, shadows: 0, sharpen: 0 },
                  })
                }
                style={{ borderColor: 'var(--cc-border)' }}
                className="cursor-pointer px-3 py-1.5 rounded-lg border text-[11px]"
              >
                Hủy
              </button>
            </div>
          </div>

          {/* Mở rộng bằng AI (P2 honest capability) */}
          <div className="p-2.5 rounded-xl border space-y-1.5" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold">Mở rộng bằng AI</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 font-semibold">Cần dịch vụ</span>
            </div>
            <button
              type="button"
              onClick={() => setSmartExpandNote((v) => !v)}
              style={{ borderColor: 'var(--cc-border)' }}
              className="cursor-pointer w-full py-1.5 rounded-lg border text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10"
            >
              Mở rộng khung ảnh
            </button>
            {smartExpandNote && (
              <div className="text-[10px] opacity-75 leading-relaxed">
                Tính năng mở rộng sinh ảnh AI cần kết nối mô hình tạo sinh ngoài; hiện không tự tạo kết quả giả trên trình duyệt.
              </div>
            )}
          </div>
        </div>
      )
    }

    if (gid === 'animation') {
      const maxIn = Math.max(0.1, Number((clip.duration - (clip.animation.outId !== 'none' ? clip.animation.outDuration : 0)).toFixed(2)))
      const maxOut = Math.max(0.1, Number((clip.duration - (clip.animation.inId !== 'none' ? clip.animation.inDuration : 0)).toFixed(2)))
      return (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg" style={{ backgroundColor: 'var(--cc-surface-muted)' }}>
            {([
              ['in', 'Vào'],
              ['out', 'Ra'],
              ['combo', 'Kết hợp'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setAnimSub(id)}
                className={`cursor-pointer py-1 rounded-md text-[11px] font-semibold ${
                  animSub === id ? 'bg-[#00C4CC] text-white' : 'opacity-70 hover:opacity-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {ANIMATION_PRESETS.filter((a) => a.group === animSub).map((anim) => {
              const current =
                animSub === 'in' ? clip.animation.inId : animSub === 'out' ? clip.animation.outId : clip.animation.comboId
              return (
                <button
                  key={`${animSub}-${anim.id}`}
                  type="button"
                  onClick={() =>
                    onUpdateClip(clip.id, {
                      animation: {
                        ...clip.animation,
                        ...(animSub === 'in'
                          ? { inId: anim.id, inDuration: Math.min(clip.animation.inDuration, maxIn) }
                          : animSub === 'out'
                            ? { outId: anim.id, outDuration: Math.min(clip.animation.outDuration, maxOut) }
                            : { comboId: anim.id }),
                      },
                    })
                  }
                  style={{
                    borderColor: current === anim.id ? 'var(--cc-accent)' : 'var(--cc-border)',
                    backgroundColor: current === anim.id ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface-muted)',
                  }}
                  className="cursor-pointer px-2 py-2 rounded-lg text-[11px] border text-left truncate font-medium"
                >
                  {anim.id === 'none' ? 'Không có' : anim.name}
                </button>
              )
            })}
          </div>

          {animSub === 'in' && clip.animation.inId !== 'none' && (
            <SliderRow
              label="Thời lượng vào"
              value={Math.min(clip.animation.inDuration, maxIn)}
              min={0.1}
              max={Math.max(0.2, Math.min(3, maxIn))}
              step={0.1}
              unit="s"
              onChange={(inDuration) =>
                onUpdateClip(clip.id, { animation: { ...clip.animation, inDuration } })
              }
            />
          )}
          {animSub === 'out' && clip.animation.outId !== 'none' && (
            <SliderRow
              label="Thời lượng ra"
              value={Math.min(clip.animation.outDuration, maxOut)}
              min={0.1}
              max={Math.max(0.2, Math.min(3, maxOut))}
              step={0.1}
              unit="s"
              onChange={(outDuration) =>
                onUpdateClip(clip.id, { animation: { ...clip.animation, outDuration } })
              }
            />
          )}

          <button
            type="button"
            onClick={() =>
              onUpdateClip(clip.id, {
                animation: { inId: 'none', inDuration: 0.5, outId: 'none', outDuration: 0.5, comboId: 'none' },
              })
            }
            style={{ borderColor: 'var(--cc-border)' }}
            className="cursor-pointer w-full py-1.5 rounded-lg border text-[11px] opacity-80 hover:opacity-100"
          >
            Gỡ toàn bộ hiệu ứng động
          </button>
        </div>
      )
    }

    if (gid === 'audio') {
      return (
        <div className="space-y-3">
          <SliderRow label="Âm lượng" value={clip.volume} min={0} max={200} unit="%" keyframeActive={hasKf('volume')} onKeyframe={() => onToggleKeyframe(clip.id, 'volume', clip.volume)} onChange={(volume) => onUpdateClip(clip.id, { volume })} />
          <SliderRow label="Vào dần" value={clip.fadeIn} min={0} max={5} step={0.1} unit="s" onChange={(fadeIn) => onUpdateClip(clip.id, { fadeIn })} />
          <SliderRow label="Ra dần" value={clip.fadeOut} min={0} max={5} step={0.1} unit="s" onChange={(fadeOut) => onUpdateClip(clip.id, { fadeOut })} />
          <label className="cursor-pointer flex items-center justify-between p-2 rounded-lg border text-[11px]" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}>
            <span>Giảm nhiễu âm thanh</span>
            <input type="checkbox" checked={clip.noiseReduction} onChange={(e) => onUpdateClip(clip.id, { noiseReduction: e.target.checked })} className="accent-[#00C4CC]" />
          </label>
          <label className="cursor-pointer flex items-center justify-between p-2 rounded-lg border text-[11px]" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}>
            <span>Tách giọng nói</span>
            <input type="checkbox" checked={clip.voiceIsolation} onChange={(e) => onUpdateClip(clip.id, { voiceIsolation: e.target.checked })} className="accent-[#00C4CC]" />
          </label>
          {onAnalyzeClipBeats && (
            <button
              type="button"
              onClick={() => onAnalyzeClipBeats(clip)}
              style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}
              className="cursor-pointer w-full py-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 text-[#00A8B0]"
            >
              <Activity className="w-3.5 h-3.5" /> Phân tích nhịp âm thanh
            </button>
          )}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold">Hiệu ứng giọng nói</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['none', 'chipmunk', 'robot', 'deep', 'telephone', 'echo', 'radio', 'lofi'] as AudioEffectPreset[]).map((fx) => (
                <button
                  key={fx}
                  type="button"
                  onClick={() => onUpdateClip(clip.id, { audioEffect: fx })}
                  style={{
                    borderColor: clip.audioEffect === fx ? 'var(--cc-accent)' : 'var(--cc-border)',
                    backgroundColor: clip.audioEffect === fx ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface-muted)',
                  }}
                  className="cursor-pointer py-1.5 px-2 rounded-lg text-[11px] capitalize border"
                >
                  {fx === 'none' ? 'Gốc' : fx}
                </button>
              ))}
            </div>
          </div>
        </div>
      )
    }

    if (gid === 'speed') {
      return (
        <div className="space-y-3">
          <SliderRow label="Tốc độ phát" value={clip.speed.rate} min={0.1} max={8} step={0.1} unit="x" onChange={(rate) => onUpdateClip(clip.id, { speed: { ...clip.speed, rate, curveId: 'none' } })} />
          <label className="cursor-pointer flex items-center justify-between p-2 rounded-lg border text-[11px]" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}>
            <span>Phát đảo ngược</span>
            <input type="checkbox" checked={clip.speed.reverse} onChange={(e) => onUpdateClip(clip.id, { speed: { ...clip.speed, reverse: e.target.checked } })} className="accent-[#00C4CC]" />
          </label>
          <div className="text-[11px] font-semibold">Đường cong tốc độ</div>
          <div className="grid grid-cols-2 gap-1.5">
            {SPEED_CURVE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onUpdateClip(clip.id, { speed: { ...clip.speed, curveId: preset.id, points: preset.points } })}
                style={{
                  borderColor: clip.speed.curveId === preset.id ? 'var(--cc-accent)' : 'var(--cc-border)',
                  backgroundColor: clip.speed.curveId === preset.id ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface-muted)',
                }}
                className="cursor-pointer p-2 rounded-lg border text-[11px] text-left"
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>
      )
    }

    if (gid === 'tracking') {
      return (
        <div className="space-y-3">
          <SliderRow label="Tâm X" value={trackTargetX} min={-90} max={90} unit="%" onChange={setTrackTargetX} />
          <SliderRow label="Tâm Y" value={trackTargetY} min={-90} max={90} unit="%" onChange={setTrackTargetY} />
          <SliderRow label="Kích thước vùng" value={trackBoxSize} min={8} max={32} step={2} unit="px" onChange={setTrackBoxSize} />
          <button
            type="button"
            onClick={() => onTrackClipMotion?.(clip.id, trackTargetX, trackTargetY, trackBoxSize)}
            disabled={trackingBusy}
            className="cursor-pointer w-full py-2 rounded-lg bg-[#00C4CC] text-white font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Crosshair className="w-3.5 h-3.5" />
            {trackingBusy ? 'Đang theo dõi...' : 'Bắt đầu theo dõi'}
          </button>
          {clip.motionTrack?.tracked && (
            <button type="button" onClick={() => onClearMotionTrack?.(clip.id)} className="cursor-pointer text-[11px] text-rose-500 hover:underline">
              Xóa dữ liệu theo dõi
            </button>
          )}
        </div>
      )
    }

    if (gid === 'text') {
      const textStyle = clip.text ?? DEFAULT_TEXT_STYLE
      return (
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold">Nội dung chữ</label>
            <textarea
              rows={3}
              aria-label="Nội dung chữ"
              value={textStyle.content}
              onChange={(e) =>
                onUpdateClip(clip.id, {
                  name: e.target.value.slice(0, 24) || 'Văn bản',
                  text: { ...textStyle, content: e.target.value },
                })
              }
              style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
              className="w-full text-xs p-2 rounded-lg border outline-none focus:border-[#00C4CC]"
            />
          </div>
          {onSpeakTextClip && (
            <button
              type="button"
              onClick={() => onSpeakTextClip(clip)}
              style={{ borderColor: 'var(--cc-border)', backgroundColor: 'rgba(0,196,204,0.12)' }}
              className="cursor-pointer w-full py-1.5 rounded-lg border text-[#00A8B0] text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Volume2 className="w-3.5 h-3.5" /> Chuyển chữ thành giọng nói
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] opacity-70">Phông chữ</label>
              <select
                value={textStyle.fontFamily}
                onChange={(e) => onUpdateClip(clip.id, { text: { ...textStyle, fontFamily: e.target.value } })}
                style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                className="w-full text-xs p-1.5 rounded-lg border"
              >
                <option value="Inter Variable, sans-serif">Inter (Tiếng Việt)</option>
                <option value="Georgia, serif">Serif Cổ điển</option>
                <option value="Impact, sans-serif">Impact Đậm</option>
                <option value="monospace">Monospace</option>
                <option value="system-ui, sans-serif">Hệ thống</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] opacity-70">Căn chỉnh</label>
              <select
                value={textStyle.align}
                onChange={(e) => onUpdateClip(clip.id, { text: { ...textStyle, align: e.target.value as 'left' | 'center' | 'right' } })}
                style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                className="w-full text-xs p-1.5 rounded-lg border"
              >
                <option value="left">Trái</option>
                <option value="center">Giữa</option>
                <option value="right">Phải</option>
              </select>
            </div>
          </div>
          <SliderRow label="Cỡ chữ" value={textStyle.fontSize} min={16} max={160} unit="px" onChange={(fontSize) => onUpdateClip(clip.id, { text: { ...textStyle, fontSize } })} />
          <div className="flex items-center justify-between text-xs">
            <span>Màu chữ</span>
            <input type="color" value={textStyle.color} onChange={(e) => onUpdateClip(clip.id, { text: { ...textStyle, color: e.target.value } })} className="w-9 h-6 bg-transparent cursor-pointer" />
          </div>
          <div className="grid grid-cols-5 gap-1">
            {TEXT_EFFECT_PRESETS.map((eff) => (
              <button
                key={eff.id}
                type="button"
                onClick={() => onUpdateClip(clip.id, { text: { ...textStyle, ...eff.patch } })}
                style={{ backgroundColor: 'var(--cc-surface-muted)', borderColor: 'var(--cc-border)' }}
                className="cursor-pointer py-1 rounded border text-[10px]"
              >
                {eff.name}
              </button>
            ))}
          </div>
          <SliderRow label="Viền chữ" value={textStyle.strokeWidth} min={0} max={16} onChange={(strokeWidth) => onUpdateClip(clip.id, { text: { ...textStyle, strokeWidth } })} />
          <label className="cursor-pointer flex items-center justify-between p-2 rounded-lg border text-xs" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}>
            <span>Nền chữ</span>
            <input type="checkbox" checked={textStyle.bgEnabled} onChange={(e) => onUpdateClip(clip.id, { text: { ...textStyle, bgEnabled: e.target.checked } })} className="accent-[#00C4CC]" />
          </label>
        </div>
      )
    }
    return null
  }

  if (embedded) {
    return (
      <div className="w-full h-full flex flex-col overflow-hidden select-none" style={{ backgroundColor: 'var(--cc-surface)', color: 'var(--cc-text-primary)' }}>
        <div className="flex items-center gap-1 p-1.5 border-b overflow-x-auto no-scrollbar" style={{ borderColor: 'var(--cc-border)' }}>
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setActiveGroup(g.id)}
              style={{
                backgroundColor: (activeGroup || groups[0]?.id) === g.id ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface-muted)',
              }}
              className="cursor-pointer px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap"
            >
              {g.label}
            </button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto p-3">{renderDrawerBody()}</div>
      </div>
    )
  }

  return (
    <div className="absolute top-2 right-2 bottom-2 z-20 flex items-start gap-2 pointer-events-none select-none">
      {/* Property Drawer (opens to the left of the 56px rail, max-height fits stage with own scroll) */}
      {activeGroupSpec && (
        <aside
          aria-label={`Thuộc tính ${activeGroupSpec.label}`}
          style={{
            backgroundColor: 'var(--cc-surface-elevated)',
            borderColor: 'var(--cc-border)',
            color: 'var(--cc-text-primary)',
          }}
          className="pointer-events-auto w-[310px] max-w-[calc(100vw-88px)] max-h-full rounded-xl border shadow-xl flex flex-col overflow-hidden"
        >
          <div className="px-3 py-2.5 border-b flex items-center justify-between gap-2 shrink-0" style={{ borderColor: 'var(--cc-border)' }}>
            <span className="text-xs font-bold truncate">{activeGroupSpec.label}</span>
            <button
              type="button"
              aria-label="Đóng bảng thuộc tính"
              onClick={() => setActiveGroup(null)}
              className="cursor-pointer p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 opacity-70 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3">{renderDrawerBody()}</div>
        </aside>
      )}

      {/* Floating Right Property Rail (w-[56px], Section 2.1) */}
      <nav
        aria-label="Thanh thuộc tính"
        style={{
          backgroundColor: 'var(--cc-surface-elevated)',
          borderColor: 'var(--cc-border)',
          color: 'var(--cc-text-primary)',
        }}
        className="pointer-events-auto w-[56px] max-h-full rounded-xl border shadow-lg py-1.5 px-1 flex flex-col items-center gap-1 overflow-y-auto no-scrollbar"
      >
        {groups.map((g) => {
          const Icon = g.icon
          const isActive = activeGroup === g.id
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => setActiveGroup(isActive ? null : g.id)}
              title={g.label}
              aria-label={g.label}
              className={`cursor-pointer w-full py-1.5 px-0.5 rounded-lg flex flex-col items-center justify-center gap-0.5 transition-colors ${
                isActive
                  ? 'bg-[#00C4CC]/15 text-[#00A8B0] font-semibold'
                  : 'opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="text-[9px] leading-tight text-center break-words max-w-full">{g.label}</span>
            </button>
          )
        })}
      </nav>
    </div>
  )
}
