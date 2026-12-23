import fs from 'fs/promises'
import path from 'path'

import Logger from '@home-gallery/logger'
import { sendError } from '../error/index.js'
import { storageStats, trimStorage, trimStorageNearLimit } from './cache.js'
import { writeJsonAtomic } from './json-file.js'
import { chooseFolder } from './sources.js'

const log = Logger('server.api.library.settings')

export const createSettingsStore = (config, libraryPath) => {
  const settingsFile = path.join(path.dirname(libraryPath), 'library-settings.json')
  const readSettings = async () => {
    const raw = await fs.readFile(settingsFile, 'utf8').catch(() => '')
    const data = raw ? JSON.parse(raw) : {}
    return {
      qualityScan: data.qualityScan !== false,
      cacheLimitGb: Number(data.cacheLimitGb) > 0 ? Number(data.cacheLimitGb) : 10
    }
  }
  return { settingsFile, readSettings }
}

export const registerSettingsRoutes = (router, { config, file, quality, readSettings, settingsFile }) => {
  const storageDir = config.storage?.dir

  router.get('/api/library/settings', async (_req, res) => {
    try {
      const settings = await readSettings()
      let cache = storageDir ? await storageStats(storageDir) : { files: 0, bytes: 0 }
      const limit = settings.cacheLimitGb * 1024 * 1024 * 1024
      if (storageDir && cache.bytes >= limit * 0.9) {
        const trimmed = await trimStorageNearLimit(storageDir, limit)
        cache = { files: Math.max(0, cache.files - (trimmed.removed || 0)), bytes: trimmed.bytes }
      }
      res.json({ ...settings, cache, cacheLimitBytes: limit, cacheNearLimit: cache.bytes >= limit * 0.8, cacheAutoTrim: true })
    } catch (err) {
      log.error(err, 'Failed to read library settings')
      sendError(res, 500, '没有读到设置')
    }
  })

  router.put('/api/library/settings', async (req, res) => {
    try {
      const current = await readSettings()
      const next = {
        qualityScan: req.body?.qualityScan !== false,
        cacheLimitGb: Number(req.body?.cacheLimitGb) > 0 ? Number(req.body.cacheLimitGb) : current.cacheLimitGb
      }
      await writeJsonAtomic(settingsFile, next)
      if (next.qualityScan) {
        quality.start()
      }
      res.json(next)
    } catch (err) {
      log.error(err, 'Failed to write library settings')
      sendError(res, 500, '没有保存设置')
    }
  })

  router.post('/api/library/cache/trim', async (_req, res) => {
    try {
      const settings = await readSettings()
      const result = storageDir ? await trimStorage(storageDir, settings.cacheLimitGb * 1024 * 1024 * 1024) : { bytes: 0, removed: 0 }
      res.json(result)
    } catch (err) {
      log.error(err, 'Failed to trim preview cache')
      sendError(res, 500, '没有清理预览缓存')
    }
  })

  router.post('/api/library/backup', async (_req, res) => {
    try {
      const dir = await chooseFolder()
      if (!dir) {
        return res.json({ cancelled: true })
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const dest = path.join(dir, `home-gallery-library-${stamp}.json`)
      await fs.copyFile(file, dest)
      res.json({ ok: true, file: dest })
    } catch (err) {
      log.error(err, 'Failed to backup library')
      sendError(res, 500, '没有备份图库资料')
    }
  })
}
