import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { crc32 } from 'node:zlib'
import { Pool } from 'pg'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'

const DEFAULT_WS_KEY = '__default__'

function wsKey(ws) {
  return ws?.id ? ws.id : DEFAULT_WS_KEY
}

function shouldUsePgSsl(connectionString, explicitFlag) {
  if (explicitFlag === 'false' || explicitFlag === '0') return false
  if (explicitFlag === 'true' || explicitFlag === '1') return { rejectUnauthorized: false }
  try {
    const parsed = new URL(connectionString)
    const host = (parsed.hostname || '').toLowerCase()
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === 'postgres' || host === 'db') {
      return false
    }
    return { rejectUnauthorized: false }
  } catch {
    return { rejectUnauthorized: false }
  }
}

export function createStorageLayer(options = {}) {
  const databaseUrl = String(options.databaseUrl ?? process.env.DATABASE_URL ?? '').trim()
  const injectedPool = options.pgPool ?? null
  const usePostgres = Boolean(injectedPool || databaseUrl)

  const s3Bucket = String(options.s3Bucket ?? process.env.S3_BUCKET ?? '').trim()
  const s3Endpoint = String(options.s3Endpoint ?? process.env.S3_ENDPOINT ?? '').trim()
  const s3Region = String(options.s3Region ?? process.env.S3_REGION ?? 'auto').trim() || 'auto'
  const s3AccessKeyId = String(options.s3AccessKeyId ?? process.env.S3_ACCESS_KEY_ID ?? '').trim()
  const s3SecretAccessKey = String(options.s3SecretAccessKey ?? process.env.S3_SECRET_ACCESS_KEY ?? '').trim()
  const s3KeyPrefix = String(options.s3KeyPrefix ?? process.env.S3_KEY_PREFIX ?? 'capcut')
    .replace(/^\/+|\/+$/g, '')
  const s3ForcePathStyleRaw = options.s3ForcePathStyle ?? process.env.S3_FORCE_PATH_STYLE
  const s3ForcePathStyle =
    s3ForcePathStyleRaw !== undefined && s3ForcePathStyleRaw !== ''
      ? String(s3ForcePathStyleRaw).toLowerCase() === 'true'
      : Boolean(s3Endpoint)

  const injectedS3 = options.s3Client ?? null
  const useS3 = Boolean(s3Bucket && (injectedS3 || (s3AccessKeyId && s3SecretAccessKey)))

  const pool = injectedPool
    ? injectedPool
    : databaseUrl
      ? new Pool({
          connectionString: databaseUrl,
          ssl: shouldUsePgSsl(databaseUrl, process.env.DATABASE_SSL),
          max: Math.max(1, Number(process.env.PG_POOL_MAX ?? 5) || 5),
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 10_000,
        })
      : null

  const s3Client = injectedS3
    ? injectedS3
    : useS3
      ? new S3Client({
          region: s3Region,
          ...(s3Endpoint ? { endpoint: s3Endpoint } : {}),
          forcePathStyle: s3ForcePathStyle,
          credentials: {
            accessKeyId: s3AccessKeyId,
            secretAccessKey: s3SecretAccessKey,
          },
        })
      : null

  let initPromise = null

  async function ensureInitialized() {
    if (!pool) return
    if (!initPromise) {
      initPromise = (async () => {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS capcut_workspaces (
            workspace_id TEXT PRIMARY KEY,
            custom_presets JSONB NOT NULL DEFAULT '[]'::jsonb,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE TABLE IF NOT EXISTS capcut_projects (
            workspace_id TEXT NOT NULL,
            id TEXT NOT NULL,
            data JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (workspace_id, id)
          );
          CREATE INDEX IF NOT EXISTS idx_capcut_projects_ws_updated
            ON capcut_projects (workspace_id, updated_at DESC);
          CREATE TABLE IF NOT EXISTS capcut_media (
            workspace_id TEXT NOT NULL,
            stored_name TEXT NOT NULL,
            id TEXT NOT NULL,
            data JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (workspace_id, stored_name)
          );
          CREATE INDEX IF NOT EXISTS idx_capcut_media_ws_created
            ON capcut_media (workspace_id, created_at DESC);
          CREATE TABLE IF NOT EXISTS capcut_exports (
            workspace_id TEXT NOT NULL,
            filename TEXT NOT NULL,
            id TEXT NOT NULL,
            data JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (workspace_id, filename)
          );
          CREATE INDEX IF NOT EXISTS idx_capcut_exports_ws_created
            ON capcut_exports (workspace_id, created_at DESC);
        `)
      })().catch((err) => {
        initPromise = null
        throw err
      })
    }
    return initPromise
  }

  // ---- Local JSON DB helpers (fallback when DATABASE_URL is not configured) ----
  function readJsonDb(wsDbFile) {
    if (!fs.existsSync(wsDbFile)) {
      const init = { projects: [], media: [], exports: [], customPresets: [] }
      fs.writeFileSync(wsDbFile, JSON.stringify(init, null, 2), 'utf8')
      return init
    }
    try {
      return JSON.parse(fs.readFileSync(wsDbFile, 'utf8'))
    } catch {
      return { projects: [], media: [], exports: [], customPresets: [] }
    }
  }

  function writeJsonDb(db, wsDbFile) {
    const tmp = `${wsDbFile}.${crypto.randomBytes(4).toString('hex')}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8')
    fs.renameSync(tmp, wsDbFile)
  }

  // ---- Metadata API (uniform across Postgres & local JSON) ----
  async function listProjects(ws) {
    if (pool) {
      await ensureInitialized()
      const { rows } = await pool.query(
        'SELECT data FROM capcut_projects WHERE workspace_id = $1 ORDER BY updated_at DESC',
        [wsKey(ws)]
      )
      return rows.map((r) => r.data)
    }
    return readJsonDb(ws.dbFile).projects || []
  }

  async function getProject(ws, id) {
    if (pool) {
      await ensureInitialized()
      const { rows } = await pool.query(
        'SELECT data FROM capcut_projects WHERE workspace_id = $1 AND id = $2 LIMIT 1',
        [wsKey(ws), id]
      )
      return rows[0]?.data || null
    }
    const projects = readJsonDb(ws.dbFile).projects || []
    return projects.find((p) => p.id === id) || null
  }

  async function upsertProject(ws, project) {
    if (pool) {
      await ensureInitialized()
      const result = await pool.query(
        `INSERT INTO capcut_projects (workspace_id, id, data, updated_at)
         VALUES ($1, $2, $3::jsonb, NOW())
         ON CONFLICT (workspace_id, id)
         DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
         WHERE $4::numeric IS NULL
            OR jsonb_typeof(capcut_projects.data->'revision') IS DISTINCT FROM 'number'
            OR (capcut_projects.data->>'revision')::numeric < $4::numeric`,
        [wsKey(ws), project.id, JSON.stringify(project), project.revision ?? null]
      )
      return result.rowCount !== 0
    }
    const db = readJsonDb(ws.dbFile)
    const idx = db.projects.findIndex((p) => p.id === project.id)
    if (idx >= 0 && project.revision != null && typeof db.projects[idx].revision === 'number'
      && db.projects[idx].revision >= project.revision) return false
    if (idx >= 0) db.projects[idx] = project
    else db.projects.unshift(project)
    writeJsonDb(db, ws.dbFile)
    return true
  }

  async function deleteProject(ws, id) {
    if (pool) {
      await ensureInitialized()
      await pool.query('DELETE FROM capcut_projects WHERE workspace_id = $1 AND id = $2', [wsKey(ws), id])
      return
    }
    const db = readJsonDb(ws.dbFile)
    db.projects = (db.projects || []).filter((p) => p.id !== id)
    writeJsonDb(db, ws.dbFile)
  }

  async function listMedia(ws) {
    if (pool) {
      await ensureInitialized()
      const { rows } = await pool.query(
        'SELECT data FROM capcut_media WHERE workspace_id = $1 ORDER BY created_at DESC',
        [wsKey(ws)]
      )
      return rows.map((r) => r.data)
    }
    return readJsonDb(ws.dbFile).media || []
  }

  async function addMedia(ws, entry) {
    if (pool) {
      await ensureInitialized()
      await pool.query(
        `INSERT INTO capcut_media (workspace_id, stored_name, id, data, created_at)
         VALUES ($1, $2, $3, $4::jsonb, NOW())
         ON CONFLICT (workspace_id, stored_name)
         DO UPDATE SET data = EXCLUDED.data`,
        [wsKey(ws), entry.storedName, entry.id, JSON.stringify(entry)]
      )
      return
    }
    const db = readJsonDb(ws.dbFile)
    db.media.unshift(entry)
    writeJsonDb(db, ws.dbFile)
  }

  async function deleteMediaMeta(ws, storedName) {
    if (pool) {
      await ensureInitialized()
      await pool.query('DELETE FROM capcut_media WHERE workspace_id = $1 AND stored_name = $2', [
        wsKey(ws),
        storedName,
      ])
      return
    }
    const db = readJsonDb(ws.dbFile)
    db.media = (db.media || []).filter((m) => m.storedName !== storedName)
    writeJsonDb(db, ws.dbFile)
  }

  async function listExports(ws) {
    if (pool) {
      await ensureInitialized()
      const { rows } = await pool.query(
        'SELECT data FROM capcut_exports WHERE workspace_id = $1 ORDER BY created_at DESC',
        [wsKey(ws)]
      )
      return rows.map((r) => r.data)
    }
    return readJsonDb(ws.dbFile).exports || []
  }

  async function addExport(ws, record) {
    if (pool) {
      await ensureInitialized()
      await pool.query(
        `INSERT INTO capcut_exports (workspace_id, filename, id, data, created_at)
         VALUES ($1, $2, $3, $4::jsonb, NOW())
         ON CONFLICT (workspace_id, filename)
         DO UPDATE SET data = EXCLUDED.data`,
        [wsKey(ws), record.filename, record.id, JSON.stringify(record)]
      )
      return
    }
    const db = readJsonDb(ws.dbFile)
    db.exports.unshift(record)
    writeJsonDb(db, ws.dbFile)
  }

  async function removeExportsMeta(ws, filenames) {
    const names = Array.from(filenames || [])
    if (names.length === 0) return
    if (pool) {
      await ensureInitialized()
      await pool.query(
        'DELETE FROM capcut_exports WHERE workspace_id = $1 AND filename = ANY($2::text[])',
        [wsKey(ws), names]
      )
      return
    }
    if (!fs.existsSync(ws.dbFile)) return
    const set = new Set(names)
    const db = readJsonDb(ws.dbFile)
    db.exports = (db.exports || []).filter((e) => !set.has(e.filename))
    writeJsonDb(db, ws.dbFile)
  }

  // ---- Object Storage API (S3/Cloudflare R2 when configured, else local disk) ----
  function objectKey(ws, kind, filename) {
    const scope = ws?.id ? `workspaces/${ws.id}` : 'default'
    const base = `${scope}/${kind}/${filename}`
    return s3KeyPrefix ? `${s3KeyPrefix}/${base}` : base
  }

  function localObjectPath(ws, kind, filename, resolveSafe) {
    const dir = kind === 'exports' ? ws.exportsDir : ws.mediaDir
    return resolveSafe(dir, filename)
  }

  async function putObjectFromFile(ws, kind, filename, localPath, contentType, resolveSafe) {
    if (s3Client && useS3) {
      const stat = fs.statSync(localPath)
      // Some S3-compatible endpoints persist the SDK's aws-chunked framing
      // as media bytes. A checksum header avoids trailers and keeps verification.
      let checksum
      if (s3Endpoint) {
        let value = 0
        for await (const part of fs.createReadStream(localPath)) value = crc32(part, value)
        const bytes = Buffer.alloc(4)
        bytes.writeUInt32BE(value)
        checksum = bytes.toString('base64')
      }
      const stream = fs.createReadStream(localPath)
      await s3Client.send(
        new PutObjectCommand({
          Bucket: s3Bucket,
          Key: objectKey(ws, kind, filename),
          Body: stream,
          ContentLength: stat.size,
          ChecksumCRC32: checksum,
          ContentType: contentType || 'application/octet-stream',
        })
      )
      return { size: stat.size }
    }
    const dest = localObjectPath(ws, kind, filename, resolveSafe)
    if (path.resolve(localPath) !== path.resolve(dest)) {
      fs.renameSync(localPath, dest)
    }
    return { size: fs.statSync(dest).size }
  }

  async function serveObjectWithRange({
    req,
    res,
    ws,
    kind,
    filename,
    contentType,
    cacheControl,
    resolveSafe,
    securityHeaders,
    sendJson,
  }) {
    if (s3Client && useS3) {
      const key = objectKey(ws, kind, filename)
      const head = req.method === 'HEAD'
      const ReadCommand = head ? HeadObjectCommand : GetObjectCommand
      const rangeHeader = !head && req.headers.range ? String(req.headers.range) : undefined
      try {
        const resp = await s3Client.send(
          new ReadCommand({
            Bucket: s3Bucket,
            Key: key,
            ...(rangeHeader ? { Range: rangeHeader } : {}),
          })
        )
        const isPartial = Boolean(rangeHeader && resp.ContentRange)
        const headers = securityHeaders({
          'Content-Type': contentType || resp.ContentType || 'application/octet-stream',
          'Accept-Ranges': 'bytes',
          'Cache-Control': cacheControl,
          ...(resp.ContentLength !== undefined ? { 'Content-Length': String(resp.ContentLength) } : {}),
          ...(resp.ContentRange ? { 'Content-Range': resp.ContentRange } : {}),
        })
        res.writeHead(isPartial ? 206 : 200, headers)

        const body = resp.Body
        if (head || !body) {
          res.end()
          return
        }
        const nodeStream =
          typeof body.pipe === 'function'
            ? body
            : typeof body.transformToWebStream === 'function'
              ? Readable.fromWeb(body.transformToWebStream())
              : Readable.from(body)

        res.on('close', () => {
          try { nodeStream.destroy?.() } catch {}
        })
        nodeStream.on('error', () => {
          if (!res.headersSent) res.writeHead(500, securityHeaders())
          res.end()
        })
        nodeStream.pipe(res)
        return
      } catch (err) {
        const status = err?.$metadata?.httpStatusCode
        if (err?.name === 'NoSuchKey' || status === 404) {
          sendJson(res, 404, { error: 'File not found' })
          return
        }
        if (status === 416) {
          res.writeHead(416, securityHeaders())
          res.end()
          return
        }
        throw err
      }
    }

    const filePath = localObjectPath(ws, kind, filename, resolveSafe)
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      sendJson(res, 404, { error: 'File not found' })
      return
    }
    const stat = fs.statSync(filePath)
    const total = stat.size
    const range = req.method === 'HEAD' ? undefined : req.headers.range
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range)
      if (!match || (!match[1] && !match[2])) {
        res.writeHead(416, securityHeaders({ 'Content-Range': `bytes */${total}` }))
        res.end()
        return
      }
      const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]))
      const end = match[1] && match[2] ? Math.min(total - 1, Number(match[2])) : total - 1
      if (start >= total || start > end) {
        res.writeHead(416, securityHeaders({ 'Content-Range': `bytes */${total}` }))
        res.end()
        return
      }
      res.writeHead(
        206,
        securityHeaders({
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
          'Content-Type': contentType,
          'Cache-Control': cacheControl,
        })
      )
      const stream = fs.createReadStream(filePath, { start, end })
      res.on('close', () => stream.destroy())
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500, securityHeaders())
        res.end()
      })
      stream.pipe(res)
      return
    }

    res.writeHead(
      200,
      securityHeaders({
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes',
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
      })
    )
    if (req.method === 'HEAD') return res.end()
    const stream = fs.createReadStream(filePath)
    res.on('close', () => stream.destroy())
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500, securityHeaders())
      res.end()
    })
    stream.pipe(res)
  }

  async function materializeObjectToFile(ws, kind, filename, destPath, resolveSafe) {
    if (s3Client && useS3) {
      const out = await s3Client.send(
        new GetObjectCommand({
          Bucket: s3Bucket,
          Key: objectKey(ws, kind, filename),
        })
      )
      try {
        await pipeline(out.Body, fs.createWriteStream(destPath))
      } catch (err) {
        await fs.promises.unlink(destPath).catch(() => {})
        throw err
      }
      return { filePath: destPath, temporary: true }
    }
    const localPath = localObjectPath(ws, kind, filename, resolveSafe)
    return { filePath: localPath, temporary: false }
  }

  async function deleteObject(ws, kind, filename, resolveSafe) {
    if (s3Client && useS3) {
      await s3Client.send(
        new DeleteObjectCommand({
          Bucket: s3Bucket,
          Key: objectKey(ws, kind, filename),
        })
      )
      return
    }
    const target = localObjectPath(ws, kind, filename, resolveSafe)
    if (fs.existsSync(target)) fs.unlinkSync(target)
  }

  function getStatus() {
    return {
      metadata: usePostgres ? 'postgres' : 'local-json',
      objects: useS3 ? 's3' : 'local-disk',
      persistent: usePostgres && useS3,
    }
  }

  async function close() {
    if (pool && !injectedPool && typeof pool.end === 'function') {
      await pool.end().catch(() => {})
    }
    if (s3Client && !injectedS3 && typeof s3Client.destroy === 'function') {
      try { s3Client.destroy() } catch {}
    }
  }

  return {
    usePostgres,
    useS3,
    ensureInitialized,
    readJsonDb,
    writeJsonDb,
    listProjects,
    getProject,
    upsertProject,
    deleteProject,
    listMedia,
    addMedia,
    deleteMediaMeta,
    listExports,
    addExport,
    removeExportsMeta,
    objectKey,
    putObjectFromFile,
    serveObjectWithRange,
    materializeObjectToFile,
    deleteObject,
    getStatus,
    close,
  }
}
