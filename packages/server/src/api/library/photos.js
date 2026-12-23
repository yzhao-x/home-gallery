import { execFile } from 'child_process'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'

import Logger from '@home-gallery/logger'
import { sendError } from '../error/index.js'

const log = Logger('server.api.library.photos')

export const PHOTOS_UUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/
const videoExports = new Map()
const videoExportErrors = new Map()
let photosAssetCache = { at: 0, ids: [] }

export const photosAssetId = filename => {
  if (!String(filename).includes('Photos Library.photoslibrary/')) {
    return null
  }
  const base = path.basename(filename)
  const match = base.match(/^([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})/)
  return match ? match[1].toUpperCase() : null
}

export const deletePhotosAsset = uuid => new Promise((resolve, reject) => {
  const script = [
    'tell application "Photos"',
    `set assetId to "${uuid}"`,
    'set matches to media items whose id starts with assetId',
    'if (count of matches) is 0 then',
    'return "missing"',
    'end if',
    'repeat with asset in matches',
    'delete asset',
    'end repeat',
    'return "deleted"',
    'end tell'
  ].join('\n')
  execFile('osascript', ['-e', script], { timeout: 120000 }, (err, stdout) => {
    if (err) {
      reject(err)
      return
    }
    resolve(String(stdout || '').trim())
  })
})

const loadPhotosAssetIds = () => {
  if (photosAssetCache.ids.length && Date.now() - photosAssetCache.at < 5 * 60 * 1000) {
    return Promise.resolve(photosAssetCache.ids)
  }
  return new Promise((resolve, reject) => {
    execFile('osascript', ['-e', 'tell application "Photos" to id of every media item'], { timeout: 60000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      if (err) {
        reject(err)
        return
      }
      const ids = [...String(stdout).matchAll(/[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}/g)]
        .map(match => match[0].toUpperCase())
      photosAssetCache = { at: Date.now(), ids }
      resolve(ids)
    })
  })
}

const videoCacheDir = uuid => path.join(os.homedir(), 'Library', 'Caches', 'home-gallery', 'photos-videos', uuid)

const findCachedVideo = async dir => {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  const file = entries.find(entry => entry.isFile() && /\.(mov|mp4|m4v)$/i.test(entry.name))
  if (file) {
    return path.join(dir, file.name)
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue
    }
    const nested = await findCachedVideo(path.join(dir, entry.name))
    if (nested) {
      return nested
    }
  }
  return ''
}

const exportPhotosVideo = (uuid, dir) => {
  const current = videoExports.get(uuid)
  if (current) {
    return current
  }
  const job = new Promise((resolve, reject) => {
    const script = [
      'tell application "Photos"',
      `set assetId to "${uuid}"`,
      'set matches to media items whose id starts with assetId',
      'if (count of matches) is 0 then',
      'return "missing"',
      'end if',
      `export matches to POSIX file ${JSON.stringify(dir)} with using originals`,
      'return "ok"',
      'end tell'
    ].join('\n')
    execFile('osascript', ['-e', script], { timeout: 300000 }, (err, stdout) => {
      if (err) {
        reject(err)
        return
      }
      resolve(String(stdout || '').trim())
    })
  }).finally(() => videoExports.delete(uuid))
  videoExports.set(uuid, job)
  return job
}

export const registerPhotosRoutes = (router) => {
  router.get('/api/library/photos-assets', async (_req, res) => {
    try {
      const ids = await loadPhotosAssetIds()
      res.json({ ids })
    } catch (err) {
      log.error(err, 'Failed to list Photos assets')
      sendError(res, 500, '没有读到「照片」里的项目')
    }
  })

  const videoStatus = async uuid => {
    const dir = videoCacheDir(uuid)
    await fs.mkdir(dir, { recursive: true })
    const video = await findCachedVideo(dir)
    if (video) {
      const stat = await fs.stat(video)
      return { phase: 'ready', size: stat.size }
    }
    if (videoExports.has(uuid)) {
      return { phase: 'exporting', size: 0 }
    }
    if (videoExportErrors.has(uuid)) {
      return { phase: videoExportErrors.get(uuid), size: 0 }
    }
    return { phase: 'idle', size: 0 }
  }

  router.get('/api/library/photos-video/:uuid/status', async (req, res) => {
    const uuid = String(req.params.uuid || '').toUpperCase()
    if (!PHOTOS_UUID.test(uuid)) {
      return sendError(res, 400, '照片编号不正确')
    }
    try {
      let status = await videoStatus(uuid)
      if (status.phase === 'idle') {
        const dir = videoCacheDir(uuid)
        exportPhotosVideo(uuid, dir).then(result => {
          if (result === 'missing') {
            videoExportErrors.set(uuid, 'missing')
          } else {
            videoExportErrors.delete(uuid)
          }
        }).catch(err => {
          videoExportErrors.set(uuid, 'failed')
          log.error(err, `Failed to export Photos video ${uuid}`)
        })
        status = { phase: 'exporting', size: 0 }
      }
      res.json(status)
    } catch (err) {
      log.error(err, `Failed to read Photos video status ${uuid}`)
      sendError(res, 500, '没有读到视频进度')
    }
  })

  router.get('/api/library/photos-video/:uuid', async (req, res) => {
    req.setTimeout(300000)
    res.setTimeout(300000)
    const uuid = String(req.params.uuid || '').toUpperCase()
    if (!PHOTOS_UUID.test(uuid)) {
      return sendError(res, 400, '照片编号不正确')
    }
    const dir = videoCacheDir(uuid)
    await fs.mkdir(dir, { recursive: true })
    let video = await findCachedVideo(dir)
    if (!video) {
      try {
        const result = await exportPhotosVideo(uuid, dir)
        if (result === 'missing') {
          return sendError(res, 404, '「照片」里没有这支视频')
        }
      } catch (err) {
        log.error(err, `Failed to export Photos video ${uuid}`)
        return sendError(res, 500, '没有从「照片」读出这支视频。请允许 Home Gallery 控制「照片」后再试。')
      }
      video = await findCachedVideo(dir)
    }
    if (!video) {
      return sendError(res, 404, '「照片」里没有这支视频')
    }
    res.sendFile(video, { acceptRanges: true, dotfiles: 'allow' })
  })
}
