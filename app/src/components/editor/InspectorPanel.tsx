import React, { useState } from 'react'
import {
  Activity,
  AudioWaveform,
  Crosshair,
  Diamond,
  FlipHorizontal2,
  FlipVertical2,
  Gauge,
  Palette,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Video,
  Volume2,
} from 'lucide-react'
import { ANIMATION_PRESETS, FILTER_PRESETS, SPEED_CURVE_PRESETS } from '../../engine/catalog'
import { TEXT_EFFECT_PRESETS } from './AssetSidebar'
import {
  ASPECT_RATIOS,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_TEXT_STYLE,
  type AspectRatio,
  type AudioEffectPreset,
  type BlendMode,
  type Clip,
  type ColorAdjustment,
  type KeyframeProperty,
  type MaskShape,
  type Project,
} from '../../types/editor'

type InspectorTab = 'video' | 'speed' | 'animation' | 'adjust' | 'audio' | 'text' | 'tracking'

interface InspectorPanelProps {
  clip: Clip | null
  project?: Project
  playheadTime: number
  trackingBusy?: boolean
  embedded?: boolean
  onUpdateClip: (clipId: string, patch: Partial<Clip>) => void
  onUpdateProject?: (patch: Partial<Project>) => void
  onToggleKeyframe: (clipId: string, property: KeyframeProperty, value: number) => void
  onRemoveEffect: (clipId: string, instanceId: string) => void
  onTrackClipMotion?: (clipId: string, targetX: number, targetY: number, boxSize: number) => void
  onClearMotionTrack?: (clipId: string) => void
  onAnalyzeClipBeats?: (clip: Clip) => void
  onSpeakTextClip?: (clip: Clip) => void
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
      <span className="text-zinc-300">{label}</span>
      <div className="flex items-center gap-1.5">
        <span className="font-mono text-zinc-400">
          {value}
          {unit}
        </span>
        {onKeyframe && (
          <button
            onClick={onKeyframe}
            title="Add/Remove Keyframe at Playhead"
            className={`cursor-pointer p-0.5 rounded transition-colors ${
              keyframeActive ? 'text-[#00E5FF]' : 'text-zinc-600 hover:text-zinc-300'
            }`}
          >
            <Diamond className={`w-3 h-3 ${keyframeActive ? 'fill-[#00E5FF]' : ''}`} />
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
      className="w-full accent-[#00E5FF] h-1.5 bg-[#222227] rounded-lg cursor-pointer"
    />
  </div>
)

function getDefaultTabForKind(kind: Clip['kind']): InspectorTab {
  if (kind === 'text') return 'text'
  if (kind === 'audio') return 'audio'
  if (kind === 'adjustment') return 'adjust'
  return 'video'
}

function getTabsForClip(clip: Clip): { id: InspectorTab; label: string; icon: React.ComponentType<{ className?: string }> }[] {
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

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  clip,
  project,
  playheadTime,
  trackingBusy = false,
  embedded = false,
  onUpdateClip,
  onUpdateProject,
  onToggleKeyframe,
  onRemoveEffect,
  onTrackClipMotion,
  onClearMotionTrack,
  onAnalyzeClipBeats,
  onSpeakTextClip,
}) => {
  const [tab, setTab] = useState<InspectorTab>(() => (clip ? getDefaultTabForKind(clip.kind) : 'video'))
  const [prevClipKey, setPrevClipKey] = useState<string | null>(() => (clip ? `${clip.id}:${clip.kind}` : null))
  const [videoSub, setVideoSub] = useState<'basic' | 'cutout' | 'mask' | 'enhance'>('basic')
  const [trackTargetX, setTrackTargetX] = useState(0)
  const [trackTargetY, setTrackTargetY] = useState(0)
  const [trackBoxSize, setTrackBoxSize] = useState(16)

  const clipKey = clip ? `${clip.id}:${clip.kind}` : null
  if (clipKey !== prevClipKey) {
    setPrevClipKey(clipKey)
    if (clip) {
      setTab(getDefaultTabForKind(clip.kind))
      setVideoSub('basic')
      setTrackTargetX(clip.motionTrack?.targetX ?? clip.x)
      setTrackTargetY(clip.motionTrack?.targetY ?? clip.y)
      setTrackBoxSize(clip.motionTrack?.boxSize ?? 16)
    }
  }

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
                <input
                  value={project.name}
                  onChange={(e) => onUpdateProject?.({ name: e.target.value })}
                  className="w-full bg-[#111113] text-white px-2.5 py-1.5 rounded-lg border border-white/[0.08] focus:border-[#00E5FF] outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Aspect Ratio</label>
                <select
                  value={project.aspectRatio}
                  onChange={(e) => {
                    const ratio = e.target.value as AspectRatio
                    onUpdateProject?.({
                      aspectRatio: ratio,
                      width: ASPECT_RATIOS[ratio].width,
                      height: ASPECT_RATIOS[ratio].height,
                    })
                  }}
                  className="cursor-pointer w-full bg-[#111113] text-zinc-100 px-2.5 py-1.5 rounded-lg border border-white/[0.08] outline-none"
                >
                  {(Object.keys(ASPECT_RATIOS) as AspectRatio[]).map((ratio) => (
                    <option key={ratio} value={ratio}>
                      {ASPECT_RATIOS[ratio].label} ({ASPECT_RATIOS[ratio].width}×{ASPECT_RATIOS[ratio].height})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-lg bg-[#222227] border border-white/[0.06]">
                  <div className="text-[10px] text-zinc-400">Resolution</div>
                  <div className="font-mono text-xs font-semibold text-white mt-0.5">
                    {project.width} × {project.height}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#222227] border border-white/[0.06]">
                  <label className="text-[10px] text-zinc-400 block">Frame Rate</label>
                  <select
                    value={project.fps}
                    onChange={(e) => onUpdateProject?.({ fps: Number(e.target.value) })}
                    className="cursor-pointer w-full bg-transparent font-mono text-xs font-semibold text-[#00E5FF] outline-none mt-0.5"
                  >
                    <option value={24} className="bg-[#18181c]">24 fps</option>
                    <option value={30} className="bg-[#18181c]">30 fps</option>
                    <option value={60} className="bg-[#18181c]">60 fps</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-white/[0.08] space-y-2.5">
                <div className="text-[11px] font-semibold text-zinc-300">Canvas Background Fill</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => onUpdateProject?.({ canvasBgMode: 'color' })}
                    className={`cursor-pointer py-1.5 rounded-lg text-[11px] font-medium border ${
                      (project.canvasBgMode || 'color') === 'color'
                        ? 'bg-[#00C4CC]/20 border-[#00E5FF] text-[#00E5FF]'
                        : 'bg-[#222227] border-white/[0.08] text-zinc-300'
                    }`}
                  >
                    Solid Color
                  </button>
                  <button
                    onClick={() => onUpdateProject?.({ canvasBgMode: 'blur' })}
                    className={`cursor-pointer py-1.5 rounded-lg text-[11px] font-medium border ${
                      project.canvasBgMode === 'blur'
                        ? 'bg-[#00C4CC]/20 border-[#00E5FF] text-[#00E5FF]'
                        : 'bg-[#222227] border-white/[0.08] text-zinc-300'
                    }`}
                  >
                    Blur Fill
                  </button>
                </div>

                {(project.canvasBgMode || 'color') === 'color' && (
                  <div className="flex items-center justify-between p-2 rounded-lg bg-[#222227] border border-white/[0.06]">
                    <span className="text-zinc-300">Canvas Color</span>
                    <input
                      type="color"
                      value={project.canvasBgColor || '#05060a'}
                      onChange={(e) => onUpdateProject?.({ canvasBgColor: e.target.value })}
                      className="w-9 h-6 rounded bg-transparent cursor-pointer"
                    />
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-zinc-500 text-center py-8">
              Select any video, audio, text, sticker, or adjustment clip on the timeline to edit its details.
            </p>
          )}
        </div>
      </aside>
    )
  }

  const localTime = Math.max(0, playheadTime - clip.start)
  const hasKf = (prop: KeyframeProperty) =>
    clip.keyframes.some((k) => k.property === prop && Math.abs(k.time - localTime) < 0.08)

  const updateAdj = (key: keyof ColorAdjustment, val: number) => {
    onUpdateClip(clip.id, { adjustments: { ...clip.adjustments, [key]: val } })
  }

  const tabs = getTabsForClip(clip)
  const activeTab: InspectorTab = tabs.some((t) => t.id === tab) ? tab : getDefaultTabForKind(clip.kind)

  return (
    <aside
      className={
        embedded
          ? 'w-full h-full bg-[#141418] flex flex-col overflow-hidden select-none'
          : 'w-[324px] shrink-0 bg-[#18181c] border-l border-white/[0.08] flex flex-col h-full overflow-hidden select-none'
      }
    >
      {/* Header */}
      {!embedded && (
        <div className="px-3 py-2 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-white truncate">{clip.name}</span>
          <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-[#222227] text-[#00E5FF] shrink-0">{clip.kind}</span>
        </div>
      )}

      {/* Tabs — cleanly distributed with zero horizontal clipping */}
      <div
        className="grid border-b border-white/[0.08] bg-[#111113] px-1 pt-1 gap-0.5 shrink-0"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
      >
        {tabs.map((t) => {
          const Icon = t.icon
          const active = activeTab === t.id
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`cursor-pointer min-w-0 min-h-[36px] py-1.5 px-0.5 rounded-t-md text-[10px] font-medium flex flex-col items-center justify-center gap-0.5 leading-tight whitespace-nowrap overflow-hidden transition-colors ${
                active ? 'bg-[#18181c] text-[#00E5FF] border-t border-x border-white/[0.08]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-full">{t.label}</span>
            </button>
          )
        })}
      </div>

      {/* Panel Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {activeTab === 'video' && (
          <>
            <div className="grid grid-cols-4 gap-1 bg-[#111113] p-1 rounded-lg">
              {(['basic', 'cutout', 'mask', 'enhance'] as const).map((sub) => (
                <button
                  key={sub}
                  onClick={() => setVideoSub(sub)}
                  className={`cursor-pointer py-1 rounded text-[11px] font-medium capitalize transition-colors ${
                    videoSub === sub ? 'bg-[#00C4CC] text-[#111113] font-semibold' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {sub}
                </button>
              ))}
            </div>

            {videoSub === 'basic' && (
              <div className="space-y-3">
                <SliderRow
                  label="Scale"
                  value={clip.scale}
                  min={10}
                  max={350}
                  unit="%"
                  keyframeActive={hasKf('scale')}
                  onKeyframe={() => onToggleKeyframe(clip.id, 'scale', clip.scale)}
                  onChange={(scale) => onUpdateClip(clip.id, { scale })}
                />
                <SliderRow
                  label="Position X"
                  value={clip.x}
                  min={-200}
                  max={200}
                  unit="%"
                  keyframeActive={hasKf('x')}
                  onKeyframe={() => onToggleKeyframe(clip.id, 'x', clip.x)}
                  onChange={(x) => onUpdateClip(clip.id, { x })}
                />
                <SliderRow
                  label="Position Y"
                  value={clip.y}
                  min={-200}
                  max={200}
                  unit="%"
                  keyframeActive={hasKf('y')}
                  onKeyframe={() => onToggleKeyframe(clip.id, 'y', clip.y)}
                  onChange={(y) => onUpdateClip(clip.id, { y })}
                />
                <SliderRow
                  label="Rotation"
                  value={clip.rotation}
                  min={-180}
                  max={180}
                  unit="°"
                  keyframeActive={hasKf('rotation')}
                  onKeyframe={() => onToggleKeyframe(clip.id, 'rotation', clip.rotation)}
                  onChange={(rotation) => onUpdateClip(clip.id, { rotation })}
                />
                <SliderRow
                  label="Opacity"
                  value={clip.opacity}
                  min={0}
                  max={100}
                  unit="%"
                  keyframeActive={hasKf('opacity')}
                  onKeyframe={() => onToggleKeyframe(clip.id, 'opacity', clip.opacity)}
                  onChange={(opacity) => onUpdateClip(clip.id, { opacity })}
                />
                <SliderRow
                  label="Corner Radius"
                  value={clip.cornerRadius}
                  min={0}
                  max={50}
                  unit="%"
                  onChange={(cornerRadius) => onUpdateClip(clip.id, { cornerRadius })}
                />

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    onClick={() => onUpdateClip(clip.id, { flipH: !clip.flipH })}
                    className={`cursor-pointer flex-1 py-1.5 rounded border text-xs flex items-center justify-center gap-1 ${
                      clip.flipH ? 'bg-[#00C4CC]/20 border-[#00E5FF] text-[#00E5FF]' : 'bg-[#222227] border-white/[0.08] text-zinc-300'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" /> Flip H
                  </button>
                  <button
                    onClick={() => onUpdateClip(clip.id, { flipV: !clip.flipV })}
                    className={`cursor-pointer flex-1 py-1.5 rounded border text-xs flex items-center justify-center gap-1 ${
                      clip.flipV ? 'bg-[#00C4CC]/20 border-[#00E5FF] text-[#00E5FF]' : 'bg-[#222227] border-white/[0.08] text-zinc-300'
                    }`}
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" /> Flip V
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-zinc-300">Blend Mode</label>
                  <select
                    value={clip.blendMode}
                    onChange={(e) => onUpdateClip(clip.id, { blendMode: e.target.value as BlendMode })}
                    className="cursor-pointer w-full bg-[#222227] text-xs text-zinc-200 p-1.5 rounded border border-white/[0.08]"
                  >
                    {(['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'difference'] as BlendMode[]).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="pt-2 border-t border-white/[0.08] space-y-2">
                  <div className="text-[11px] font-semibold text-zinc-300">Crop Frame (%)</div>
                  <div className="grid grid-cols-2 gap-2">
                    <SliderRow label="Left" value={clip.cropLeft} min={0} max={45} onChange={(cropLeft) => onUpdateClip(clip.id, { cropLeft })} />
                    <SliderRow label="Right" value={clip.cropRight} min={0} max={45} onChange={(cropRight) => onUpdateClip(clip.id, { cropRight })} />
                    <SliderRow label="Top" value={clip.cropTop} min={0} max={45} onChange={(cropTop) => onUpdateClip(clip.id, { cropTop })} />
                    <SliderRow label="Bottom" value={clip.cropBottom} min={0} max={45} onChange={(cropBottom) => onUpdateClip(clip.id, { cropBottom })} />
                  </div>
                </div>

                {clip.effects.length > 0 && (
                  <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
                    <div className="text-[11px] font-semibold text-zinc-300">Applied Effects ({clip.effects.length})</div>
                    {clip.effects.map((ef) => (
                      <div key={ef.instanceId} className="flex items-center justify-between bg-[#222227] px-2 py-1.5 rounded text-xs">
                        <span className="text-zinc-200 truncate">{ef.name}</span>
                        <button
                          onClick={() => onRemoveEffect(clip.id, ef.instanceId)}
                          className="cursor-pointer text-zinc-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {videoSub === 'cutout' && (
              <div className="space-y-3">
                <label className="cursor-pointer flex items-center justify-between p-2.5 rounded-lg bg-[#222227] border border-white/[0.08]">
                  <span className="text-xs font-medium text-white">Chroma Key (Green Screen)</span>
                  <input
                    type="checkbox"
                    checked={clip.chromaKey.enabled}
                    onChange={(e) =>
                      onUpdateClip(clip.id, { chromaKey: { ...clip.chromaKey, enabled: e.target.checked } })
                    }
                    className="accent-[#00E5FF]"
                  />
                </label>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-300">Key Color</span>
                  <input
                    type="color"
                    value={clip.chromaKey.color}
                    onChange={(e) =>
                      onUpdateClip(clip.id, { chromaKey: { ...clip.chromaKey, color: e.target.value } })
                    }
                    className="w-10 h-6 rounded bg-transparent cursor-pointer"
                  />
                </div>

                <SliderRow
                  label="Strength / Similarity"
                  value={clip.chromaKey.similarity}
                  min={5}
                  max={100}
                  onChange={(similarity) =>
                    onUpdateClip(clip.id, { chromaKey: { ...clip.chromaKey, similarity } })
                  }
                />
                <SliderRow
                  label="Edge Feather"
                  value={clip.chromaKey.smoothness}
                  min={0}
                  max={100}
                  onChange={(smoothness) =>
                    onUpdateClip(clip.id, { chromaKey: { ...clip.chromaKey, smoothness } })
                  }
                />
                <SliderRow
                  label="Spill Suppression"
                  value={clip.chromaKey.spill}
                  min={0}
                  max={100}
                  onChange={(spill) =>
                    onUpdateClip(clip.id, { chromaKey: { ...clip.chromaKey, spill } })
                  }
                />

                <label className="cursor-pointer flex items-center justify-between p-2.5 rounded-lg bg-[#222227] border border-white/[0.08]">
                  <div>
                    <div className="text-xs font-medium text-white">Smart AI Cutout</div>
                    <div className="text-[10px] text-zinc-400">Edge-aware multi-pass cutout</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={clip.smartCutout}
                    onChange={(e) => onUpdateClip(clip.id, { smartCutout: e.target.checked })}
                    className="accent-[#00E5FF]"
                  />
                </label>
              </div>
            )}

            {videoSub === 'mask' && (
              <div className="space-y-3">
                <div className="grid grid-cols-4 gap-1.5">
                  {(['none', 'circle', 'rect', 'star', 'heart', 'linear', 'mirror'] as MaskShape[]).map((shape) => (
                    <button
                      key={shape}
                      onClick={() => onUpdateClip(clip.id, { mask: { ...clip.mask, shape } })}
                      className={`cursor-pointer py-1.5 rounded text-[11px] capitalize border ${
                        clip.mask.shape === shape
                          ? 'bg-[#00C4CC]/20 border-[#00E5FF] text-[#00E5FF]'
                          : 'bg-[#222227] border-white/[0.08] text-zinc-300'
                      }`}
                    >
                      {shape}
                    </button>
                  ))}
                </div>
                <SliderRow label="Mask X" value={clip.mask.x} min={-100} max={100} onChange={(x) => onUpdateClip(clip.id, { mask: { ...clip.mask, x } })} />
                <SliderRow label="Mask Y" value={clip.mask.y} min={-100} max={100} onChange={(y) => onUpdateClip(clip.id, { mask: { ...clip.mask, y } })} />
                <SliderRow label="Width" value={clip.mask.width} min={5} max={100} unit="%" onChange={(width) => onUpdateClip(clip.id, { mask: { ...clip.mask, width } })} />
                <SliderRow label="Height" value={clip.mask.height} min={5} max={100} unit="%" onChange={(height) => onUpdateClip(clip.id, { mask: { ...clip.mask, height } })} />
                <SliderRow label="Rotation" value={clip.mask.rotation} min={-180} max={180} unit="°" onChange={(rotation) => onUpdateClip(clip.id, { mask: { ...clip.mask, rotation } })} />
                <SliderRow label="Feather" value={clip.mask.feather} min={0} max={100} unit="%" onChange={(feather) => onUpdateClip(clip.id, { mask: { ...clip.mask, feather } })} />
                <label className="cursor-pointer flex items-center justify-between p-2 rounded bg-[#222227] border border-white/[0.08] text-xs">
                  <span>Invert Mask</span>
                  <input
                    type="checkbox"
                    checked={clip.mask.invert}
                    onChange={(e) => onUpdateClip(clip.id, { mask: { ...clip.mask, invert: e.target.checked } })}
                    className="accent-[#00E5FF]"
                  />
                </label>
              </div>
            )}

            {videoSub === 'enhance' && (
              <div className="space-y-3">
                <SliderRow label="Beauty / Skin Smooth" value={clip.beautySmooth} min={0} max={100} onChange={(beautySmooth) => onUpdateClip(clip.id, { beautySmooth })} />
                <label className="cursor-pointer flex items-center justify-between p-2.5 rounded-lg bg-[#222227] border border-white/[0.08] text-xs">
                  <span>Stabilize Shaky Footage</span>
                  <input
                    type="checkbox"
                    checked={clip.stabilize}
                    onChange={(e) => onUpdateClip(clip.id, { stabilize: e.target.checked })}
                    className="accent-[#00E5FF]"
                  />
                </label>
              </div>
            )}
          </>
        )}

        {activeTab === 'speed' && (
          <div className="space-y-3">
            <SliderRow
              label="Normal Speed"
              value={clip.speed.rate}
              min={0.1}
              max={8}
              step={0.1}
              unit="x"
              onChange={(rate) => onUpdateClip(clip.id, { speed: { ...clip.speed, rate, curveId: 'none' } })}
            />
            <label className="cursor-pointer flex items-center justify-between p-2 rounded bg-[#222227] border border-white/[0.08] text-xs">
              <span>Reverse Playback</span>
              <input
                type="checkbox"
                checked={clip.speed.reverse}
                onChange={(e) => onUpdateClip(clip.id, { speed: { ...clip.speed, reverse: e.target.checked } })}
                className="accent-[#00E5FF]"
              />
            </label>

            <div className="text-[11px] font-semibold text-zinc-300 pt-1">Speed Ramp Curves</div>
            <div className="grid grid-cols-2 gap-1.5">
              {SPEED_CURVE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  onClick={() =>
                    onUpdateClip(clip.id, {
                      speed: { ...clip.speed, curveId: preset.id, points: preset.points },
                    })
                  }
                  className={`cursor-pointer p-2 rounded border text-xs text-left ${
                    clip.speed.curveId === preset.id
                      ? 'bg-[#00C4CC]/20 border-[#00E5FF] text-[#00E5FF]'
                      : 'bg-[#222227] border-white/[0.08] text-zinc-300'
                  }`}
                >
                  {preset.name}
                </button>
              ))}
            </div>

            <div className="bg-[#111113] border border-white/[0.08] rounded-lg p-2">
              <svg viewBox="0 0 240 90" className="w-full h-24">
                <line x1="0" y1="68" x2="240" y2="68" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 3" />
                <polyline
                  fill="none"
                  stroke="#00E5FF"
                  strokeWidth="2.5"
                  points={clip.speed.points
                    .map((p) => `${(p.x * 230 + 5).toFixed(1)},${(85 - Math.min(4, p.y) * 18).toFixed(1)}`)
                    .join(' ')}
                />
                {clip.speed.points.map((p, idx) => (
                  <circle
                    key={idx}
                    cx={p.x * 230 + 5}
                    cy={85 - Math.min(4, p.y) * 18}
                    r="4"
                    fill="#ffffff"
                    stroke="#00E5FF"
                    strokeWidth="2"
                  />
                ))}
              </svg>
            </div>
          </div>
        )}

        {activeTab === 'animation' && (
          <div className="space-y-4">
            {(['in', 'out', 'combo'] as const).map((grp) => (
              <div key={grp} className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase text-zinc-300">{grp} Animation</span>
                  {grp === 'in' && <span className="text-[10px] text-zinc-400">{clip.animation.inDuration}s</span>}
                  {grp === 'out' && <span className="text-[10px] text-zinc-400">{clip.animation.outDuration}s</span>}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {ANIMATION_PRESETS.filter((a) => a.group === grp).map((anim) => {
                    const current =
                      grp === 'in' ? clip.animation.inId : grp === 'out' ? clip.animation.outId : clip.animation.comboId
                    return (
                      <button
                        key={`${grp}-${anim.id}`}
                        onClick={() =>
                          onUpdateClip(clip.id, {
                            animation: {
                              ...clip.animation,
                              ...(grp === 'in' ? { inId: anim.id } : grp === 'out' ? { outId: anim.id } : { comboId: anim.id }),
                            },
                          })
                        }
                        className={`cursor-pointer px-2 py-1.5 rounded text-[11px] border text-left truncate ${
                          current === anim.id
                            ? 'bg-[#00C4CC]/20 border-[#00E5FF] text-[#00E5FF]'
                            : 'bg-[#222227] border-white/[0.08] text-zinc-300'
                        }`}
                      >
                        {anim.name}
                      </button>
                    )
                  })}
                </div>
                {grp === 'in' && (
                  <SliderRow
                    label="In Duration"
                    value={clip.animation.inDuration}
                    min={0.1}
                    max={3}
                    step={0.1}
                    unit="s"
                    onChange={(inDuration) =>
                      onUpdateClip(clip.id, { animation: { ...clip.animation, inDuration } })
                    }
                  />
                )}
                {grp === 'out' && (
                  <SliderRow
                    label="Out Duration"
                    value={clip.animation.outDuration}
                    min={0.1}
                    max={3}
                    step={0.1}
                    unit="s"
                    onChange={(outDuration) =>
                      onUpdateClip(clip.id, { animation: { ...clip.animation, outDuration } })
                    }
                  />
                )}
              </div>
            ))}
          </div>
        )}

        {activeTab === 'tracking' && (
          <div className="space-y-3">
            <div className="p-2.5 rounded-lg bg-[#222227] border border-white/[0.08] text-[11px] text-zinc-300">
              Block-matching motion tracker samples frames across this clip and writes <span className="text-[#00E5FF] font-semibold">X / Y</span> keyframes automatically.
            </div>
            <SliderRow label="Target Anchor X" value={trackTargetX} min={-90} max={90} unit="%" onChange={setTrackTargetX} />
            <SliderRow label="Target Anchor Y" value={trackTargetY} min={-90} max={90} unit="%" onChange={setTrackTargetY} />
            <SliderRow label="Patch Size" value={trackBoxSize} min={8} max={32} step={2} unit="px" onChange={setTrackBoxSize} />

            <button
              onClick={() => onTrackClipMotion?.(clip.id, trackTargetX, trackTargetY, trackBoxSize)}
              disabled={trackingBusy}
              className="cursor-pointer w-full py-2 rounded-lg bg-gradient-to-r from-[#00C4CC] to-[#00E5FF] text-[#111113] font-bold text-xs flex items-center justify-center gap-1.5 hover:brightness-110 disabled:opacity-50"
            >
              <Crosshair className="w-3.5 h-3.5" />
              {trackingBusy ? 'Tracking Motion...' : 'Track Motion'}
            </button>

            {clip.motionTrack?.tracked && (
              <div className="p-2.5 rounded-lg bg-[#00C4CC]/10 border border-[#00C4CC]/30 flex items-center justify-between text-xs">
                <span className="text-[#00E5FF]">Tracked ({clip.motionTrack.keyframeCount || clip.keyframes.length} keys)</span>
                <button
                  onClick={() => onClearMotionTrack?.(clip.id)}
                  className="cursor-pointer text-[11px] text-rose-300 hover:underline"
                >
                  Clear Track
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'adjust' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-200">Color Grading</span>
              <button
                onClick={() => onUpdateClip(clip.id, { adjustments: { ...DEFAULT_ADJUSTMENTS }, filterId: undefined })}
                className="cursor-pointer text-[11px] text-[#00E5FF] hover:underline flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>

            {clip.kind === 'adjustment' && (
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Adjustment Filter Preset</label>
                <select
                  value={clip.filterId || ''}
                  onChange={(e) => onUpdateClip(clip.id, { filterId: e.target.value || undefined })}
                  className="cursor-pointer w-full bg-[#222227] text-xs text-zinc-100 p-1.5 rounded border border-white/[0.08]"
                >
                  <option value="">None (Manual Sliders)</option>
                  {FILTER_PRESETS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.category})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <SliderRow
              label="Brightness"
              value={clip.adjustments.brightness}
              min={-100}
              max={100}
              keyframeActive={hasKf('brightness')}
              onKeyframe={() => onToggleKeyframe(clip.id, 'brightness', clip.adjustments.brightness)}
              onChange={(v) => updateAdj('brightness', v)}
            />
            <SliderRow
              label="Contrast"
              value={clip.adjustments.contrast}
              min={-100}
              max={100}
              keyframeActive={hasKf('contrast')}
              onKeyframe={() => onToggleKeyframe(clip.id, 'contrast', clip.adjustments.contrast)}
              onChange={(v) => updateAdj('contrast', v)}
            />
            <SliderRow
              label="Saturation"
              value={clip.adjustments.saturation}
              min={-100}
              max={100}
              keyframeActive={hasKf('saturation')}
              onKeyframe={() => onToggleKeyframe(clip.id, 'saturation', clip.adjustments.saturation)}
              onChange={(v) => updateAdj('saturation', v)}
            />
            <SliderRow label="Exposure" value={clip.adjustments.exposure} min={-100} max={100} onChange={(v) => updateAdj('exposure', v)} />
            <SliderRow label="Highlights" value={clip.adjustments.highlights} min={-100} max={100} onChange={(v) => updateAdj('highlights', v)} />
            <SliderRow label="Shadows" value={clip.adjustments.shadows} min={-100} max={100} onChange={(v) => updateAdj('shadows', v)} />
            <SliderRow label="Temperature" value={clip.adjustments.temperature} min={-100} max={100} onChange={(v) => updateAdj('temperature', v)} />
            <SliderRow label="Tint" value={clip.adjustments.tint} min={-100} max={100} onChange={(v) => updateAdj('tint', v)} />
            <SliderRow label="Hue" value={clip.adjustments.hue} min={-180} max={180} unit="°" onChange={(v) => updateAdj('hue', v)} />
            <SliderRow label="Sharpen" value={clip.adjustments.sharpen} min={0} max={100} onChange={(v) => updateAdj('sharpen', v)} />
            <SliderRow label="Fade" value={clip.adjustments.fade} min={0} max={100} onChange={(v) => updateAdj('fade', v)} />
            <SliderRow label="Vignette" value={clip.adjustments.vignette} min={0} max={100} onChange={(v) => updateAdj('vignette', v)} />
            <SliderRow label="Grain" value={clip.adjustments.grain} min={0} max={100} onChange={(v) => updateAdj('grain', v)} />
            <SliderRow label="Blur" value={clip.adjustments.blur} min={0} max={100} onChange={(v) => updateAdj('blur', v)} />
            {clip.filterId && (
              <SliderRow
                label="Filter LUT Intensity"
                value={clip.filterIntensity}
                min={0}
                max={100}
                unit="%"
                onChange={(filterIntensity) => onUpdateClip(clip.id, { filterIntensity })}
              />
            )}
          </div>
        )}

        {activeTab === 'audio' && (
          <div className="space-y-3">
            <SliderRow
              label="Volume"
              value={clip.volume}
              min={0}
              max={200}
              unit="%"
              keyframeActive={hasKf('volume')}
              onKeyframe={() => onToggleKeyframe(clip.id, 'volume', clip.volume)}
              onChange={(volume) => onUpdateClip(clip.id, { volume })}
            />
            <SliderRow label="Fade In" value={clip.fadeIn} min={0} max={5} step={0.1} unit="s" onChange={(fadeIn) => onUpdateClip(clip.id, { fadeIn })} />
            <SliderRow label="Fade Out" value={clip.fadeOut} min={0} max={5} step={0.1} unit="s" onChange={(fadeOut) => onUpdateClip(clip.id, { fadeOut })} />

            <label className="cursor-pointer flex items-center justify-between p-2 rounded bg-[#222227] border border-white/[0.08] text-xs">
              <span>Noise Reduction</span>
              <input
                type="checkbox"
                checked={clip.noiseReduction}
                onChange={(e) => onUpdateClip(clip.id, { noiseReduction: e.target.checked })}
                className="accent-[#00E5FF]"
              />
            </label>
            <label className="cursor-pointer flex items-center justify-between p-2 rounded bg-[#222227] border border-white/[0.08] text-xs">
              <span>Voice Isolation (AI)</span>
              <input
                type="checkbox"
                checked={clip.voiceIsolation}
                onChange={(e) => onUpdateClip(clip.id, { voiceIsolation: e.target.checked })}
                className="accent-[#00E5FF]"
              />
            </label>

            {onAnalyzeClipBeats && (
              <button
                onClick={() => onAnalyzeClipBeats(clip)}
                className="cursor-pointer w-full py-2 rounded-lg bg-[#222227] hover:bg-zinc-700/70 border border-[#00C4CC]/35 text-[#00E5FF] text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Activity className="w-3.5 h-3.5" /> Analyze Real Beats
              </button>
            )}

            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-zinc-300">Voice Changer Effects</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(['none', 'chipmunk', 'robot', 'deep', 'telephone', 'echo', 'radio', 'lofi'] as AudioEffectPreset[]).map((fx) => (
                  <button
                    key={fx}
                    onClick={() => onUpdateClip(clip.id, { audioEffect: fx })}
                    className={`cursor-pointer py-1.5 px-2 rounded text-xs capitalize border ${
                      clip.audioEffect === fx
                        ? 'bg-[#00C4CC]/20 border-[#00E5FF] text-[#00E5FF]'
                        : 'bg-[#222227] border-white/[0.08] text-zinc-300'
                    }`}
                  >
                    {fx}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'text' && (() => {
          const textStyle = clip.text ?? DEFAULT_TEXT_STYLE
          return (
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-300">Text Content</label>
                <textarea
                  rows={3}
                  value={textStyle.content}
                  onChange={(e) =>
                    onUpdateClip(clip.id, {
                      name: e.target.value.slice(0, 24) || 'Text',
                      text: { ...textStyle, content: e.target.value },
                    })
                  }
                  className="w-full bg-[#111113] text-xs text-white p-2 rounded border border-white/[0.08] focus:border-[#00E5FF] outline-none"
                />
              </div>

              {onSpeakTextClip && (
                <button
                  onClick={() => onSpeakTextClip(clip)}
                  className="cursor-pointer w-full py-1.5 rounded-lg bg-[#00C4CC]/15 hover:bg-[#00C4CC]/25 border border-[#00C4CC]/35 text-[#00E5FF] text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Volume2 className="w-3.5 h-3.5" /> Text-to-Speech (Generate Audio)
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-zinc-400">Font</label>
                  <select
                    value={textStyle.fontFamily}
                    onChange={(e) => onUpdateClip(clip.id, { text: { ...textStyle, fontFamily: e.target.value } })}
                    className="w-full bg-[#222227] text-xs text-zinc-100 p-1.5 rounded border border-white/[0.08]"
                  >
                    <option value="Inter Variable, sans-serif">Inter Bold</option>
                    <option value="Georgia, serif">Editorial Serif</option>
                    <option value="Impact, sans-serif">Impact Heavy</option>
                    <option value="monospace">Monospace Tech</option>
                    <option value="system-ui, sans-serif">System UI</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-zinc-400">Align</label>
                  <select
                    value={textStyle.align}
                    onChange={(e) =>
                      onUpdateClip(clip.id, { text: { ...textStyle, align: e.target.value as 'left' | 'center' | 'right' } })
                    }
                    className="w-full bg-[#222227] text-xs text-zinc-100 p-1.5 rounded border border-white/[0.08]"
                  >
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                </div>
              </div>

              <SliderRow
                label="Font Size"
                value={textStyle.fontSize}
                min={16}
                max={160}
                unit="px"
                onChange={(fontSize) => onUpdateClip(clip.id, { text: { ...textStyle, fontSize } })}
              />
              <SliderRow
                label="Font Weight"
                value={textStyle.fontWeight}
                min={300}
                max={900}
                step={100}
                onChange={(fontWeight) => onUpdateClip(clip.id, { text: { ...textStyle, fontWeight } })}
              />
              <SliderRow
                label="Line Height"
                value={textStyle.lineHeight}
                min={0.8}
                max={2.4}
                step={0.1}
                onChange={(lineHeight) => onUpdateClip(clip.id, { text: { ...textStyle, lineHeight } })}
              />

              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-300">Text Color</span>
                <input
                  type="color"
                  value={textStyle.color}
                  onChange={(e) => onUpdateClip(clip.id, { text: { ...textStyle, color: e.target.value } })}
                  className="w-9 h-6 bg-transparent cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-zinc-300">Text Effects</div>
                <div className="grid grid-cols-5 gap-1">
                  {TEXT_EFFECT_PRESETS.map((eff) => (
                    <button
                      key={eff.id}
                      onClick={() => onUpdateClip(clip.id, { text: { ...textStyle, ...eff.patch } })}
                      className="cursor-pointer py-1 rounded bg-[#222227] hover:bg-zinc-700 border border-white/[0.08] text-[10px] text-zinc-200"
                    >
                      {eff.name}
                    </button>
                  ))}
                </div>
              </div>

              <SliderRow
                label="Stroke Width"
                value={textStyle.strokeWidth}
                min={0}
                max={16}
                onChange={(strokeWidth) => onUpdateClip(clip.id, { text: { ...textStyle, strokeWidth } })}
              />
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-300">Stroke Color</span>
                <input
                  type="color"
                  value={textStyle.strokeColor}
                  onChange={(e) => onUpdateClip(clip.id, { text: { ...textStyle, strokeColor: e.target.value } })}
                  className="w-9 h-6 bg-transparent cursor-pointer"
                />
              </div>

              <SliderRow
                label="Shadow Blur"
                value={textStyle.shadowBlur}
                min={0}
                max={30}
                onChange={(shadowBlur) => onUpdateClip(clip.id, { text: { ...textStyle, shadowBlur } })}
              />

              <label className="cursor-pointer flex items-center justify-between p-2 rounded bg-[#222227] border border-white/[0.08] text-xs">
                <span>Background Plate / Bubble</span>
                <input
                  type="checkbox"
                  checked={textStyle.bgEnabled}
                  onChange={(e) => onUpdateClip(clip.id, { text: { ...textStyle, bgEnabled: e.target.checked } })}
                  className="accent-[#00E5FF]"
                />
              </label>

              {textStyle.bgEnabled && (
                <div className="space-y-2 p-2 rounded-lg bg-[#222227] border border-white/[0.06]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300">Plate Color</span>
                    <input
                      type="color"
                      value={textStyle.bgColor}
                      onChange={(e) => onUpdateClip(clip.id, { text: { ...textStyle, bgColor: e.target.value } })}
                      className="w-9 h-6 bg-transparent cursor-pointer"
                    />
                  </div>
                  <SliderRow
                    label="Plate Opacity"
                    value={textStyle.bgOpacity}
                    min={10}
                    max={100}
                    unit="%"
                    onChange={(bgOpacity) => onUpdateClip(clip.id, { text: { ...textStyle, bgOpacity } })}
                  />
                  <SliderRow
                    label="Plate Radius"
                    value={textStyle.bgRadius}
                    min={0}
                    max={40}
                    unit="px"
                    onChange={(bgRadius) => onUpdateClip(clip.id, { text: { ...textStyle, bgRadius } })}
                  />
                </div>
              )}
            </div>
          )
        })()}
      </div>
    </aside>
  )
}
