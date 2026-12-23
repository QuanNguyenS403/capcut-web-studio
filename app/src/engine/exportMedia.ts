import type { Clip, Project } from '../types/editor'
import type { MediaElementCache } from './compositor'
import { resolveFastMediaSrc } from './db'
import { createTaskQueue } from './mediaFiles'

// Scale both axes together. H.264 with yuv420p needs even dimensions.
export function exportDimensions(width: number, height: number, resolution: '720p' | '1080p' | '2k' | '4k') {
  const shortEdge = { '720p': 720, '1080p': 1080, '2k': 1440, '4k': 2160 }[resolution]
  const scale = Math.min(shortEdge / Math.min(width, height), 3840 / Math.max(width, height))
  const even = (edge: number) => Math.max(2, 2 * Math.round(edge * scale / 2))
  return { width: even(width), height: even(height) }
}

function waitForVisual(
  el: HTMLVideoElement | HTMLImageElement,
  name: string,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const isVideo = 'readyState' in el
    const event = isVideo ? 'loadeddata' : 'load'
    const cleanup = () => {
      clearTimeout(timer)
      el.removeEventListener(event, verify)
      el.removeEventListener('error', fail)
      signal.removeEventListener('abort', cancel)
    }
    const fail = () => {
      cleanup()
      reject(new Error(`Không đọc được “${name}”. Hãy kiểm tra tệp nguồn trước khi xuất.`))
    }
    const cancel = () => {
      cleanup()
      reject(new Error('CANCELLED'))
    }
    const verify = () => {
      if (isVideo ? el.readyState < 2 || !el.videoWidth : !el.naturalWidth) return fail()
      cleanup()
      resolve()
    }
    const timer = setTimeout(fail, 30_000)
    if (signal.aborted) return cancel()
    if (isVideo && el.error) return fail()
    if (isVideo ? el.readyState >= 2 : el.complete) return verify()
    el.addEventListener(event, verify)
    el.addEventListener('error', fail)
    signal.addEventListener('abort', cancel)
  })
}

// Wait before starting MediaRecorder. Loading a source during capture advances
// the recording clock even when the canvas still contains an empty frame.
export async function prepareExportMedia(project: Project, cache: MediaElementCache, signal: AbortSignal) {
  const run = createTaskQueue(3)
  const tasks: Promise<void>[] = []
  const seen = new Set<string>()
  let failed = false
  function add(src: string, video: boolean, name: string) {
    const key = (video ? 'video:' : 'image:') + src
    if (seen.has(key)) return
    seen.add(key)
    tasks.push(run(async () => {
      if (failed || signal.aborted) return
      const fast = resolveFastMediaSrc(src)
      let el: HTMLImageElement | HTMLVideoElement
      if (video) {
        const existing = cache.videos.get(src) || cache.videos.get(fast)
        el = existing || document.createElement('video')
        el.preload = 'auto'
        el.playsInline = true
        if (!existing || el.error) {
          if (!fast.startsWith('blob:')) el.crossOrigin = 'anonymous'
          el.src = fast
        }
        cache.videos.set(src, el)
      } else {
        const existing = cache.images.get(src) || cache.images.get(fast)
        el = existing || new Image()
        if (!existing || (el.complete && !el.naturalWidth)) {
          if (!fast.startsWith('blob:')) el.crossOrigin = 'anonymous'
          el.src = fast
        }
        cache.images.set(src, el)
      }
      try {
        await waitForVisual(el, name, signal)
      } catch (err) {
        failed = true
        throw err
      }
    }))
  }
  function visit(clip: Clip) {
    if (clip.kind === 'audio' || clip.kind === 'adjustment') return
    if (clip.changeBg?.mode === 'image' && clip.changeBg.imageSrc) {
      add(clip.changeBg.imageSrc, false, `Ảnh nền của ${clip.name}`)
    }
    if (clip.compoundChildren?.length) clip.compoundChildren.forEach(visit)
    else if (clip.src && ['image', 'video', 'sticker'].includes(clip.kind)) {
      add(clip.src, clip.kind === 'video', clip.name)
    }
  }
  for (const track of project.tracks) {
    if (!track.hidden && track.type !== 'audio') track.clips.forEach(visit)
  }
  await Promise.all(tasks)
  if (signal.aborted) throw new Error('CANCELLED')
}
