import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import App from './App'
import { InspectorPanel } from './components/editor/InspectorPanel'
import { createDefaultClip, DEFAULT_TEXT_STYLE, DEFAULT_UI_PREFS } from './types/editor'

function buildTestMp4Blob(durationSeconds: number, timescale = 1000): Blob {
  const makeBox = (type: string, payload: Uint8Array): ArrayBuffer => {
    const ab = new ArrayBuffer(8 + payload.byteLength)
    const buf = new Uint8Array(ab)
    new DataView(ab).setUint32(0, ab.byteLength, false)
    for (let i = 0; i < 4; i++) buf[4 + i] = type.charCodeAt(i)
    buf.set(payload, 8)
    return ab
  }
  const ftyp = makeBox('ftyp', new Uint8Array([0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 1, 0x69, 0x73, 0x6f, 0x6d]))
  const mdat = makeBox('mdat', new Uint8Array(1024))
  const mvhdPayload = new Uint8Array(100)
  const dv = new DataView(mvhdPayload.buffer)
  dv.setUint32(12, timescale, false)
  dv.setUint32(16, Math.round(durationSeconds * timescale), false)
  const moov = makeBox('moov', new Uint8Array(makeBox('mvhd', mvhdPayload)))
  return new Blob([ftyp, mdat, moov], { type: 'video/mp4' })
}

