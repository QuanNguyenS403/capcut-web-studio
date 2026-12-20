import React, { useState } from 'react'
import { Check, CopyCheck, Eye, RotateCcw, Sparkles } from 'lucide-react'
import {
  BLUSH_PRESETS,
  BODY_SLIDER_SPECS,
  CONTOUR_PRESETS,
  EYEBROW_PRESETS,
  EYELASH_PRESETS,
  EYELINER_PRESETS,
  EYESHADOW_PRESETS,
  FRECKLE_PRESETS,
  HIGHLIGHT_PRESETS,
  LIPSTICK_PRESETS,
  MAKEUP_CATEGORIES,
  MAKEUP_LOOK_PRESETS,
  PUPIL_LENS_PRESETS,
  RESHAPE_GROUPS,
  RETOUCH_FACE_SLIDERS,
  SKIN_TONE_PRESETS,
  createResetBeautyPatch,
  hasAnyBeautyEffect,
  type MakeupCategoryId,
  type MakeupPresetItem,
  type ReshapeSubGroupId,
} from '../../engine/retouchCatalog'
import {
  DEFAULT_MAKEUP_CONFIG,
  DEFAULT_RESHAPE_CONFIG,
  DEFAULT_RETOUCH_BODY,
  type BlushStyle,
  type Clip,
  type LipstickFinish,
  type MakeupConfig,
  type ReshapeConfig,
  type RetouchBodyConfig,
  type RetouchFaceConfig,
  type RetouchFaceTarget,
  type RetouchTabId,
} from '../../types/editor'

interface RetouchPanelProps {
  clip: Clip
  compareBefore: boolean
  onToggleCompareBefore: (val: boolean) => void
  onBeginUndoStep?: () => void
  onUpdateClip: (clipId: string, patch: Partial<Clip>) => void
  onApplyBeautyToAllClips?: (sourceClip: Clip) => void
}

