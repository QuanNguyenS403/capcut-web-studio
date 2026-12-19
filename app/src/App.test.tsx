import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import App from './App'
import { InspectorPanel } from './components/editor/InspectorPanel'
import { createDefaultClip, DEFAULT_TEXT_STYLE } from './types/editor'

// Mock Canvas 2D context for jsdom
beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
    save: vi.fn(),
    restore: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    roundRect: vi.fn(),
    rect: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    closePath: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    measureText: vi.fn(() => ({ width: 120 })),
    drawImage: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  })) as any
  HTMLCanvasElement.prototype.toDataURL = vi.fn(() => 'data:image/png;base64,iVBORw0KGgo=')
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:local-mock')
  globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ ok: false }), { status: 404 })) as any
})

describe('CapCut Web Studio UI', () => {
  it('renders full studio workspace with PRO UNLOCKED badge and tabs', () => {
    render(<App />)
    expect(screen.getByText('CapCut')).toBeTruthy()
    expect(screen.getByText('PRO UNLOCKED')).toBeTruthy()
    expect(screen.getByText('Export 4K')).toBeTruthy()

    // Switch sidebar tabs and check Concat catalog items
    fireEvent.click(screen.getByText('Effects'))
    expect(screen.getAllByText('Glitch').length).toBeGreaterThanOrEqual(1)

    fireEvent.click(screen.getByText('Filters'))
    expect(screen.getAllByText('VHS').length).toBeGreaterThanOrEqual(1)

    fireEvent.click(screen.getByText('Transitions'))
    expect(screen.getAllByText('Dissolve').length).toBeGreaterThanOrEqual(1)

    fireEvent.click(screen.getByText('Captions'))
    expect(screen.getByText('Auto Captions (Audio VAD)')).toBeTruthy()
    expect(screen.getByText('Export .SRT')).toBeTruthy()
    expect(screen.getByText('Export .VTT')).toBeTruthy()

    fireEvent.click(screen.getByText('AI Tools'))
    expect(screen.getByText('Chroma Key (Green Screen)')).toBeTruthy()
    expect(screen.getByText('Auto Captions Generator')).toBeTruthy()
  })

  it('switches cleanly between Editor Workspace and CapCut Home Space View', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Home' }))
    expect(screen.getByText('Create project')).toBeTruthy()
    expect(screen.getByText('9:16 TikTok / Reels')).toBeTruthy()
    expect(screen.getByText('16:9 YouTube')).toBeTruthy()

    // Creating a 9:16 project switches back to Editor with 1080x1920 resolution
    fireEvent.click(screen.getByText('9:16 TikTok / Reels'))
    expect(screen.getByText('1080×1920 · 30fps')).toBeTruthy()
    expect(screen.getByText('Export 4K')).toBeTruthy()
  })

  it('toggles Play and Pause cleanly via transport button', () => {
    render(<App />)
    const playBtn = screen.getByRole('button', { name: 'Play' })
    fireEvent.click(playBtn)
    const pauseBtn = screen.getByRole('button', { name: 'Pause' })
    expect(pauseBtn).toBeTruthy()
    fireEvent.click(pauseBtn)
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
  })

  it('adds Adjustment Layer and supports Compound / Uncompound from Timeline action bar', () => {
    const { container } = render(<App />)
    const inspector = container.querySelectorAll('aside')[1]!

    // Add Adjustment Layer -> opens Adjust tab directly
    fireEvent.click(screen.getByText('+ Adjustment Layer'))
    expect(within(inspector).getByText('Adjustment Filter Preset')).toBeTruthy()

    // Compound then Uncompound selected clip
    fireEvent.click(screen.getByText('Compound'))
    expect(screen.getByText('Uncompound')).toBeTruthy()
    fireEvent.click(screen.getByText('Uncompound'))
    expect(screen.getByText('Compound')).toBeTruthy()
  })

  it('opens Export 4K modal with all resolutions and formats unlocked', () => {
    render(<App />)
    fireEvent.click(screen.getByText('Export 4K'))
    expect(screen.getByRole('dialog', { name: 'Export Video Studio' })).toBeTruthy()
    expect(screen.getByText('Export Video Studio')).toBeTruthy()
    expect(screen.getByText('2160p 4K Ultra HD')).toBeTruthy()
    expect(screen.getByText('Start Local Export')).toBeTruthy()
  })

  it('allows switching to Video tab on a text clip and resets default tabs cleanly across clip types', () => {
    const { container } = render(<App />)
    const timeline = Array.from(container.querySelectorAll('section')).find((el) =>
      el.textContent?.includes('Title: CapCut Pro')
    )!
    const inspector = container.querySelectorAll('aside')[1]!

    // Initially non-text clip is selected -> Video panel is active
    expect(within(inspector).getByText('Blend Mode')).toBeTruthy()

    // Select text clip from timeline -> defaults to Text panel
    fireEvent.pointerDown(within(timeline).getByText('Title: CapCut Pro'))
    expect(within(inspector).getByText('Text Content')).toBeTruthy()

    // Clicking Video tab on the text clip opens Video Transform/Mask sub-panel
    fireEvent.click(within(inspector).getByRole('button', { name: 'Video' }))
    expect(within(inspector).getByText('Blend Mode')).toBeTruthy()
    expect(within(inspector).getByRole('button', { name: 'mask' })).toBeTruthy()
    expect(within(inspector).queryByText('Text Content')).toBeNull()

    // Switch back to Text tab, then select a non-text clip -> resets to Video instead of leaving tab='text'
    fireEvent.click(within(inspector).getByRole('button', { name: 'Text' }))
    expect(within(inspector).getByText('Text Content')).toBeTruthy()
    fireEvent.pointerDown(within(timeline).getByText('Cyber Studio 4K Backdrop'))
    expect(within(inspector).getByText('Blend Mode')).toBeTruthy()
    expect(within(inspector).queryByText('Text Content')).toBeNull()

    // Selecting an audio clip defaults to Audio panel
    fireEvent.pointerDown(within(timeline).getByText('Lo-Fi Chill Beat Loop'))
    expect(within(inspector).getByText('Voice Changer Effects')).toBeTruthy()
  })

  it('InspectorPanel preserves active tab across same-clip edits and resets when clip changes or becomes null', () => {
    const textClip = createDefaultClip({
      id: 'txt-1',
      trackId: 'tr-text',
      name: 'Title',
      kind: 'text',
      start: 0,
      duration: 3,
      text: { ...DEFAULT_TEXT_STYLE, content: 'Hello' },
    })
    const videoClip = createDefaultClip({
      id: 'vid-1',
      trackId: 'tr-vid',
      name: 'Clip 1',
      kind: 'video',
      start: 0,
      duration: 5,
    })
    const audioClip = createDefaultClip({
      id: 'aud-1',
      trackId: 'tr-aud',
      name: 'BGM',
      kind: 'audio',
      start: 0,
      duration: 5,
    })

    const onUpdateClip = vi.fn()
    const onToggleKeyframe = vi.fn()
    const onRemoveEffect = vi.fn()

    const { rerender } = render(
      <InspectorPanel
        clip={textClip}
        playheadTime={1}
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
      />
    )

    // Text clip starts on Text tab
    expect(screen.getByText('Text Content')).toBeTruthy()

    // Click Video tab -> opens Video panel (Mask/Transform/Opacity)
    fireEvent.click(screen.getByRole('button', { name: 'Video' }))
    expect(screen.getByText('Blend Mode')).toBeTruthy()
    expect(screen.queryByText('Text Content')).toBeNull()

    // Opening Mask sub-tab on the text clip renders Mask controls
    fireEvent.click(screen.getByRole('button', { name: 'mask' }))
    expect(screen.getByText('Invert Mask')).toBeTruthy()

    // Updating a property on the same text clip keeps Video tab and Mask sub-tab open
    rerender(
      <InspectorPanel
        clip={{ ...textClip, scale: 125 }}
        playheadTime={1}
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
      />
    )
    expect(screen.getByText('Invert Mask')).toBeTruthy()

    // Switching back to Text tab, then switching to a non-text clip resets to Video -> Basic tab
    fireEvent.click(screen.getByRole('button', { name: 'Text' }))
    expect(screen.getByText('Text Content')).toBeTruthy()
    rerender(
      <InspectorPanel
        clip={videoClip}
        playheadTime={1}
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
      />
    )
    expect(screen.getByText('Blend Mode')).toBeTruthy()
    expect(screen.queryByText('Invert Mask')).toBeNull()

    // Switching to audio clip defaults to Audio tab
    rerender(
      <InspectorPanel
        clip={audioClip}
        playheadTime={1}
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
      />
    )
    expect(screen.getByText('Voice Changer Effects')).toBeTruthy()

    // Switching to sticker clip defaults to Video tab
    const stickerClip = createDefaultClip({
      id: 'stk-1',
      trackId: 'tr-stk',
      name: 'LIVE',
      kind: 'sticker',
      start: 0,
      duration: 3,
    })
    rerender(
      <InspectorPanel
        clip={stickerClip}
        playheadTime={1}
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
      />
    )
    expect(screen.getByText('Blend Mode')).toBeTruthy()

    // Clearing selection then re-selecting text clip defaults back to Text tab
    rerender(
      <InspectorPanel
        clip={null}
        playheadTime={1}
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
      />
    )
    expect(screen.getByText('Inspector Ready')).toBeTruthy()
    rerender(
      <InspectorPanel
        clip={createDefaultClip({
          id: 'txt-2',
          trackId: 'tr-text',
          name: 'Fallback Text',
          kind: 'text',
          start: 0,
          duration: 3,
        })}
        playheadTime={1}
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
      />
    )
    expect(screen.getByText('Text Content')).toBeTruthy()
  })

  it('switches active project cleanly when deleting active project in Home View and shows Project Details when no clip is selected', () => {
    const { container } = render(<App />)
    // Deselect clip by clicking empty stage area -> shows Project Details
    fireEvent.click(container.querySelector('section.flex-1')!.querySelector('div.flex-1')!)
    expect(screen.getByText('Project Details')).toBeTruthy()
    expect(screen.getByText('Canvas Background Fill')).toBeTruthy()

    // Go to Home, create a second project, return to Home, then delete the active project
    fireEvent.click(screen.getByRole('button', { name: 'Home' }))
    fireEvent.click(screen.getByText('9:16 TikTok / Reels'))
    expect(screen.getByText('1080×1920 · 30fps')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Home' }))
    expect(screen.getByText('Recent Projects (2)')).toBeTruthy()
    const deleteBtns = screen.getAllByTitle('Delete Project')
    fireEvent.click(deleteBtns[0])
    fireEvent.click(screen.getByText('Back to Editor'))
    // Active project should have switched back to the remaining 16:9 project
    expect(screen.getByText('1920×1080 · 30fps')).toBeTruthy()
  })

  it('renders mobile bottom dock, toggles Edit / Media / Filters slide-up sheets, and keeps all timeline tools accessible at 390px', () => {
    const origWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 })
    try {
      render(<App />)

      // Mobile bottom dock has Edit + all 9 tool tabs
      const dock = screen.getByRole('navigation', { name: 'Mobile Tool Dock' })
      expect(within(dock).getByRole('button', { name: 'Edit' })).toBeTruthy()
      for (const label of ['Media', 'Audio', 'Text', 'Stickers', 'Effects', 'Transitions', 'Filters', 'Captions', 'AI Tools']) {
        expect(within(dock).getByRole('button', { name: label })).toBeTruthy()
      }

      // Timeline tools remain rendered and accessible on mobile
      for (const tool of ['Split', 'Ripple', 'Freeze', 'Detach Audio', 'Compound', '+ Adjustment Layer', 'Beats', 'Snap', 'Magnet']) {
        expect(screen.getByText(tool)).toBeTruthy()
      }
      expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Redo' })).toBeTruthy()
      expect(screen.getByLabelText('Timeline Zoom')).toBeTruthy()

      // Tap Edit -> opens Inspector slide-up sheet without duplicate vertical rail
      fireEvent.click(within(dock).getByRole('button', { name: 'Edit' }))
      const inspectorSheet = screen.getByRole('region', { name: 'Inspector Sheet' })
      expect(within(inspectorSheet).getByText('Blend Mode')).toBeTruthy()

      // Close via Done
      fireEvent.click(within(inspectorSheet).getByRole('button', { name: 'Done' }))
      expect(screen.queryByRole('region', { name: 'Inspector Sheet' })).toBeNull()

      // Tap Media -> opens Media slide-up sheet (embedded, no duplicate rail)
      fireEvent.click(within(dock).getByRole('button', { name: 'Media' }))
      const mediaSheet = screen.getByRole('region', { name: 'Media Sheet' })
      expect(within(mediaSheet).getByText('Import or Drop Media')).toBeTruthy()
      expect(within(mediaSheet).queryByRole('button', { name: 'Effects' })).toBeNull()

      // Switch to Filters from bottom dock -> updates sheet to Filters
      fireEvent.click(within(dock).getByRole('button', { name: 'Filters' }))
      const filtersSheet = screen.getByRole('region', { name: 'Filters Sheet' })
      expect(within(filtersSheet).getAllByText('VHS').length).toBeGreaterThanOrEqual(1)

      // Close drawer via Done
      fireEvent.click(within(filtersSheet).getByRole('button', { name: 'Done' }))
      expect(screen.queryByRole('region', { name: 'Filters Sheet' })).toBeNull()
    } finally {
      Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: origWidth })
    }
  })

  it('keeps touch long-press clip context menu open after finger lift click event', () => {
    vi.useFakeTimers()
    try {
      const { container } = render(<App />)
      const timeline = Array.from(container.querySelectorAll('section')).find((el) =>
        el.textContent?.includes('Title: CapCut Pro')
      )!
      const clipNode = within(timeline).getByText('Title: CapCut Pro').closest('div')!

      fireEvent.pointerDown(clipNode, { pointerType: 'touch', clientX: 120, clientY: 410, button: 0 })
      act(() => {
        vi.advanceTimersByTime(500)
      })
      expect(screen.getByText('Ripple Delete')).toBeTruthy()

      // Finger lift triggers pointerUp + click bubbling to Timeline section
      fireEvent.pointerUp(clipNode, { pointerType: 'touch', clientX: 120, clientY: 410 })
      fireEvent.click(clipNode)
      expect(screen.getByText('Ripple Delete')).toBeTruthy()

      // Next explicit tap on timeline closes it
      fireEvent.click(timeline)
      expect(screen.queryByText('Ripple Delete')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
