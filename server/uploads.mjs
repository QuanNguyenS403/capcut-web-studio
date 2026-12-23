import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'

// One process owns the local staging directory. Publish each part atomically,
// and let retries of the final request join the same write to object storage.
export function createUploadSessions(maxBytes, maxMb) {
  const sessions = new Map()
  const ttl = 30 * 60_000

  function discardParts(session) {
    for (const part of session.parts.values()) {
      try { fs.unlinkSync(part.file) } catch {}
    }
    session.parts.clear()
  }

  const timer = setInterval(() => {
    for (const [key, session] of sessions) {
      if (!session.completing && Date.now() - session.updated > ttl) {
        discardParts(session)
        sessions.delete(key)
      }
    }
  }, 60_000)
  timer.unref()

  async function accept({ ws, uploadId, index, count, rawName, mimeType, temp, size }, publish) {
    const key = JSON.stringify([ws.id, uploadId])
    const session = sessions.get(key) || {
      count, rawName, mimeType, parts: new Map(), bytes: 0, updated: Date.now(),
    }
    if (session.count !== count || session.rawName !== rawName || session.mimeType !== mimeType) {
      throw Object.assign(new Error('Upload metadata mismatch'), { statusCode: 409 })
    }
    if (session.error) throw session.error
    if (session.result) return session.result
    if (session.completing) return session.completing

    sessions.set(key, session)
    session.updated = Date.now()
    const part = session.parts.get(index)
    if (part && part.size !== size) {
      throw Object.assign(new Error('Chunk size mismatch'), { statusCode: 409 })
    }
    if (!part) {
      if (session.bytes + size > maxBytes) {
        discardParts(session)
        session.error = Object.assign(new Error(`File too large (max ${maxMb}MB)`), { statusCode: 413 })
        throw session.error
      }
      const file = path.join(ws.mediaDir, `.tmp-${uploadId}-c${index}`)
      fs.renameSync(temp, file)
      session.parts.set(index, { file, size })
      session.bytes += size
    }
    if (session.parts.size < count) {
      return { complete: false, receivedChunk: index, totalChunks: count }
    }

    async function* readParts() {
      for (let i = 0; i < count; i++) yield* fs.createReadStream(session.parts.get(i).file)
    }
    session.completing = publish(
      (dest) => pipeline(readParts(), fs.createWriteStream(dest)),
      session.bytes
    )
    try {
      session.result = await session.completing
      discardParts(session)
      return session.result
    } finally {
      // Keep all parts after a transient storage failure so a retry can finish.
      session.completing = null
      session.updated = Date.now()
    }
  }

  return {
    accept,
    close() {
      clearInterval(timer)
      for (const session of sessions.values()) discardParts(session)
      sessions.clear()
    },
  }
}