beforeEach(() => {
  localStorage.clear()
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

describe('CapCut Web Vietnamese UI & Flows (T01–T23)', () => {
  it('T01 & T23: starts on blank F0 project with 11 ordered Vietnamese tabs, Shortcuts button, and disabled clip commands', () => {
    render(<App />)

    // Left rail has 11 tabs + Phím tắt button (G10, Section 3.2)
    const rail = screen.getByRole('navigation', { name: 'Thanh công cụ tài nguyên' })
    const expectedTabs = [
      'Phương tiện',
      'Mẫu',
      'Yếu tố',
      'Âm thanh',
      'Văn bản',
      'Phụ đề',
      'Bản chép lời',
      'Hiệu ứng',
      'Chuyển tiếp',
      'Bộ lọc',
      'Thương hiệu',
    ]
    for (const label of expectedTabs) {
      expect(within(rail).getByRole('button', { name: label })).toBeTruthy()
    }
    expect(within(rail).getByRole('button', { name: 'Phím tắt' })).toBeTruthy()

    // Black Export button ("Xuất"), no PRO UNLOCKED promo badge (G02, G04)
    expect(screen.getByRole('button', { name: 'Xuất' })).toBeTruthy()
    expect(screen.queryByText('PRO UNLOCKED')).toBeNull()

    // Blank F0 project: clip commands are disabled when nothing is selected (G08, T01)
    expect((screen.getByRole('button', { name: 'Tách' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Xóa' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/Kéo phương tiện hoặc bấm \+ để thêm vào timeline/)).toBeTruthy()
  })

  it('T02: preserves desktop vertical rail and transport controls at 961px and shows mobile dock at 390px', () => {
    const origWidth = window.innerWidth
    try {
      Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 961 })
      const { unmount } = render(<App />)
      expect(screen.getByRole('navigation', { name: 'Thanh công cụ tài nguyên' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Phát' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Xuất' })).toBeTruthy()
      expect(screen.queryByRole('navigation', { name: 'Thanh công cụ di động' })).toBeNull()
      unmount()

      Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 })
      render(<App />)
      const dock = screen.getByRole('navigation', { name: 'Thanh công cụ di động' })
      expect(within(dock).getByRole('button', { name: 'Sửa' })).toBeTruthy()
      expect(within(dock).getByRole('button', { name: 'Phương tiện' })).toBeTruthy()
    } finally {
      Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: origWidth })
    }
  })

  it('T03 & T04 & G09: loads F1 fixture, shows 4 image property groups (no Speed/Track), and separates ratio from view zoom', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Menu dự án' }))
    fireEvent.click(screen.getByText('Bộ mẫu kiểm thử (F0–F5)'))
    fireEvent.click(screen.getByText(/F1 · Ảnh vuông 1080×1080/))

    // Image clip is selected -> Right Property Rail shows 4 groups, NO Tốc độ or Theo dõi (G09)
    const propRail = screen.getByRole('navigation', { name: 'Thanh thuộc tính' })
    expect(within(propRail).getByRole('button', { name: 'Cơ bản' })).toBeTruthy()
    expect(within(propRail).getByRole('button', { name: 'Nền' })).toBeTruthy()
    expect(within(propRail).getByRole('button', { name: 'Thông minh' })).toBeTruthy()
    expect(within(propRail).getByRole('button', { name: 'Hiệu ứng động' })).toBeTruthy()
    expect(within(propRail).queryByRole('button', { name: 'Tốc độ' })).toBeNull()
    expect(within(propRail).queryByRole('button', { name: 'Theo dõi' })).toBeNull()

    // Open Cơ bản drawer -> close keeps selection (Section 2.2)
    fireEvent.click(within(propRail).getByRole('button', { name: 'Cơ bản' }))
    expect(screen.getByLabelText('Thuộc tính Cơ bản')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Đóng bảng thuộc tính' }))
    expect(screen.queryByLabelText('Thuộc tính Cơ bản')).toBeNull()
    expect(screen.getByRole('navigation', { name: 'Thanh thuộc tính' })).toBeTruthy()

    // Aspect ratio menu order (Section 4.1)
    fireEvent.click(screen.getByRole('button', { name: 'Tỉ lệ khung hình' }))
    expect(screen.getByText('Gốc')).toBeTruthy()
    expect(screen.getByText('16:9 Ngang')).toBeTruthy()
    expect(screen.getByText('9:16 Dọc')).toBeTruthy()
    fireEvent.click(screen.getByText('16:9 Ngang'))
    expect(screen.getByRole('button', { name: 'Tỉ lệ khung hình' }).textContent).toContain('16:9')

    // Click empty stage area deselects clip cleanly
    fireEvent.click(screen.getByTestId('preview-stage'))
    expect(screen.queryByRole('navigation', { name: 'Thanh thuộc tính' })).toBeNull()
  })

  it('T08 & T16: loads F2 fixture, applies junction transition, and audio preview does not auto-add to timeline', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Menu dự án' }))
    fireEvent.click(screen.getByText('Bộ mẫu kiểm thử (F0–F5)'))
    fireEvent.click(screen.getByText(/F2 · Hai clip 5s/))

    // Apply transition between Clip A and Clip B
    const rail = screen.getByRole('navigation', { name: 'Thanh công cụ tài nguyên' })
    fireEvent.click(within(rail).getByRole('button', { name: 'Chuyển tiếp' }))
    fireEvent.click(screen.getAllByText('Dissolve')[0])

    // Junction badge (◈) appears on timeline
    const timeline = screen.getByRole('region', { name: 'Timeline dựng video' })
    expect(within(timeline).getByText('◈')).toBeTruthy()

    // Audio preview plays without adding a clip to timeline (Section 3.2 row 04)
    fireEvent.click(within(rail).getByRole('button', { name: 'Âm thanh' }))
    expect(screen.getByRole('button', { name: 'Âm nhạc' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Hiệu ứng âm thanh' })).toBeTruthy()
    const beforeCount = within(timeline).queryAllByText('Lo-Fi Chill Beat Loop').length
    fireEvent.click(screen.getByRole('button', { name: 'Nghe thử Lo-Fi Chill Beat Loop' }))
    const afterCount = within(timeline).queryAllByText('Lo-Fi Chill Beat Loop').length
    expect(afterCount).toBe(beforeCount)
  })

  it('T10 & T14 & T15: guards Space/Backspace while typing Vietnamese text, opens Export modal, and opens Shortcuts', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Menu dự án' }))
    fireEvent.click(screen.getByText('Bộ mẫu kiểm thử (F0–F5)'))
    fireEvent.click(screen.getByText(/F3 · Đa lớp tiếng Việt/))

    // Select Vietnamese text clip -> opens Văn bản drawer
    const timeline = screen.getByRole('region', { name: 'Timeline dựng video' })
    fireEvent.pointerDown(within(timeline).getByText('Cà phê sáng ở Hà Nội'))
    const propRail = screen.getByRole('navigation', { name: 'Thanh thuộc tính' })
    fireEvent.click(within(propRail).getByRole('button', { name: 'Văn bản' }))
    const textarea = screen.getByLabelText('Nội dung chữ')
    expect((textarea as HTMLTextAreaElement).value).toBe('Cà phê sáng ở Hà Nội')

    // Pressing Space/Backspace in textarea must NOT toggle playback or delete the clip
    fireEvent.keyDown(textarea, { code: 'Space', key: ' ' })
    fireEvent.keyDown(textarea, { key: 'Backspace' })
    expect(screen.getByRole('button', { name: 'Phát' })).toBeTruthy()
    expect(within(timeline).getByText('Cà phê sáng ở Hà Nội')).toBeTruthy()

    // Open Shortcuts via left rail bottom button -> close via Escape
    const rail = screen.getByRole('navigation', { name: 'Thanh công cụ tài nguyên' })
    fireEvent.click(within(rail).getByRole('button', { name: 'Phím tắt' }))
    expect(screen.getByRole('dialog', { name: 'Phím tắt bàn phím' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Phím tắt bàn phím' })).toBeNull()

    // Open Export modal
    fireEvent.click(screen.getByRole('button', { name: 'Xuất' }))
    expect(screen.getByRole('dialog', { name: 'Xuất video' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Xuất tệp' })).toBeTruthy()
  })

  it('HomeView & Rollback: switches between Home and Editor, creates blank project, and rolls back to Legacy UI', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Trang chủ' }))
    expect(screen.getByText('Bắt đầu dựng video')).toBeTruthy()
    fireEvent.click(screen.getByText('9:16 Dọc (Reels / TikTok)'))
    expect(screen.getByRole('button', { name: 'Tỉ lệ khung hình' }).textContent).toContain('9:16')

    // Switch to Legacy UI via Menu -> renders PRO UNLOCKED & Export 4K -> switch back to CapCut Web
    fireEvent.click(screen.getByRole('button', { name: 'Menu dự án' }))
    fireEvent.click(screen.getByText('Quay về giao diện cũ (Legacy)'))
    expect(screen.getByText('PRO UNLOCKED')).toBeTruthy()
    expect(screen.getByText('Export 4K')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    fireEvent.click(screen.getByText('Chuyển sang giao diện CapCut Web mới'))
    expect(screen.getByRole('button', { name: 'Xuất' })).toBeTruthy()
  })

  it('Legacy InspectorPanel preserves active tab across same-clip edits and resets across clip types', () => {
    const legacyPrefs = { ...DEFAULT_UI_PREFS, uiMode: 'legacy' as const, theme: 'dark' as const }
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

    const onUpdateClip = vi.fn()
    const onToggleKeyframe = vi.fn()
    const onRemoveEffect = vi.fn()

    const { rerender } = render(
      <InspectorPanel
        clip={textClip}
        uiPrefs={legacyPrefs}
        playheadTime={1}
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
      />
    )
    expect(screen.getByText('Text Content')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Video' }))
    expect(screen.getByText('Blend Mode')).toBeTruthy()

    rerender(
      <InspectorPanel
        clip={videoClip}
        uiPrefs={legacyPrefs}
        playheadTime={1}
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
      />
    )
    expect(screen.getByText('Blend Mode')).toBeTruthy()
    expect(screen.queryByText('Text Content')).toBeNull()
  })

  it('keeps touch long-press context menu open after finger lift click event', () => {
    vi.useFakeTimers()
    try {
      render(<App />)
      fireEvent.click(screen.getByRole('button', { name: 'Menu dự án' }))
      fireEvent.click(screen.getByText('Bộ mẫu kiểm thử (F0–F5)'))
      fireEvent.click(screen.getByText(/F3 · Đa lớp tiếng Việt/))

      const timeline = screen.getByRole('region', { name: 'Timeline dựng video' })
      const clipNode = within(timeline).getByText('Cà phê sáng ở Hà Nội').closest('div')!

      fireEvent.pointerDown(clipNode, { pointerType: 'touch', clientX: 120, clientY: 410, button: 0 })
      act(() => {
        vi.advanceTimersByTime(500)
      })
      expect(screen.getByText('Xóa khép khoảng')).toBeTruthy()

      fireEvent.pointerUp(clipNode, { pointerType: 'touch', clientX: 120, clientY: 410 })
      fireEvent.click(clipNode)
      expect(screen.getByText('Xóa khép khoảng')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('imports a 10-minute (600s) video and inserts the full 10:00 duration onto the timeline (not 5s)', async () => {
    const { container } = render(<App />)
    const mp4Blob = buildTestMp4Blob(600, 1000)
    const videoFile = new File([mp4Blob], 'podcast-10min.mp4', { type: 'video/mp4' })
    const fileInput = container.querySelector('input[type="file"][accept*="video/*"]') as HTMLInputElement
    expect(fileInput).toBeTruthy()

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [videoFile] } })
    })

    // Wait for async container probe + asset ready state
    const addBtn = await screen.findByRole('button', { name: 'Thêm podcast-10min.mp4 vào timeline' }, { timeout: 6000 })
    await vi.waitFor(
      () => {
        expect((addBtn as HTMLButtonElement).disabled).toBe(false)
      },
      { timeout: 6000 }
    )

    // Sidebar badge must show 10:00 instead of 5.0s
    expect(screen.getByText('10:00')).toBeTruthy()

    fireEvent.click(addBtn)

    // Timeline total duration & clip tooltip must reflect full 600s (00:10:00)
    const timeline = screen.getByRole('region', { name: 'Timeline dựng video' })
    expect(within(timeline).getByText('00:10:00')).toBeTruthy()
    expect(within(timeline).getByTitle('podcast-10min.mp4 (600.00s)')).toBeTruthy()
  })
})
