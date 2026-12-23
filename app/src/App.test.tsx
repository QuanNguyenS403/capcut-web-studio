import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

  it('shows the entire batch immediately in picker order and undoes it as one action', async () => {
    let nextId = 0
    URL.createObjectURL = vi.fn(() => `blob:batch-${++nextId}`)
    vi.stubGlobal('XMLHttpRequest', undefined)
    vi.stubGlobal('Image', class {
      naturalWidth = 640
      naturalHeight = 480
      onload?: () => void
      set src(_src: string) { queueMicrotask(() => this.onload?.()) }
    })
    vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/media') return Response.json({ media: { url: '/api/media/' + (init?.body as File).name } })
      return Response.json({ projects: [] })
    }))
    try {
      const { container } = render(<App />)
      const input = container.querySelector('input[type="file"][accept*="image/*"]')!
      const files = ['4', '2', '1', '5', '3'].map(id => new File([id], id + '.png', { type: 'image/png' }))
      fireEvent.change(input, { target: { files } })
      expect(screen.getAllByText('Đang đọc...')).toHaveLength(5)
      expect(screen.getAllByTitle(/^\d\.png$/).map(node => node.title)).toEqual(files.map(f => f.name))
      await waitFor(() => {
        expect(screen.queryAllByText('Đang đọc...')).toHaveLength(0)
        expect(screen.queryAllByText(/^Đồng bộ/)).toHaveLength(0)
      })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' })) })
      expect(screen.queryByTitle('4.png')).toBeNull()
      expect(screen.queryByTitle('3.png')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps the photo on the timeline while retrying a failed upload and autosaves the durable URL', async () => {
    const name = 'Bữa sáng ở Huế.png'
    const url = '/api/media/photo.png'
    const saves: string[] = []
    let uploads = 0
    vi.stubGlobal('XMLHttpRequest', undefined)
    vi.stubGlobal('Image', class {
      naturalWidth = 1080
      naturalHeight = 1920
      onload?: () => void
      set src(_src: string) { queueMicrotask(() => this.onload?.()) }
    })
    vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/media') {
        uploads++
        if (uploads === 1) return new Response('', { status: 503 })
        return Response.json({ media: { url } })
      }
      if (path === '/api/projects' && init?.method === 'POST') saves.push(String(init.body))
      return Response.json({ projects: [], maxUploadMb: 128 })
    }))
    try {
      const { container } = render(<App />)
      const input = container.querySelector('input[type="file"][accept*="image/*"]')!
      fireEvent.change(input, { target: { files: [new File(['photo'], name, { type: 'image/png' })] } })
      const retry = await screen.findByRole('button', { name: 'Thử lại đồng bộ ' + name })
      fireEvent.click(screen.getByRole('button', { name: 'Thêm ' + name + ' vào timeline' }))
      expect(screen.getByRole('button', { name: 'Tỉ lệ khung hình' }).textContent).toContain('9:16')
      fireEvent.click(retry)
      await waitFor(() => expect(saves.length).toBeGreaterThan(0), { timeout: 4000 })
      expect(uploads).toBe(2)
      const saved = JSON.parse(saves.at(-1)!)
      expect(saved.media[0]).toMatchObject({ src: url, thumbnail: url, uploadStatus: 'synced' })
      expect(saved.tracks[0].clips[0].src).toBe(url)
      expect(screen.queryByText('Chưa đồng bộ')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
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

  it('renders full CapCut Stabilize (Basic, video-only) & 4-tab Retouch/Makeup/Reshape/Body (Smart) UI with Legacy sync', () => {
    const imgClip = createDefaultClip({
      id: 'img-retouch-1',
      trackId: 'tr-vid',
      name: 'Portrait.png',
      kind: 'image',
      start: 0,
      duration: 5,
    })
    const vidClip = createDefaultClip({
      id: 'vid-stab-ui-1',
      trackId: 'tr-vid',
      name: 'Vlog.mp4',
      kind: 'video',
      start: 0,
      duration: 5,
      stabilize: true,
      stabilizeConfig: {
        enabled: true,
        level: 'recommended',
        progress: 100,
        status: 'ready',
        cropScale: 1.1,
      },
    })

    const onUpdateClip = vi.fn()
    const onToggleKeyframe = vi.fn()
    const onRemoveEffect = vi.fn()
    const onToggleStabilize = vi.fn()
    const onApplyBeautyToAllClips = vi.fn()

    // 1. Image clip: Cơ bản must NOT show Stabilize; Thông minh shows full 4-tab Làm đẹp
    const { rerender } = render(
      <InspectorPanel
        clip={imgClip}
        uiPrefs={DEFAULT_UI_PREFS}
        playheadTime={1}
        activeGroup="basic"
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
        onToggleStabilize={onToggleStabilize}
        onApplyBeautyToAllClips={onApplyBeautyToAllClips}
      />
    )
    expect(screen.queryByLabelText('Bật ổn định video')).toBeNull()

    rerender(
      <InspectorPanel
        clip={imgClip}
        uiPrefs={DEFAULT_UI_PREFS}
        playheadTime={1}
        activeGroup="smart"
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
        onToggleStabilize={onToggleStabilize}
        onApplyBeautyToAllClips={onApplyBeautyToAllClips}
      />
    )

    // Header actions: So sánh, Đặt lại, Mặt 1/Mặt 2/Tất cả, Áp dụng cho tất cả
    const smartDrawer = screen.getByLabelText('Thuộc tính Thông minh')
    expect(smartDrawer.className).toContain('w-[310px]')
    expect(smartDrawer.className).toContain('max-w-[calc(100vw-88px)]')
    for (const tabLabel of ['Khuôn mặt', 'Trang điểm', 'Định hình', 'Cơ thể']) {
      expect(screen.getByRole('tab', { name: tabLabel }).className).not.toContain('truncate')
    }

    const compareBtn = screen.getByRole('button', { name: /So sánh/ })
    expect(compareBtn.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(compareBtn)
    expect(compareBtn.getAttribute('aria-pressed')).toBe('true')

    expect(screen.getByRole('button', { name: 'Tất cả' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Mặt 1' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Mặt 2' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Áp dụng cho tất cả/ }))
    expect(onApplyBeautyToAllClips).toHaveBeenCalledTimes(1)

    // Tab 1: Khuôn mặt (10 skin tone buttons: Không + 9 swatches, plus Độ ấm/Cường độ when picked, plus 9 sliders)
    fireEvent.click(screen.getByRole('button', { name: 'Tông da Trắng sứ' }))
    expect(onUpdateClip).toHaveBeenCalledWith(
      imgClip.id,
      expect.objectContaining({
        retouch: expect.objectContaining({ skinToneId: 'porcelain', skinToneWarmth: 0, skinToneIntensity: 70 }),
      })
    )
    const smoothSlider = screen.getByLabelText('Mịn da') as HTMLInputElement
    fireEvent.change(smoothSlider, { target: { value: '65' } })
    expect(onUpdateClip).toHaveBeenCalledWith(
      imgClip.id,
      expect.objectContaining({
        beautySmooth: 65,
        retouch: expect.objectContaining({ smooth: 65 }),
      })
    )

    // Tab 2: Trang điểm (all 11 categories, Lipstick finishes, Blush styles)
    fireEvent.click(screen.getByRole('tab', { name: 'Trang điểm' }))
    for (const cat of [
      'Bộ trang điểm',
      'Son môi',
      'Má hồng',
      'Phấn mắt',
      'Lông mi',
      'Kẻ mắt',
      'Chân mày',
      'Tạo khối',
      'Bắt sáng',
      'Tàn nhang',
      'Màu mắt / Lens',
    ]) {
      expect(screen.getByRole('button', { name: cat })).toBeTruthy()
    }
    fireEvent.click(screen.getByRole('button', { name: 'Son môi' }))
    const redClassicBtn = screen.getByRole('button', { name: 'Đỏ cổ điển' })
    const redCherryBtn = screen.getByRole('button', { name: 'Đỏ cherry' })
    expect(redClassicBtn.parentElement?.className).toContain('grid-cols-2')
    expect(redClassicBtn.innerHTML).not.toContain('truncate')
    expect(redCherryBtn.innerHTML).not.toContain('truncate')
    expect(screen.getByRole('button', { name: 'Lì (Matte)' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Nhung (Velvet)' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Bóng (Gloss)' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Má hồng' }))
    expect(screen.getByRole('button', { name: 'Cổ điển' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Nắng hè' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Nâng gò má' })).toBeTruthy()

    // Tab 3: Định hình (5 sub-groups, 25 sliders total)
    fireEvent.click(screen.getByRole('tab', { name: 'Định hình' }))
    let reshapeSliderCount = 0
    for (const grpName of ['Khuôn mặt', 'Mắt', 'Mũi', 'Miệng', 'Chân mày']) {
      fireEvent.click(screen.getByRole('button', { name: grpName }))
      reshapeSliderCount += screen.getAllByRole('slider').length
    }
    expect(reshapeSliderCount).toBe(25)

    // Tab 4: Cơ thể (12 sliders)
    fireEvent.click(screen.getByRole('tab', { name: 'Cơ thể' }))
    expect(screen.getAllByRole('slider').length).toBe(12)

    // 2. Video clip: Cơ bản shows Stabilize toggle + 3 levels
    rerender(
      <InspectorPanel
        clip={vidClip}
        uiPrefs={DEFAULT_UI_PREFS}
        playheadTime={1}
        activeGroup="basic"
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
        onToggleStabilize={onToggleStabilize}
      />
    )
    expect(screen.getByLabelText('Bật ổn định video')).toBeTruthy()
    expect(screen.getByText(/Cắt khung: 110%/)).toBeTruthy()
    for (const lvlLabel of ['Khuyến nghị', 'Cắt tối thiểu', 'Ổn định nhất']) {
      expect(screen.getByRole('button', { name: lvlLabel }).className).not.toContain('truncate')
    }
    fireEvent.click(screen.getByRole('button', { name: 'Ổn định nhất' }))
    expect(onToggleStabilize).toHaveBeenCalledWith(vidClip, true, 'most_stable')

    // 3. Legacy mode: cutout & enhance tabs synced with new schema
    const legacyPrefs = { ...DEFAULT_UI_PREFS, uiMode: 'legacy' as const, theme: 'dark' as const }
    rerender(
      <InspectorPanel
        clip={vidClip}
        uiPrefs={legacyPrefs}
        playheadTime={1}
        onUpdateClip={onUpdateClip}
        onToggleKeyframe={onToggleKeyframe}
        onRemoveEffect={onRemoveEffect}
        onToggleStabilize={onToggleStabilize}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'cutout' }))
    expect(screen.getByText('Smart Cutout (Local)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'enhance' }))
    expect(screen.getByText('Stabilize Video')).toBeTruthy()
    expect(screen.getByText('Beauty Smooth')).toBeTruthy()
  })

  it('exposes complete CapCut Edit bar tools on timeline selection and executes Overlay, Crop, Video Quality, AI Remix, and Translator', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Menu dự án' }))
    fireEvent.click(screen.getByText('Bộ mẫu kiểm thử (F0–F5)'))
    fireEvent.click(screen.getByText(/F1 · Ảnh vuông 1080×1080/))

    const bar = screen.getByRole('toolbar', { name: 'Thanh hiệu ứng clip' })
    for (const label of [
      'Cắt khung',
      'Nhân đôi',
      'Thay thế',
      'Lớp phủ',
      'Điều chỉnh',
      'Bộ lọc',
      'Làm đẹp',
      'Chất lượng video',
      'Xóa nền',
      'Đổi nền',
      'Xóa vật thể AI',
      'Mở rộng AI',
      'AI Remix',
      'AI Extend',
      'Giao tiếp mắt',
      'Chiếu sáng lại',
      'Auto reframe',
      'Đóng băng',
      'Mặt nạ',
      'Liên kết',
      'Motion blur',
      'Khớp khẩu hình',
      'Bắt chước chuyển động',
      'Đổi biểu cảm',
      'Biến đổi',
    ]) {
      expect(within(bar).getByText(label)).toBeTruthy()
    }

    // Open Cơ bản -> verify Cắt khung (Crop) & Motion Blur
    fireEvent.click(within(bar).getByRole('button', { name: 'Cắt khung' }))
    expect(screen.getByText('Cắt khung (Crop)')).toBeTruthy()
    expect(screen.getByLabelText('Bật làm mờ chuyển động')).toBeTruthy()

    // Open Nền -> verify Đổi nền clip (Change BG)
    fireEvent.click(within(bar).getByRole('button', { name: 'Đổi nền' }))
    expect(screen.getByText('Đổi nền clip (Change BG)')).toBeTruthy()

    // Open Thông minh -> verify Video quality, AI Remix, Eye contact, Relight, Lip sync, Mimic motion, Expressions
    fireEvent.click(within(bar).getByRole('button', { name: 'AI Remix' }))
    expect(screen.getByText('Chất lượng video (HD / UHD)')).toBeTruthy()
    expect(screen.getByText('AI Remix (Biến đổi phong cách)')).toBeTruthy()
    expect(screen.getByLabelText('Bật giao tiếp mắt')).toBeTruthy()
    expect(screen.getByText('Chiếu sáng lại (Relight)')).toBeTruthy()
    expect(screen.getByText('Thay đổi biểu cảm')).toBeTruthy()
    expect(screen.getAllByText('Bắt chước chuyển động').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByLabelText('Bật khớp khẩu hình')).toBeTruthy()

    // Test Overlay toggle moves clip cleanly
    fireEvent.click(within(bar).getByRole('button', { name: 'Lớp phủ' }))
    expect(screen.getByRole('button', { name: 'Về Video chính' })).toBeTruthy()
  })

  it('renders mobile Sửa sheet body on first open, routes Clip Edit bar tools to mobile sheets, and blocks accidental touch trim/drag', () => {
    const origWidth = window.innerWidth
    try {
      Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 })
      render(<App />)

      fireEvent.click(screen.getByRole('button', { name: 'Menu dự án' }))
      fireEvent.click(screen.getByText('Bộ mẫu kiểm thử (F0–F5)'))
      fireEvent.click(screen.getByText(/F1 · Ảnh vuông 1080×1080/))

      const timeline = screen.getByRole('region', { name: 'Timeline dựng video' })
      const clipEl = within(timeline).getByTitle(/\(5\.00s\)/)

      // Deselect first, then simulate touch swipe across clip & unselected edge -> must NOT change 5.00s duration, move, or select
      fireEvent.click(screen.getByTestId('preview-stage'))
      const leftTrim = within(clipEl).getByLabelText('Kéo mép trái')
      const makePtr = (type: string, x: number, y: number) =>
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerType: 'touch', clientX: x, clientY: y, button: 0 })
      fireEvent(leftTrim, makePtr('pointerdown', 112, 700))
      fireEvent(timeline, makePtr('pointermove', 185, 700))
      fireEvent(timeline, makePtr('pointerup', 185, 700))
      expect(within(timeline).getByTitle(/\(5\.00s\)/)).toBeTruthy()
      expect(within(timeline).queryByRole('toolbar', { name: 'Thanh hiệu ứng clip' })).toBeNull()

      // Tap cleanly on clip to select it, then tap Sửa on mobile dock -> immediately renders Cơ bản controls
      fireEvent(clipEl, makePtr('pointerdown', 150, 700))
      fireEvent(clipEl, makePtr('pointerup', 150, 700))
      const dock = screen.getByRole('navigation', { name: 'Thanh công cụ di động' })
      fireEvent.click(within(dock).getByRole('button', { name: 'Sửa' }))
      const sheet = screen.getByRole('region', { name: 'Thuộc tính' })
      expect(within(sheet).getByText('Biến đổi')).toBeTruthy()
      expect(within(sheet).getByText('Cắt khung (Crop)')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Xong' }))

      // Tap AI Remix on Thanh hiệu ứng clip -> opens mobile edit sheet on Thông minh
      const bar = within(timeline).getByRole('toolbar', { name: 'Thanh hiệu ứng clip' })
      fireEvent.click(within(bar).getByRole('button', { name: 'AI Remix' }))
      const smartSheet = screen.getByRole('region', { name: 'Thuộc tính' })
      expect(within(smartSheet).getByText('AI Remix (Biến đổi phong cách)')).toBeTruthy()
    } finally {
      Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: origWidth })
    }
  })
})
