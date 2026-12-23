import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createStorageLayer } from './storage.mjs'
import { createCapCutServer, safeResolve, convertCapCutDraftToProject, validateWorkspaceId, sanitizeTtsText } from './server.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const TEST_SANDBOX_ROOT = path.resolve(__dirname, '..', '.test-tmp')

describe('CapCut Local Sandbox Server', () => {
  let tmpDir
  let instance
  let baseUrl

  before(async () => {
    fs.mkdirSync(TEST_SANDBOX_ROOT, { recursive: true })
    tmpDir = fs.mkdtempSync(path.join(TEST_SANDBOX_ROOT, 'server-'))
    instance = createCapCutServer({ dataDir: tmpDir })
    await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve))
    const addr = instance.server.address()
    baseUrl = `http://127.0.0.1:${addr.port}`
  })

  after(async () => {
    await new Promise((resolve) => instance.server.close(resolve))
    fs.rmSync(tmpDir, { recursive: true, force: true })
    try {
      if (fs.existsSync(TEST_SANDBOX_ROOT) && fs.readdirSync(TEST_SANDBOX_ROOT).length === 0) {
        fs.rmdirSync(TEST_SANDBOX_ROOT)
      }
    } catch {}
  })

  it('blocks path traversal in safeResolve and validates workspaceId & TTS text', () => {
    assert.throws(() => safeResolve(tmpDir, '..'))
    assert.throws(() => safeResolve(tmpDir, '.'))
    const safe = safeResolve(tmpDir, '../../Windows/System32/evil.exe')
    assert.ok(safe.startsWith(tmpDir))
    assert.equal(path.dirname(safe), tmpDir)

    assert.equal(validateWorkspaceId('user_ws-12345678'), 'user_ws-12345678')
    assert.throws(() => validateWorkspaceId('../evil'))
    assert.throws(() => validateWorkspaceId('short'))

    assert.equal(sanitizeTtsText('  Hello\x00   CapCut!\n '), 'Hello CapCut!')
    assert.throws(() => sanitizeTtsText('   '))
  })

  it('returns health with proUnlocked=true, sandboxed=true, and security headers', async () => {
    const res = await fetch(`${baseUrl}/api/health`)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN')
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin')
    assert.equal(res.headers.get('cache-control'), 'no-store')

    const json = await res.json()
    assert.equal(json.ok, true)
    assert.equal(json.sandboxed, true)
    assert.equal(json.offlineMode, true)
    assert.equal(json.proUnlocked, true)
    assert.equal(json.dataDir, tmpDir)
    assert.equal(json.ffmpegThreads, 4)
    assert.equal(json.ffmpegPreset, 'fast')
  })

  it('defaults FFMPEG_THREADS=2 and preset=veryfast when maxConcurrentExports <= 1', async () => {
    const renderTmp = fs.mkdtempSync(path.join(TEST_SANDBOX_ROOT, 'render-free-'))
    const renderSrv = createCapCutServer({ dataDir: renderTmp, maxConcurrentExports: 1, maxQueuedExports: 3 })
    await new Promise((r) => renderSrv.server.listen(0, '127.0.0.1', r))
    const renderUrl = `http://127.0.0.1:${renderSrv.server.address().port}`
    try {
      const res = await fetch(`${renderUrl}/api/health`)
      assert.equal(res.status, 200)
      const json = await res.json()
      assert.equal(json.ffmpegThreads, 2)
      assert.equal(json.ffmpegPreset, 'veryfast')
    } finally {
      await new Promise((r) => renderSrv.server.close(r))
      fs.rmSync(renderTmp, { recursive: true, force: true })
    }
  })

  it('creates, fetches, updates, and deletes projects in local JSON DB', async () => {
    const createRes = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test CapCut Reel', aspectRatio: '9:16', width: 1080, height: 1920, tracks: [] }),
    })
    assert.equal(createRes.status, 200)
    const { project } = await createRes.json()
    assert.ok(project.id)

    const listRes = await fetch(`${baseUrl}/api/projects`)
    const listJson = await listRes.json()
    assert.equal(listJson.projects.length, 1)
    assert.equal(listJson.projects[0].name, 'Test CapCut Reel')

    const delRes = await fetch(`${baseUrl}/api/projects/${project.id}`, { method: 'DELETE' })
    assert.equal(delRes.status, 200)
    const afterList = await (await fetch(`${baseUrl}/api/projects`)).json()
    assert.equal(afterList.projects.length, 0)
  })

  it('rejects stale or duplicate revisions even if requests arrive out of order', async () => {
    const headers = { 'Content-Type': 'application/json', 'X-Workspace-Id': 'revision-test' }
    const save = (revision, name) => fetch(baseUrl + '/api/projects', {
      method: 'POST', headers, body: JSON.stringify({ id: 'p', revision, name }),
    })
    assert.equal((await save(4, 'Newest')).status, 200)
    assert.equal((await save(2, 'Late')).status, 409)
    const conflict = await save(4, 'Other tab')
    assert.equal(conflict.status, 409)
    assert.equal((await conflict.json()).revision, 4)
    assert.equal((await (await fetch(baseUrl + '/api/projects/p', { headers })).json()).project.name, 'Newest')
    assert.equal((await save(5, 'Next')).status, 200)
  })

  it('isolates projects, media, and exports across concurrent X-Workspace-Id sessions', async () => {
    const wsA = 'workspace-alpha-001'
    const wsB = 'workspace-beta-002'

    // Reject invalid workspace IDs
    const badRes = await fetch(`${baseUrl}/api/projects`, {
      headers: { 'X-Workspace-Id': '../bad' },
    })
    assert.equal(badRes.status, 400)

    // Create project in workspace A
    const createA = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Workspace-Id': wsA },
      body: JSON.stringify({ id: 'proj-shared-id', name: 'Alpha Private Project', tracks: [] }),
    })
    assert.equal(createA.status, 200)

    // Workspace B sees zero projects and cannot fetch Alpha's project
    const listB = await (await fetch(`${baseUrl}/api/projects`, { headers: { 'X-Workspace-Id': wsB } })).json()
    assert.equal(listB.projects.length, 0)
    const getAFromB = await fetch(`${baseUrl}/api/projects/proj-shared-id`, { headers: { 'X-Workspace-Id': wsB } })
    assert.equal(getAFromB.status, 404)

    // Upload media in workspace A -> returned URL contains ?ws=wsA
    const upA = await fetch(`${baseUrl}/api/media`, {
      method: 'POST',
      headers: { 'X-Workspace-Id': wsA, 'X-Filename': 'alpha.bin', 'X-Mime-Type': 'application/octet-stream' },
      body: Buffer.from('ALPHA_DATA'),
    })
    assert.equal(upA.status, 200)
    const { media: mediaA } = await upA.json()
    assert.ok(mediaA.url.includes(`ws=${wsA}`))

    // Browser-style fetch using ?ws=wsA works
    const fetchWithQuery = await fetch(`${baseUrl}${mediaA.url}`)
    assert.equal(fetchWithQuery.status, 200)
    assert.equal(await fetchWithQuery.text(), 'ALPHA_DATA')

    // Workspace B trying to access Alpha's media via header is blocked (403 on mismatch, 404 without query)
    const crossMismatch = await fetch(`${baseUrl}${mediaA.url}`, { headers: { 'X-Workspace-Id': wsB } })
    assert.equal(crossMismatch.status, 403)
    const crossDirect = await fetch(`${baseUrl}/api/media/${mediaA.storedName}`, { headers: { 'X-Workspace-Id': wsB } })
    assert.equal(crossDirect.status, 404)

    // Workspace B deleting Alpha's project leaves Alpha intact
    await fetch(`${baseUrl}/api/projects/proj-shared-id`, {
      method: 'DELETE',
      headers: { 'X-Workspace-Id': wsB },
    })
    const verifyA = await fetch(`${baseUrl}/api/projects/proj-shared-id`, { headers: { 'X-Workspace-Id': wsA } })
    assert.equal(verifyA.status, 200)
  })

  it('generates local TTS WAV audio inside workspace media and rejects empty text', async () => {
    const wsTts = 'workspace-tts-0001'
    const bad = await fetch(`${baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Workspace-Id': wsTts },
      body: JSON.stringify({ text: '   ' }),
    })
    assert.equal(bad.status, 400)

    const ok = await fetch(`${baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Workspace-Id': wsTts },
      body: JSON.stringify({ text: 'Hello CapCut Studio!', rate: 0 }),
    })
    assert.equal(ok.status, 200)
    const body = await ok.json()
    assert.ok(body.url.includes('/api/media/tts-'))
    assert.ok(body.duration > 0.2)
    assert.equal(body.waveform.length, 48)

    const wavRes = await fetch(`${baseUrl}${body.url}`)
    assert.equal(wavRes.status, 200)
    const wavBytes = Buffer.from(await wavRes.arrayBuffer())
    assert.equal(wavBytes.toString('ascii', 0, 4), 'RIFF')
    assert.equal(wavBytes.toString('ascii', 8, 12), 'WAVE')
  })

  it('uploads and streams media with Range 206 support', async () => {
    const payload = Buffer.from('0123456789abcdef')
    const upRes = await fetch(`${baseUrl}/api/media`, {
      method: 'POST',
      headers: { 'X-Filename': 'sample.mp4', 'X-Mime-Type': 'video/mp4' },
      body: payload,
    })
    assert.equal(upRes.status, 200)
    const { media } = await upRes.json()
    assert.equal(media.size, 16)

    const rangeRes = await fetch(`${baseUrl}${media.url}`, { headers: { Range: 'bytes=4-9' } })
    assert.equal(rangeRes.status, 206)
    const slice = await rangeRes.text()
    assert.equal(slice, '456789')
  })

  it('keeps Unicode upload names and handles HEAD and suffix seeks without returning the SPA', async () => {
    const originalName = 'Ảnh hè 100% 📸.png'
    const headers = {
      'X-Filename': encodeURIComponent(originalName),
      'X-Filename-Encoding': 'uri',
      'X-Mime-Type': 'image/png',
    }
    const uploaded = await fetch(`${baseUrl}/api/media`, { method: 'POST', headers, body: 'image-bytes' })
    const { media } = await uploaded.json()
    assert.equal(media.originalName, originalName)
    const head = await fetch(baseUrl + media.url, { method: 'HEAD' })
    assert.equal(head.headers.get('content-type'), 'image/png')
    assert.equal(head.headers.get('content-length'), '11')
    assert.equal(await head.text(), '')
    const suffix = await fetch(baseUrl + media.url, { headers: { Range: 'bytes=-5' } })
    assert.equal(suffix.status, 206)
    assert.equal(await suffix.text(), 'bytes')
    const missing = await fetch(baseUrl + '/api/media/absent.png', { method: 'HEAD' })
    assert.equal(missing.status, 404)
    const legacy = await fetch(`${baseUrl}/api/media`, {
      method: 'POST', headers: { 'X-Filename': 'literal%20name.png' }, body: 'x',
    })
    assert.equal((await legacy.json()).media.originalName, 'literal%20name.png')
  })

  it('replays completion without duplicating a chunked upload or leaving staging files', async () => {
    const name = 'Đà Lạt 🎬.webm'
    const send = (i, count = 2) => fetch(baseUrl + '/api/media/chunk', {
      method: 'POST',
      headers: {
        'X-Upload-Id': 'retry-chunk-test', 'X-Chunk-Index': String(i), 'X-Total-Chunks': String(count),
        'X-Filename': encodeURIComponent(name), 'X-Filename-Encoding': 'uri',
      },
      body: i ? 'def' : 'abc',
    })
    assert.equal((await (await send(1)).json()).complete, false)
    assert.equal((await send(0, 3)).status, 409)
    const [first, duplicate] = await Promise.all([send(0), send(0)])
    const finished = await first.json()
    assert.equal(finished.media.originalName, name)
    assert.deepEqual(await duplicate.json(), finished)
    assert.deepEqual(await (await send(0)).json(), finished)
    assert.equal(await (await fetch(baseUrl + finished.media.url)).text(), 'abcdef')
    assert.equal(fs.readdirSync(instance.mediaDir).some(f => f.includes('retry-chunk-test')), false)
  })

  it('sends 413 on individual and aggregate overflow and drops partial files immediately', async () => {
    const dir = path.join(tmpDir, 'limits')
    const small = createCapCutServer({ dataDir: dir, maxUploadMb: 6 / 1024 / 1024 })
    await new Promise(r => small.server.listen(0, '127.0.0.1', r))
    const url = `http://127.0.0.1:${small.server.address().port}/api/media`
    try {
      assert.equal((await fetch(url, { method: 'POST', body: '1234567' })).status, 413)
      for (const index of [0, 1]) {
        const res = await fetch(url + '/chunk', {
          method: 'POST', body: '1234',
          headers: { 'X-Upload-Id': 'oversized', 'X-Chunk-Index': String(index), 'X-Total-Chunks': '3' },
        })
        assert.equal(res.status, index ? 413 : 200)
      }
      assert.deepEqual(fs.readdirSync(small.mediaDir), [])
    } finally {
      await new Promise(r => small.server.close(r))
    }
  })

  it('streams object storage into a stabilization file and removes partial writes on stream failure', async () => {
    const file = path.join(tmpDir, 'analysis.tmp')
    let fail = false
    async function* body() {
      yield Buffer.from('video')
      if (fail) throw new Error('interrupted')
    }
    const storage = createStorageLayer({ s3Bucket: 'test', s3Client: { send: async () => ({ Body: body() }) } })
    const download = () => storage.materializeObjectToFile({}, 'media', 'video.mp4', file, safeResolve)
    assert.equal((await download()).temporary, true)
    assert.equal(fs.readFileSync(file, 'utf8'), 'video')
    fail = true
    await assert.rejects(download, /interrupted/)
    assert.equal(fs.existsSync(file), false)
  })

  it('rejects a missing separate soundtrack instead of exporting silent video', async () => {
    const result = await fetch(baseUrl + '/api/export/render', {
      method: 'POST', headers: { 'X-Audio-File': 'tmp-audio-123456789abc.wav' }, body: 'video',
    })
    assert.equal(result.status, 409)
  })

  it('assembles concurrent out-of-order chunks safely and accepts X-Media-Verified metadata', async () => {
    const preflight = await fetch(`${baseUrl}/api/media/chunk`, { method: 'OPTIONS' })
    assert.equal(preflight.status, 204)
    assert.ok((preflight.headers.get('access-control-allow-headers') || '').includes('X-Media-Verified'))

    const parts = [
      Buffer.from('AAAA-part0-'),
      Buffer.from('BBBB-part1-'),
      Buffer.from('CCCC-part2-'),
      Buffer.from('DDDD-part3!'),
    ]
    const uploadId = `parallel-${Date.now().toString(36)}`
    const sendOrder = [2, 0, 3, 1]
    const responses = await Promise.all(
      sendOrder.map(async (idx) => {
        const res = await fetch(`${baseUrl}/api/media/chunk`, {
          method: 'POST',
          headers: {
            'X-Upload-Id': uploadId,
            'X-Chunk-Index': String(idx),
            'X-Total-Chunks': '4',
            'X-Filename': 'fast-parallel.mp4',
            'X-Mime-Type': 'video/mp4',
            'X-Media-Verified': '1',
            'X-Media-Duration': '125.5',
            'X-Media-Width': '1920',
            'X-Media-Height': '1080',
          },
          body: parts[idx],
        })
        assert.equal(res.status, 200)
        return res.json()
      })
    )

    const completed = responses.filter((r) => r.complete === true)
    assert.equal(completed.length, 1)
    assert.equal(completed[0].media.duration, 125.5)
    assert.equal(completed[0].media.width, 1920)
    assert.equal(completed[0].media.height, 1080)

    const downloaded = await fetch(`${baseUrl}${completed[0].media.url}`)
    assert.equal(downloaded.status, 200)
    assert.equal(await downloaded.text(), Buffer.concat(parts).toString())
  })

  it('imports official CapCut draft_content.json format cleanly', async () => {
    const draft = {
      fps: 60,
      canvas_config: { width: 1080, height: 1920 },
      materials: {
        videos: [{ id: 'v1', material_name: 'intro.mp4' }],
        texts: [{ id: 't1', content: JSON.stringify({ text: 'Xin chào CapCut' }) }],
      },
      tracks: [
        {
          id: 'tr-v',
          type: 'video',
          segments: [{ id: 's1', material_id: 'v1', target_timerange: { start: 0, duration: 4000000 }, speed: 1.5 }],
        },
        {
          id: 'tr-t',
          type: 'text',
          segments: [{ id: 's2', material_id: 't1', target_timerange: { start: 500000, duration: 2000000 } }],
        },
      ],
    }
    const proj = convertCapCutDraftToProject(draft, 'Draft Import Test')
    assert.equal(proj.fps, 60)
    assert.equal(proj.aspectRatio, '9:16')
    assert.equal(proj.tracks.length, 2)
    assert.equal(proj.tracks[0].clips[0].speed, 1.5)
    assert.equal(proj.tracks[1].clips[0].textContent, 'Xin chào CapCut')

    const res = await fetch(`${baseUrl}/api/import/capcut-draft`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Draft API', draft }),
    })
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.project.importedFromCapCut, true)
  })

  it('cleans up expired exports via TTL sweep and enforces concurrent export queue limits', async () => {
    const wsTtl = 'workspace-ttl-0001'
    const wsExpDir = path.join(tmpDir, 'workspaces', wsTtl, 'exports')
    fs.mkdirSync(wsExpDir, { recursive: true })
    const oldFile = path.join(wsExpDir, 'expired-export.mp4')
    fs.writeFileSync(oldFile, Buffer.from('OLD'))
    const oldTime = new Date(Date.now() - 48 * 3600 * 1000)
    fs.utimesSync(oldFile, oldTime, oldTime)

    const noPurge = instance.cleanupExpiredExports()
    assert.equal(noPurge.removed, 0)
    assert.equal(fs.existsSync(oldFile), true)

    const { removed } = instance.cleanupExpiredExports(24)
    assert.ok(removed >= 1)
    assert.equal(fs.existsSync(oldFile), false)

    // Verify concurrent export queue saturation returns 503 when maxConcurrentExports=1, maxQueuedExports=0
    const health = await (await fetch(`${baseUrl}/api/health`)).json()
    if (health.ffmpegAvailable) {
      const satDir = fs.mkdtempSync(path.join(TEST_SANDBOX_ROOT, 'sat-'))
      const satServer = createCapCutServer({ dataDir: satDir, maxConcurrentExports: 1, maxQueuedExports: 0 })
      await new Promise((r) => satServer.server.listen(0, '127.0.0.1', r))
      const satUrl = `http://127.0.0.1:${satServer.server.address().port}`
      try {
        const vidPath = path.join(satDir, 'sat.webm')
        execFileSync('ffmpeg', [
          '-y', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=30:duration=4', '-c:v', 'libvpx', vidPath,
        ], { windowsHide: true, stdio: 'ignore' })
        const vidBuf = fs.readFileSync(vidPath)
        const p1 = fetch(`${satUrl}/api/export/render`, {
          method: 'POST',
          headers: { 'X-Filename': 'job1', 'X-Export-Format': 'mp4', 'X-Export-Width': '1920', 'X-Export-Height': '1080' },
          body: vidBuf,
        })
        const p2 = fetch(`${satUrl}/api/export/render`, {
          method: 'POST',
          headers: { 'X-Filename': 'job2', 'X-Export-Format': 'mp4', 'X-Export-Width': '1920', 'X-Export-Height': '1080' },
          body: vidBuf,
        })
        const [r1, r2] = await Promise.all([p1, p2])
        const statuses = [r1.status, r2.status].sort()
        assert.deepEqual(statuses, [200, 503])
      } finally {
        await new Promise((r) => satServer.server.close(r))
        fs.rmSync(satDir, { recursive: true, force: true })
      }
    }
  })

  it('exports vertical 2K MP4 with the requested 9:16 display ratio', async () => {
    if (!(await (await fetch(baseUrl + '/api/health')).json()).ffmpegAvailable) return
    const clip = execFileSync('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', 'color=c=green:s=180x320:r=24',
      '-frames:v', '3', '-c:v', 'libvpx', '-f', 'webm', 'pipe:1',
    ])
    const res = await fetch(baseUrl + '/api/export/render', {
      method: 'POST',
      headers: { 'X-Export-Width': '1440', 'X-Export-Height': '2560', 'X-Export-Fps': '24', 'X-Export-Format': 'mp4' },
      body: clip,
    })
    assert.equal(res.status, 200)
    const { export: item } = await res.json()
    const probe = execFileSync('ffprobe', [
      '-v', 'error', '-show_entries', 'stream=width,height,display_aspect_ratio', '-of', 'json',
      path.join(instance.exportsDir, item.filename),
    ])
    const [video] = JSON.parse(probe).streams
    assert.equal(video.width, 1440)
    assert.equal(video.height, 2560)
    assert.equal(video.display_aspect_ratio, '9:16')
  })

  it('muxes video + separate WAV audio into MP4 and exports MP3 via FFmpeg', async () => {
    const health = await (await fetch(`${baseUrl}/api/health`)).json()
    if (!health.ffmpegAvailable) return

    const vidPath = path.join(tmpDir, 'test-in.webm')
    const audPath = path.join(tmpDir, 'test-in.wav')
    execFileSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'color=c=cyan:s=320x240:d=0.5', '-c:v', 'libvpx', vidPath,
    ], { windowsHide: true, stdio: 'ignore' })
    execFileSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5', audPath,
    ], { windowsHide: true, stdio: 'ignore' })

    const upAud = await fetch(`${baseUrl}/api/export/upload-audio`, {
      method: 'POST',
      body: fs.readFileSync(audPath),
    })
    assert.equal(upAud.status, 200)
    const { audioFile } = await upAud.json()
    assert.ok(audioFile)

    const mp4Res = await fetch(`${baseUrl}/api/export/render`, {
      method: 'POST',
      headers: {
        'X-Filename': 'mux-test',
        'X-Export-Format': 'mp4',
        'X-Export-Fps': '24',
        'X-Export-Width': '640',
        'X-Export-Height': '360',
        'X-Audio-File': audioFile,
      },
      body: fs.readFileSync(vidPath),
    })
    assert.equal(mp4Res.status, 200)
    const mp4Json = await mp4Res.json()
    assert.equal(mp4Json.export.format, 'mp4')
    const exportedMp4 = path.join(instance.exportsDir, mp4Json.export.filename)
    assert.ok(fs.existsSync(exportedMp4))

    const probeOut = execFileSync('ffprobe', [
      '-v', 'error', '-show_entries', 'stream=codec_type,codec_name', '-of', 'json', exportedMp4,
    ], { windowsHide: true, encoding: 'utf8' })
    const probe = JSON.parse(probeOut)
    const types = probe.streams.map((s) => s.codec_type)
    assert.ok(types.includes('video'), `expected video stream, got ${types}`)
    assert.ok(types.includes('audio'), `expected audio stream, got ${types}`)

    assert.equal(fs.existsSync(path.join(instance.exportsDir, audioFile)), false)

    const mp3Res = await fetch(`${baseUrl}/api/export/render`, {
      method: 'POST',
      headers: {
        'X-Filename': 'audio-only',
        'X-Export-Format': 'mp3',
        'X-Input-Type': 'audio/wav',
      },
      body: fs.readFileSync(audPath),
    })
    assert.equal(mp3Res.status, 200)
    const mp3Json = await mp3Res.json()
    assert.equal(mp3Json.export.format, 'mp3')
    assert.ok(mp3Json.export.size > 1000)
  })

  it('rejects malformed URLs, empty uploads, and invalid project ids with 400', async () => {
    const badUri = await fetch(`${baseUrl}/api/projects/%E0%A4%A`)
    assert.equal(badUri.status, 400)

    const emptyMedia = await fetch(`${baseUrl}/api/media`, {
      method: 'POST',
      headers: { 'X-Filename': 'empty.bin' },
      body: Buffer.alloc(0),
    })
    assert.equal(emptyMedia.status, 400)

    const emptyExport = await fetch(`${baseUrl}/api/export/render`, {
      method: 'POST',
      headers: { 'X-Filename': 'empty' },
      body: Buffer.alloc(0),
    })
    assert.equal(emptyExport.status, 400)

    const badProjId = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: '__proto__', name: 'Evil' }),
    })
    assert.equal(badProjId.status, 400)
  })

  it('assembles multi-chunk media uploads via streaming and serves exact bytes', async () => {
    const part0 = Buffer.from('CHUNK-ALPHA-0001-')
    const part1 = Buffer.from('CHUNK-BETA-0002-')
    const part2 = Buffer.from('CHUNK-GAMMA-0003')
    const expected = Buffer.concat([part0, part1, part2])
    const uploadId = 'testupload_chunk_01'

    const parts = [part0, part1, part2]
    let assembledMedia = null
    for (let i = 0; i < parts.length; i++) {
      const res = await fetch(`${baseUrl}/api/media/chunk`, {
        method: 'POST',
        headers: {
          'X-Upload-Id': uploadId,
          'X-Chunk-Index': String(i),
          'X-Total-Chunks': String(parts.length),
          'X-Filename': 'chunked-video.mp4',
          'X-Mime-Type': 'video/mp4',
        },
        body: parts[i],
      })
      assert.equal(res.status, 200)
      const json = await res.json()
      if (i < parts.length - 1) {
        assert.equal(json.complete, false)
        assert.equal(json.receivedChunk, i)
      } else {
        assert.equal(json.complete, true)
        assembledMedia = json.media
      }
    }

    assert.ok(assembledMedia?.url)
    assert.equal(assembledMedia.size, expected.length)

    const downloaded = Buffer.from(await (await fetch(`${baseUrl}${assembledMedia.url}`)).arrayBuffer())
    assert.deepEqual(downloaded, expected)

    // Temp chunk files must be cleaned up after assembly
    const mediaDir = path.join(tmpDir, 'media')
    const leftovers = fs.readdirSync(mediaDir).filter((f) => f.includes(uploadId))
    assert.equal(leftovers.length, 0)
  })

  it('persists workspace metadata in PostgreSQL and binary media in S3/R2 when configured', async () => {
    const cloudDir = fs.mkdtempSync(path.join(TEST_SANDBOX_ROOT, 'cloud-'))
    const pgRows = {
      projects: new Map(),
      media: new Map(),
      exports: new Map(),
    }
    const fakePgPool = {
      async query(sql, params = []) {
        const q = sql.trim()
        if (q.startsWith('CREATE TABLE')) return { rows: [] }
        if (q.includes('INSERT INTO capcut_projects')) {
          pgRows.projects.set(`${params[0]}::${params[1]}`, { ws: params[0], id: params[1], data: JSON.parse(params[2]) })
          return { rows: [] }
        }
        if (q.startsWith('SELECT data FROM capcut_projects WHERE workspace_id = $1 AND id = $2')) {
          const hit = pgRows.projects.get(`${params[0]}::${params[1]}`)
          return { rows: hit ? [{ data: hit.data }] : [] }
        }
        if (q.startsWith('SELECT data FROM capcut_projects WHERE workspace_id = $1 ORDER')) {
          const rows = Array.from(pgRows.projects.values())
            .filter((r) => r.ws === params[0])
            .map((r) => ({ data: r.data }))
          return { rows }
        }
        if (q.startsWith('DELETE FROM capcut_projects')) {
          pgRows.projects.delete(`${params[0]}::${params[1]}`)
          return { rows: [] }
        }
        if (q.includes('INSERT INTO capcut_media')) {
          pgRows.media.set(`${params[0]}::${params[1]}`, { ws: params[0], storedName: params[1], data: JSON.parse(params[3]) })
          return { rows: [] }
        }
        if (q.startsWith('SELECT data FROM capcut_media WHERE workspace_id = $1 ORDER')) {
          const rows = Array.from(pgRows.media.values())
            .filter((r) => r.ws === params[0])
            .map((r) => ({ data: r.data }))
          return { rows }
        }
        if (q.startsWith('DELETE FROM capcut_media')) {
          pgRows.media.delete(`${params[0]}::${params[1]}`)
          return { rows: [] }
        }
        return { rows: [] }
      },
      async end() {},
    }

    const s3Objects = new Map()
    const fakeS3Client = {
      async send(cmd) {
        const name = cmd.constructor?.name
        const { Bucket, Key, Body, ContentType, Range } = cmd.input || {}
        if (name === 'PutObjectCommand') {
          assert.match(cmd.input.ChecksumCRC32, /^[A-Za-z0-9+/]{6}==$/)
          const chunks = []
          for await (const chunk of Body) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
          s3Objects.set(`${Bucket}/${Key}`, { buf: Buffer.concat(chunks), contentType: ContentType })
          return {}
        }
        if (name === 'GetObjectCommand' || name === 'HeadObjectCommand') {
          const obj = s3Objects.get(`${Bucket}/${Key}`)
          if (!obj) {
            const err = new Error('NoSuchKey')
            err.name = 'NoSuchKey'
            err.$metadata = { httpStatusCode: 404 }
            throw err
          }
          if (name === 'HeadObjectCommand') return { ContentLength: obj.buf.length, ContentType: obj.contentType }
          if (Range) {
            const m = /bytes=(\d+)-(\d*)/.exec(Range)
            const start = Number(m[1])
            const end = m[2] ? Math.min(obj.buf.length - 1, Number(m[2])) : obj.buf.length - 1
            const slice = obj.buf.subarray(start, end + 1)
            return {
              Body: [slice],
              ContentType: obj.contentType,
              ContentLength: slice.length,
              ContentRange: `bytes ${start}-${end}/${obj.buf.length}`,
            }
          }
          return {
            Body: [obj.buf],
            ContentType: obj.contentType,
            ContentLength: obj.buf.length,
          }
        }
        if (name === 'DeleteObjectCommand') {
          s3Objects.delete(`${Bucket}/${Key}`)
          return {}
        }
        return {}
      },
      destroy() {},
    }

    const cloudSrv = createCapCutServer({
      dataDir: cloudDir,
      pgPool: fakePgPool,
      s3Client: fakeS3Client,
      s3Endpoint: 'https://storage.test.invalid',
      s3Bucket: 'capcut-r2-test',
    })
    await new Promise((r) => cloudSrv.server.listen(0, '127.0.0.1', r))
    const cloudUrl = `http://127.0.0.1:${cloudSrv.server.address().port}`

    try {
      const health = await (await fetch(`${cloudUrl}/api/health`)).json()
      assert.deepEqual(health.storage, { metadata: 'postgres', objects: 's3', persistent: true })

      const wsA = 'ws-cloud-user-alpha-01'
      const wsB = 'ws-cloud-user-beta-02'
      await fetch(`${cloudUrl}/api/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Workspace-Id': wsA },
        body: JSON.stringify({ id: 'p-cloud-1', name: 'Cloud Project A' }),
      })
      const listA = await (await fetch(`${cloudUrl}/api/projects`, { headers: { 'X-Workspace-Id': wsA } })).json()
      const listB = await (await fetch(`${cloudUrl}/api/projects`, { headers: { 'X-Workspace-Id': wsB } })).json()
      assert.equal(listA.projects.length, 1)
      assert.equal(listA.projects[0].name, 'Cloud Project A')
      assert.equal(listB.projects.length, 0)

      // Chunked upload should stream into R2/S3 and remove local /tmp staging files
      const c0 = Buffer.from('R2-PERSIST-')
      const c1 = Buffer.from('VIDEO-BYTES-99')
      const upId = 'cloudchunk01'
      await fetch(`${cloudUrl}/api/media/chunk`, {
        method: 'POST',
        headers: {
          'X-Workspace-Id': wsA,
          'X-Upload-Id': upId,
          'X-Chunk-Index': '0',
          'X-Total-Chunks': '2',
          'X-Filename': 'durable.mp4',
          'X-Mime-Type': 'video/mp4',
        },
        body: c0,
      })
      const finalChunkRes = await fetch(`${cloudUrl}/api/media/chunk`, {
        method: 'POST',
        headers: {
          'X-Workspace-Id': wsA,
          'X-Upload-Id': upId,
          'X-Chunk-Index': '1',
          'X-Total-Chunks': '2',
          'X-Filename': 'durable.mp4',
          'X-Mime-Type': 'video/mp4',
        },
        body: c1,
      })
      const finalJson = await finalChunkRes.json()
      assert.equal(finalJson.complete, true)
      assert.equal(s3Objects.size, 1)

      // Staging dir inside local disk must be empty after S3 upload
      const wsMediaDir = path.join(cloudDir, 'workspaces', wsA, 'media')
      assert.equal(fs.readdirSync(wsMediaDir).length, 0)

      const head = await fetch(cloudUrl + finalJson.media.url, { method: 'HEAD' })
      assert.equal(Number(head.headers.get('content-length')), c0.length + c1.length)
      assert.equal(await head.text(), '')

      // Stream partial byte range directly from S3/R2
      const rangeRes = await fetch(`${cloudUrl}${finalJson.media.url}`, {
        headers: { Range: 'bytes=3-9' },
      })
      assert.equal(rangeRes.status, 206)
      assert.equal(await rangeRes.text(), 'PERSIST')

      // Delete removes from both S3/R2 and PostgreSQL
      const delRes = await fetch(`${cloudUrl}/api/media/${encodeURIComponent(finalJson.media.storedName)}`, {
        method: 'DELETE',
        headers: { 'X-Workspace-Id': wsA },
      })
      assert.equal(delRes.status, 200)
      assert.equal(s3Objects.size, 0)
      const mediaAfter = await (await fetch(`${cloudUrl}/api/media`, { headers: { 'X-Workspace-Id': wsA } })).json()
      assert.equal(mediaAfter.media.length, 0)
    } finally {
      await new Promise((r) => cloudSrv.server.close(r))
      fs.rmSync(cloudDir, { recursive: true, force: true })
    }
  })

  it('probes true media duration via ffprobe on single and chunked video uploads', async () => {
    const health = await (await fetch(`${baseUrl}/api/health`)).json()
    if (!health.ffmpegAvailable) return

    const vidPath = path.join(tmpDir, 'probe-7s.webm')
    execFileSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25:duration=7.5', '-c:v', 'libvpx', vidPath,
    ], { windowsHide: true, stdio: 'ignore' })
    const vidBuf = fs.readFileSync(vidPath)

    // Single upload
    const singleRes = await fetch(`${baseUrl}/api/media`, {
      method: 'POST',
      headers: { 'X-Filename': 'probe-7s.webm', 'X-Mime-Type': 'video/webm' },
      body: vidBuf,
    })
    assert.equal(singleRes.status, 200)
    const { media: singleMedia } = await singleRes.json()
    assert.ok(singleMedia.duration >= 7.2 && singleMedia.duration <= 7.8, `expected ~7.5s, got ${singleMedia.duration}`)
    assert.equal(singleMedia.width, 320)
    assert.equal(singleMedia.height, 240)

    // Chunked upload
    const mid = Math.floor(vidBuf.length / 2)
    const upId = 'probe_chunk_01'
    await fetch(`${baseUrl}/api/media/chunk`, {
      method: 'POST',
      headers: {
        'X-Upload-Id': upId,
        'X-Chunk-Index': '0',
        'X-Total-Chunks': '2',
        'X-Filename': 'probe-7s-chunk.webm',
        'X-Mime-Type': 'video/webm',
      },
      body: vidBuf.subarray(0, mid),
    })
    const chunkRes = await fetch(`${baseUrl}/api/media/chunk`, {
      method: 'POST',
      headers: {
        'X-Upload-Id': upId,
        'X-Chunk-Index': '1',
        'X-Total-Chunks': '2',
        'X-Filename': 'probe-7s-chunk.webm',
        'X-Mime-Type': 'video/webm',
      },
      body: vidBuf.subarray(mid),
    })
    assert.equal(chunkRes.status, 200)
    const chunkJson = await chunkRes.json()
    assert.equal(chunkJson.complete, true)
    assert.ok(chunkJson.media.duration >= 7.2 && chunkJson.media.duration <= 7.8, `expected ~7.5s, got ${chunkJson.media.duration}`)
  })

  it('analyzes full-fps per-frame stabilization motion via FFmpeg vidstabdetect cleanly', async () => {
    const health = await (await fetch(`${baseUrl}/api/health`)).json()
    if (!health.ffmpegAvailable) return

    const shakyPath = path.join(tmpDir, 'shaky-vidstab.mp4')
    execFileSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=1.0',
      '-vf', 'scroll=horizontal=0.015:vertical=0.008',
      '-c:v', 'libx264', '-preset', 'ultrafast', shakyPath,
    ], { windowsHide: true, stdio: 'ignore' })
    const shakyBuf = fs.readFileSync(shakyPath)

    const upRes = await fetch(`${baseUrl}/api/media`, {
      method: 'POST',
      headers: { 'X-Filename': 'shaky-vidstab.mp4', 'X-Mime-Type': 'video/mp4' },
      body: shakyBuf,
    })
    assert.equal(upRes.status, 200)
    const { media } = await upRes.json()

    const stabRes = await fetch(`${baseUrl}/api/stabilize/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ src: media.url }),
    })
    assert.equal(stabRes.status, 200)
    const stabJson = await stabRes.json()
    assert.equal(stabJson.supported, true)
    assert.equal(stabJson.motion.source, 'ffmpeg-vidstab')
    assert.ok(stabJson.motion.times.length >= 20, `expected >= 20 full-fps frames, got ${stabJson.motion.times.length}`)
    assert.ok(stabJson.motion.relX.some((v) => Math.abs(v) > 0.002), 'expected detected horizontal scene motion')

    // Reject path traversal or invalid media path
    const badRes = await fetch(`${baseUrl}/api/stabilize/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ src: '/etc/passwd' }),
    })
    assert.equal(badRes.status, 400)
  })
})