const BeautySlider: React.FC<{
  label: string
  value: number
  min: number
  max: number
  unit?: string
  onStartDrag?: () => void
  onChange: (val: number) => void
}> = ({ label, value, min, max, unit = '', onStartDrag, onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span className="opacity-85 leading-tight pr-2">{label}</span>
      <span className="font-mono text-[10px] opacity-75 shrink-0">
        {value}
        {unit}
      </span>
    </div>
    <input
      type="range"
      aria-label={label}
      min={min}
      max={max}
      step={1}
      value={value}
      onPointerDown={() => onStartDrag?.()}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full accent-[#00C4CC] h-1.5 rounded-lg cursor-pointer"
    />
  </div>
)

const MAKEUP_PRESET_MAP: Record<Exclude<MakeupCategoryId, 'looks'>, MakeupPresetItem[]> = {
  lipstick: LIPSTICK_PRESETS,
  blush: BLUSH_PRESETS,
  eyeshadow: EYESHADOW_PRESETS,
  eyelashes: EYELASH_PRESETS,
  eyeliner: EYELINER_PRESETS,
  eyebrows: EYEBROW_PRESETS,
  contour: CONTOUR_PRESETS,
  highlight: HIGHLIGHT_PRESETS,
  freckles: FRECKLE_PRESETS,
  pupils: PUPIL_LENS_PRESETS,
}

export const RetouchPanel: React.FC<RetouchPanelProps> = ({
  clip,
  compareBefore,
  onToggleCompareBefore,
  onBeginUndoStep,
  onUpdateClip,
  onApplyBeautyToAllClips,
}) => {
  const [tab, setTab] = useState<RetouchTabId>('face')
  const [makeupCat, setMakeupCat] = useState<MakeupCategoryId>('looks')
  const [reshapeGroup, setReshapeGroup] = useState<ReshapeSubGroupId>('face')

  const retouch = clip.retouch
  const makeup = clip.makeup
  const reshape = clip.reshape
  const body = clip.retouchBody

  const updateFace = (patch: Partial<RetouchFaceConfig>) => {
    const nextSmooth = patch.smooth !== undefined ? patch.smooth : retouch.smooth
    onUpdateClip(clip.id, {
      beautySmooth: nextSmooth,
      retouch: { ...retouch, ...patch, smooth: nextSmooth },
    })
  }

  const updateMakeup = (patch: Partial<MakeupConfig>) => {
    onUpdateClip(clip.id, {
      makeup: { ...makeup, ...patch },
    })
  }

  const updateReshape = (patch: Partial<ReshapeConfig>) => {
    onUpdateClip(clip.id, {
      reshape: { ...reshape, ...patch },
    })
  }

  const updateBody = (patch: Partial<RetouchBodyConfig>) => {
    onUpdateClip(clip.id, {
      retouchBody: { ...body, ...patch },
    })
  }

  const anyActive = hasAnyBeautyEffect(clip)

  const activeLook =
    makeup.lookId !== 'none' && makeup.lookIntensity > 0
      ? MAKEUP_LOOK_PRESETS.find((l) => l.id === makeup.lookId)
      : undefined

  const getMakeupCatActive = (cat: MakeupCategoryId): boolean => {
    if (cat === 'looks') return Boolean(activeLook)
    const s = makeup[cat]
    if (s.presetId !== 'none' && s.intensity > 0) return true
    return Boolean(activeLook?.patch[cat]?.presetId && activeLook.patch[cat]?.presetId !== 'none')
  }

  const activeReshapeSpec = RESHAPE_GROUPS.find((g) => g.id === reshapeGroup) || RESHAPE_GROUPS[0]

  return (
    <div
      className="p-2.5 rounded-xl border space-y-2.5"
      style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface-muted)' }}
    >
      {/* Header: Làm đẹp + So sánh + Đặt lại */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-[#00C4CC] shrink-0" />
          <span className="text-[11px] font-bold truncate">Làm đẹp</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-pressed={compareBefore}
            onClick={() => onToggleCompareBefore(!compareBefore)}
            title="So sánh Trước / Sau làm đẹp"
            style={{
              borderColor: compareBefore ? 'var(--cc-accent)' : 'var(--cc-border)',
              backgroundColor: compareBefore ? 'rgba(0,196,204,0.18)' : 'var(--cc-surface)',
            }}
            className="cursor-pointer px-2 py-0.5 rounded-md border text-[10px] font-semibold flex items-center gap-1"
          >
            <Eye className="w-3 h-3" />
            So sánh
          </button>
          <button
            type="button"
            disabled={!anyActive}
            onClick={() => {
              onBeginUndoStep?.()
              onUpdateClip(clip.id, createResetBeautyPatch())
            }}
            title="Đặt lại toàn bộ làm đẹp"
            className="cursor-pointer disabled:opacity-40 px-1.5 py-0.5 rounded-md text-[10px] text-[#00A8B0] hover:underline flex items-center gap-0.5"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            Đặt lại
          </button>
        </div>
      </div>

      {/* Face Target + Apply All */}
      <div className="flex items-center justify-between gap-1.5 flex-wrap">
        <div className="flex items-center gap-1" role="group" aria-label="Chọn khuôn mặt">
          {([
            ['all', 'Tất cả'],
            ['face1', 'Mặt 1'],
            ['face2', 'Mặt 2'],
          ] as [RetouchFaceTarget, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                onBeginUndoStep?.()
                onUpdateClip(clip.id, { retouchTarget: id })
              }}
              style={{
                borderColor: clip.retouchTarget === id ? 'var(--cc-accent)' : 'var(--cc-border)',
                backgroundColor: clip.retouchTarget === id ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface)',
              }}
              className="cursor-pointer px-2 py-0.5 rounded-md border text-[10px] font-medium"
            >
              {label}
            </button>
          ))}
        </div>

        {onApplyBeautyToAllClips && (
          <button
            type="button"
            onClick={() => onApplyBeautyToAllClips(clip)}
            title="Áp dụng cài đặt làm đẹp hiện tại cho tất cả clip ảnh/video"
            style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}
            className="cursor-pointer px-2 py-0.5 rounded-md border text-[10px] font-semibold text-[#00A8B0] hover:border-[#00C4CC] flex items-center gap-1"
          >
            <CopyCheck className="w-3 h-3" />
            Áp dụng cho tất cả
          </button>
        )}
      </div>

      {/* 4 Official Tabs: Khuôn mặt | Trang điểm | Định hình | Cơ thể */}
      <div
        role="tablist"
        aria-label="Nhóm làm đẹp"
        className="grid grid-cols-4 gap-1 p-0.5 rounded-lg"
        style={{ backgroundColor: 'var(--cc-surface)' }}
      >
        {([
          ['face', 'Khuôn mặt'],
          ['makeup', 'Trang điểm'],
          ['reshape', 'Định hình'],
          ['body', 'Cơ thể'],
        ] as [RetouchTabId, string][]).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`cursor-pointer py-1.5 px-1 rounded-md text-[10px] font-semibold leading-tight text-center flex items-center justify-center ${
              tab === id ? 'bg-[#00C4CC] text-white' : 'opacity-70 hover:opacity-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: KHUÔN MẶT (Tông da + 9 thanh trượt) */}
      {tab === 'face' && (
        <div className="space-y-3 pt-0.5">
          {/* Tông da: Không + 9 swatches + Độ ấm & Cường độ */}
          <div className="space-y-2">
            <div className="text-[10px] font-semibold opacity-80">Tông da</div>
            <div className="grid grid-cols-5 gap-1.5">
              {SKIN_TONE_PRESETS.map((tone) => {
                const active = retouch.skinToneId === tone.id
                return (
                  <button
                    key={tone.id}
                    type="button"
                    title={tone.name}
                    aria-label={`Tông da ${tone.name}`}
                    onClick={() => {
                      onBeginUndoStep?.()
                      updateFace({
                        skinToneId: tone.id,
                        ...(tone.id !== 'none' && retouch.skinToneId === 'none'
                          ? { skinToneWarmth: 0, skinToneIntensity: 70 }
                          : {}),
                      })
                    }}
                    style={{
                      backgroundColor: tone.id === 'none' ? 'var(--cc-surface)' : tone.hex,
                      borderColor: active ? '#00C4CC' : 'var(--cc-border)',
                    }}
                    className={`cursor-pointer h-7 rounded-md border flex items-center justify-center text-[9px] font-medium ${
                      active ? 'ring-2 ring-[#00C4CC]' : ''
                    }`}
                  >
                    {tone.id === 'none' ? 'Không' : active ? <Check className="w-3 h-3 text-black/75" /> : null}
                  </button>
                )
              })}
            </div>

            {retouch.skinToneId !== 'none' && (
              <div className="p-2 rounded-lg border space-y-2" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}>
                <BeautySlider
                  label="Độ ấm"
                  value={retouch.skinToneWarmth}
                  min={-50}
                  max={50}
                  onStartDrag={onBeginUndoStep}
                  onChange={(skinToneWarmth) => updateFace({ skinToneWarmth })}
                />
                <BeautySlider
                  label="Cường độ tông da"
                  value={retouch.skinToneIntensity}
                  min={0}
                  max={100}
                  unit="%"
                  onStartDrag={onBeginUndoStep}
                  onChange={(skinToneIntensity) => updateFace({ skinToneIntensity })}
                />
              </div>
            )}
          </div>

          {/* 9 Face Retouch Sliders */}
          <div className="space-y-2 pt-1 border-t" style={{ borderColor: 'var(--cc-border)' }}>
            {RETOUCH_FACE_SLIDERS.map((s) => (
              <BeautySlider
                key={s.key}
                label={s.label}
                value={retouch[s.key]}
                min={s.min}
                max={s.max}
                onStartDrag={onBeginUndoStep}
                onChange={(val) => updateFace({ [s.key]: val })}
              />
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: TRANG ĐIỂM (11 danh mục đầy đủ Web + Desktop) */}
      {tab === 'makeup' && (
        <div className="space-y-3 pt-0.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold opacity-75">Danh mục trang điểm (11)</span>
            <button
              type="button"
              onClick={() => {
                onBeginUndoStep?.()
                onUpdateClip(clip.id, { makeup: structuredClone(DEFAULT_MAKEUP_CONFIG) })
              }}
              className="cursor-pointer text-[10px] text-[#00A8B0] hover:underline"
            >
              Gỡ trang điểm
            </button>
          </div>

          <div className="flex flex-wrap gap-1">
            {MAKEUP_CATEGORIES.map((cat) => {
              const selected = makeupCat === cat.id
              const active = getMakeupCatActive(cat.id)
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setMakeupCat(cat.id)}
                  style={{
                    borderColor: selected ? 'var(--cc-accent)' : 'var(--cc-border)',
                    backgroundColor: selected ? 'rgba(0,196,204,0.18)' : 'var(--cc-surface)',
                  }}
                  className="cursor-pointer px-2 py-1 rounded-md border text-[10px] font-medium flex items-center gap-1"
                >
                  <span>{cat.label}</span>
                  {active && <span className="w-1.5 h-1.5 rounded-full bg-[#00C4CC]" />}
                </button>
              )
            })}
          </div>

          {/* Active Category Controls */}
          {makeupCat === 'looks' ? (
            <div className="space-y-2.5 p-2 rounded-lg border" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}>
              <div className="grid grid-cols-2 gap-1.5">
                {MAKEUP_LOOK_PRESETS.map((look) => {
                  const isSel = makeup.lookId === look.id
                  return (
                    <button
                      key={look.id}
                      type="button"
                      onClick={() => {
                        onBeginUndoStep?.()
                        updateMakeup({
                          lookId: look.id,
                          lookIntensity: look.id === 'none' ? 80 : makeup.lookIntensity || 80,
                        })
                      }}
                      style={{
                        borderColor: isSel ? 'var(--cc-accent)' : 'var(--cc-border)',
                        backgroundColor: isSel ? 'rgba(0,196,204,0.14)' : 'var(--cc-surface-muted)',
                      }}
                      className="cursor-pointer px-2 py-1.5 rounded-lg border text-[10px] font-medium flex items-center gap-1.5 text-left"
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                        style={{ backgroundColor: look.previewColor === 'transparent' ? 'var(--cc-surface)' : look.previewColor }}
                      />
                      <span className="leading-tight">{look.name}</span>
                    </button>
                  )
                })}
              </div>
              {makeup.lookId !== 'none' && (
                <BeautySlider
                  label="Cường độ bộ trang điểm"
                  value={makeup.lookIntensity}
                  min={0}
                  max={100}
                  unit="%"
                  onStartDrag={onBeginUndoStep}
                  onChange={(lookIntensity) => updateMakeup({ lookIntensity })}
                />
              )}
            </div>
          ) : (
            (() => {
              const catId = makeupCat
              const presets = MAKEUP_PRESET_MAP[catId]
              const current = makeup[catId]
              const lookInherited =
                current.presetId === 'none' && activeLook?.patch[catId]?.presetId && activeLook.patch[catId]?.presetId !== 'none'
                  ? activeLook.patch[catId]
                  : undefined
              const patchCat = (patch: Partial<typeof current>) => {
                updateMakeup({
                  [catId]: { ...current, ...patch },
                } as Partial<MakeupConfig>)
              }

              return (
                <div className="space-y-2.5 p-2 rounded-lg border" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}>
                  {lookInherited && (
                    <div className="text-[10px] px-2 py-1 rounded bg-[#00C4CC]/10 text-[#00A8B0]">
                      Đang dùng theo bộ "{activeLook?.name}" (chọn mẫu bên dưới để tùy chỉnh riêng)
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    {presets.map((p) => {
                      const isSel = current.presetId === p.id
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            onBeginUndoStep?.()
                            patchCat({
                              presetId: p.id,
                              ...(p.color ? { color: p.color } : {}),
                              intensity: p.id === 'none' ? 0 : current.intensity > 0 ? current.intensity : 65,
                            })
                          }}
                          style={{
                            borderColor: isSel ? 'var(--cc-accent)' : 'var(--cc-border)',
                            backgroundColor: isSel ? 'rgba(0,196,204,0.14)' : 'var(--cc-surface-muted)',
                          }}
                          className="cursor-pointer px-2 py-1.5 rounded-lg border text-[10px] font-medium flex items-center gap-1.5 text-left"
                        >
                          {p.color && (
                            <span
                              className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                              style={{ backgroundColor: p.color === 'transparent' ? 'var(--cc-surface)' : p.color }}
                            />
                          )}
                          <span className="leading-tight">{p.name}</span>
                        </button>
                      )
                    })}
                  </div>

                  {/* Chất son cho Son môi */}
                  {catId === 'lipstick' && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold opacity-75">Chất son</div>
                      <div className="grid grid-cols-3 gap-1">
                        {([
                          ['matte', 'Lì (Matte)'],
                          ['velvet', 'Nhung (Velvet)'],
                          ['gloss', 'Bóng (Gloss)'],
                        ] as [LipstickFinish, string][]).map(([fin, lbl]) => (
                          <button
                            key={fin}
                            type="button"
                            onClick={() => {
                              onBeginUndoStep?.()
                              updateMakeup({ lipstick: { ...makeup.lipstick, finish: fin } })
                            }}
                            style={{
                              borderColor: makeup.lipstick.finish === fin ? 'var(--cc-accent)' : 'var(--cc-border)',
                              backgroundColor: makeup.lipstick.finish === fin ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface-muted)',
                            }}
                            className="cursor-pointer py-1 px-1 rounded-md border text-[9px] font-semibold leading-tight text-center"
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Kiểu đánh má hồng */}
                  {catId === 'blush' && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold opacity-75">Kiểu tán má</div>
                      <div className="grid grid-cols-3 gap-1">
                        {([
                          ['classic', 'Cổ điển'],
                          ['sunkissed', 'Nắng hè'],
                          ['lifted', 'Nâng gò má'],
                        ] as [BlushStyle, string][]).map(([st, lbl]) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => {
                              onBeginUndoStep?.()
                              updateMakeup({ blush: { ...makeup.blush, style: st } })
                            }}
                            style={{
                              borderColor: makeup.blush.style === st ? 'var(--cc-accent)' : 'var(--cc-border)',
                              backgroundColor: makeup.blush.style === st ? 'rgba(0,196,204,0.16)' : 'var(--cc-surface-muted)',
                            }}
                            className="cursor-pointer py-1 px-1 rounded-md border text-[9px] font-semibold leading-tight text-center"
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <BeautySlider
                    label={`Cường độ ${MAKEUP_CATEGORIES.find((c) => c.id === catId)?.label.toLowerCase()}`}
                    value={current.intensity}
                    min={0}
                    max={100}
                    unit="%"
                    onStartDrag={onBeginUndoStep}
                    onChange={(intensity) => patchCat({ intensity })}
                  />
                </div>
              )
            })()
          )}
        </div>
      )}

      {/* TAB 3: ĐỊNH HÌNH (5 nhóm con, 25 thanh trượt) */}
      {tab === 'reshape' && (
        <div className="space-y-2.5 pt-0.5">
          <div className="flex flex-wrap gap-1">
            {RESHAPE_GROUPS.map((grp) => {
              const active = reshapeGroup === grp.id
              const hasVal = grp.sliders.some((s) => reshape[s.key] !== 0)
              return (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => setReshapeGroup(grp.id)}
                  style={{
                    borderColor: active ? 'var(--cc-accent)' : 'var(--cc-border)',
                    backgroundColor: active ? 'rgba(0,196,204,0.18)' : 'var(--cc-surface)',
                  }}
                  className="cursor-pointer px-2 py-1 rounded-md border text-[10px] font-medium flex items-center gap-1"
                >
                  <span>{grp.label}</span>
                  {hasVal && <span className="w-1.5 h-1.5 rounded-full bg-[#00C4CC]" />}
                </button>
              )
            })}
          </div>

          <div className="p-2 rounded-lg border space-y-2" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold">{activeReshapeSpec.label}</span>
              <button
                type="button"
                onClick={() => {
                  onBeginUndoStep?.()
                  const resetGrp: Partial<ReshapeConfig> = {}
                  for (const s of activeReshapeSpec.sliders) resetGrp[s.key] = 0
                  updateReshape(resetGrp)
                }}
                className="cursor-pointer text-[10px] text-[#00A8B0] hover:underline"
              >
                Đặt lại nhóm
              </button>
            </div>
            {activeReshapeSpec.sliders.map((s) => (
              <BeautySlider
                key={s.key}
                label={s.label}
                value={reshape[s.key]}
                min={s.min}
                max={s.max}
                onStartDrag={onBeginUndoStep}
                onChange={(val) => updateReshape({ [s.key]: val })}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              onBeginUndoStep?.()
              onUpdateClip(clip.id, { reshape: { ...DEFAULT_RESHAPE_CONFIG } })
            }}
            style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}
            className="cursor-pointer w-full py-1 rounded-lg border text-[10px] opacity-80 hover:opacity-100"
          >
            Đặt lại toàn bộ Định hình
          </button>
        </div>
      )}

      {/* TAB 4: CƠ THỂ (12 thanh trượt) */}
      {tab === 'body' && (
        <div className="space-y-2.5 pt-0.5">
          <div className="space-y-2 p-2 rounded-lg border" style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}>
            {BODY_SLIDER_SPECS.map((s) => (
              <BeautySlider
                key={s.key}
                label={s.label}
                value={body[s.key]}
                min={s.min}
                max={s.max}
                onStartDrag={onBeginUndoStep}
                onChange={(val) => updateBody({ [s.key]: val })}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              onBeginUndoStep?.()
              onUpdateClip(clip.id, { retouchBody: { ...DEFAULT_RETOUCH_BODY } })
            }}
            style={{ borderColor: 'var(--cc-border)', backgroundColor: 'var(--cc-surface)' }}
            className="cursor-pointer w-full py-1 rounded-lg border text-[10px] opacity-80 hover:opacity-100"
          >
            Đặt lại toàn bộ Cơ thể
          </button>
        </div>
      )}
    </div>
  )
}
