import { describe, expect, it, vi } from 'vitest'
import { createDefaultClip } from '../types/editor'
import { createMediaCache } from './compositor'
import { exportDimensions, prepareExportMedia } from './exportMedia'
import { createBlankProject } from './projectUtils'

function sample() {
  const project = createBlankProject()
  const track = project.tracks[0]
  const video = createDefaultClip({
    id: 'vid', name: 'Clip gốc', trackId: track.id, kind: 'video', start: 0, duration: 1, src: 'blob:sample',
  })
  track.clips.push(video)
  return { project, video, cache: createMediaCache(), controller: new AbortController() }
}

describe('export preparation', () => {
  it('preserves portrait, square and ultrawide ratios within the 4K limits', () => {
    expect(exportDimensions(9, 16, '2k')).toEqual({ width: 1440, height: 2560 })
    expect(exportDimensions(9, 16, '4k')).toEqual({ width: 2160, height: 3840 })
    expect(exportDimensions(16, 9, '4k')).toEqual({ width: 3840, height: 2160 })
    expect(exportDimensions(1, 1, '1080p')).toEqual({ width: 1080, height: 1080 })
    expect(exportDimensions(21, 9, '4k')).toEqual({ width: 3840, height: 1646 })
  })

  it('waits for the first decoded video frame and the background of a nested clip', async () => {
    const { project, video, cache, controller } = sample()
    video.changeBg = { mode: 'image', imageSrc: 'blob:background', color: '#000', blurAmount: 20 }
    project.tracks[0].clips = [{ ...video, src: undefined, changeBg: undefined, compoundChildren: [video] }]
    const loaded = vi.fn()
    const pending = prepareExportMedia(project, cache, controller.signal).then(loaded)
    const element = cache.videos.get(video.src!)!
    const image = cache.images.get('blob:background')!
    expect(element.preload).toBe('auto')
    Object.defineProperties(element, { readyState: { value: 2 }, videoWidth: { value: 1920 } })
    element.dispatchEvent(new Event('loadeddata'))
    await Promise.resolve()
    expect(loaded).not.toHaveBeenCalled()
    Object.defineProperty(image, 'naturalWidth', { value: 600 })
    image.dispatchEvent(new Event('load'))
    await pending
    expect(loaded).toHaveBeenCalledTimes(1)
  })

  it('reports the clip name for a failed source and ignores hidden tracks', async () => {
    const { project, video, cache, controller } = sample()
    const result = prepareExportMedia(project, cache, controller.signal)
    cache.videos.get(video.src!)!.dispatchEvent(new Event('error'))
    await expect(result).rejects.toThrow('Clip gốc')
    project.tracks[0].hidden = true
    await expect(prepareExportMedia(project, cache, controller.signal)).resolves.toBeUndefined()
  })

  it('stops waiting on cancellation without recording an empty first frame', async () => {
    const { project, cache, controller } = sample()
    const result = prepareExportMedia(project, cache, controller.signal)
    controller.abort()
    await expect(result).rejects.toThrow('CANCELLED')
  })
})
