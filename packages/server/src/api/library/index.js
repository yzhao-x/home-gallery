import fs from 'fs/promises'
import path from 'path'

import Logger from '@home-gallery/logger'
import { sendError } from '../error/index.js'
import { createPlacesService } from './places.js'
import { createQuarkService } from './quark.js'
import { createVisionService } from './vision.js'
import { createQualityService } from './quality.js'
import { storageStats, trimStorageNearLimit } from './cache.js'
import { forEachCatalogEntry } from './catalog-entries.js'
import { emptyLibrary, libraryFile, readLibrary, writeLibrary } from './store.js'
import { registerPhotosRoutes } from './photos.js'
import { registerFileRoutes } from './files.js'
import { registerSourceRoutes } from './sources.js'
import { createSettingsStore, registerSettingsRoutes } from './settings.js'

const log = Logger('server.api.library')

export async function libraryApi(context) {
  const { config, router } = context
  const file = libraryFile(config)
  const places = createPlacesService(context)
  const quark = createQuarkService(context)
  const vision = createVisionService(context)
  const quality = createQualityService(context)
  const storageDir = config.storage?.dir
  const { settingsFile, readSettings } = createSettingsStore(config, file)

  quality.read().catch(() => {})
  vision.read().catch(() => {})
  places.read().catch(() => {})
  readSettings().then(settings => {
    if (settings.qualityScan) {
      quality.start()
    }
    if (storageDir) {
      storageStats(storageDir).catch(err => log.warn(err, 'Failed to read preview cache stats'))
      trimStorageNearLimit(storageDir, settings.cacheLimitGb * 1024 * 1024 * 1024).catch(err => log.warn(err, 'Failed to trim preview cache'))
      setInterval(() => {
        readSettings().then(next => {
          trimStorageNearLimit(storageDir, next.cacheLimitGb * 1024 * 1024 * 1024).catch(err => log.warn(err, 'Failed to trim preview cache'))
        }).catch(() => {})
      }, 30 * 60 * 1000)
    }
  }).catch(() => {})

  router.get('/api/library/places', async (_req, res) => {
    try {
      res.json(await places.read())
    } catch (err) {
      log.error(err, 'Failed to read places')
      sendError(res, 500, 'Failed to read places')
    }
  })

  router.get('/api/library/places/status', async (_req, res) => {
    res.json(places.status())
  })

  router.post('/api/library/places/fill', async (_req, res) => {
    res.json(places.start())
  })

  router.get('/api/library/vision', async (_req, res) => {
    try {
      res.json(await vision.read())
    } catch (err) {
      log.error(err, 'Failed to read vision index')
      sendError(res, 500, '没有读到画面识别结果')
    }
  })

  router.get('/api/library/vision/status', async (_req, res) => {
    res.json(vision.status())
  })

  router.post('/api/library/vision/fill', async (_req, res) => {
    res.json(vision.start())
  })

  router.get('/api/library/quark/status', async (_req, res) => {
    try {
      res.json(await quark.status())
    } catch (err) {
      log.error(err, 'Failed to read Quark status')
      sendError(res, 500, '没有读到夸克网盘状态')
    }
  })

  router.post('/api/library/quark/login', async (_req, res) => {
    try {
      res.json(await quark.startLogin())
    } catch (err) {
      log.error(err, 'Failed to start Quark login')
      sendError(res, 500, err.message || '没有打开夸克授权页')
    }
  })

  router.get('/api/library/quark/login', async (_req, res) => {
    try {
      res.json(await quark.pollLogin())
    } catch (err) {
      log.error(err, 'Failed to poll Quark login')
      sendError(res, 500, err.message || '登录状态查询失败')
    }
  })

  router.post('/api/library/quark/logout', async (_req, res) => {
    try {
      res.json(await quark.logout())
    } catch (err) {
      log.error(err, 'Failed to logout Quark')
      sendError(res, 500, '退出夸克网盘失败')
    }
  })

  router.get('/api/library/quark/catalog', async (_req, res) => {
    try {
      res.json(await quark.catalog())
    } catch (err) {
      log.error(err, 'Failed to read Quark catalog')
      sendError(res, 500, err.message || '没有读到夸克相片')
    }
  })

  router.get('/api/library/quark/analysis', async (_req, res) => {
    try {
      res.json(await quark.analysisStatus())
    } catch (err) {
      log.error(err, 'Failed to read Quark analysis')
      sendError(res, 500, err.message || '没有读到夸克识别进度')
    }
  })

  router.get('/api/library/quark/analysis/status', async (_req, res) => {
    try {
      res.json(await quark.analysisProgress())
    } catch (err) {
      log.error(err, 'Failed to read Quark analysis progress')
      sendError(res, 500, err.message || '没有读到夸克识别进度')
    }
  })

  router.get('/api/library/quark/browse', async (req, res) => {
    try {
      res.json(await quark.browse(req.query.fid))
    } catch (err) {
      log.error(err, 'Failed to browse Quark photos')
      sendError(res, 500, err.message || '没有读到夸克相片')
    }
  })

  router.get('/api/library/quark/thumb/:fid', async (req, res) => {
    try {
      await quark.streamThumb(req, res, req.params.fid)
    } catch (err) {
      if (err.code === 'THUMB_COOLDOWN') {
        if (!res.headersSent) {
          sendError(res, 404, '这张夸克缩略图暂时读不到')
        }
        return
      }
      log.error(err, 'Failed to stream Quark thumbnail')
      if (!res.headersSent) {
        sendError(res, 500, err.message || '没有读到夸克缩略图')
      }
    }
  })

  router.get('/api/library/quark/media/:fid', async (req, res) => {
    try {
      await quark.streamMedia(req, res, req.params.fid)
    } catch (err) {
      log.error(err, 'Failed to stream Quark media')
      if (!res.headersSent) {
        sendError(res, 500, err.message || '没有读到夸克文件')
      }
    }
  })

  router.post('/api/library/quark/remove', async (req, res) => {
    try {
      res.json(await quark.remove(req.body?.fid))
    } catch (err) {
      log.error(err, 'Failed to remove Quark file')
      sendError(res, 500, err.message || '没有从夸克网盘删掉这个文件')
    }
  })

  router.get('/api/library/quality', async (_req, res) => {
    try {
      res.json(await quality.read())
    } catch (err) {
      log.error(err, 'Failed to read quality index')
      sendError(res, 500, '没有读到模糊和闭眼结果')
    }
  })

  router.get('/api/library/quality/status', async (_req, res) => {
    res.json(quality.status())
  })

  router.post('/api/library/quality/scan', async (_req, res) => {
    res.json(quality.start())
  })

  router.put('/api/library/quality', async (req, res) => {
    const body = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendError(res, 400, 'Quality body must be an object')
    }
    try {
      const changed = {}
      Object.entries(body).forEach(([id, bits]) => {
        if (bits && typeof bits === 'object' && (bits.sharp != null || bits.blink != null || bits.contrast != null || bits.focus != null)) {
          changed[id] = bits
        }
      })
      const merged = await quality.write(changed)
      res.json({ ok: true, count: Object.keys(merged || {}).length })
    } catch (err) {
      log.error(err, 'Failed to write quality index')
      sendError(res, 500, '没有保存模糊和闭眼结果')
    }
  })

  registerSettingsRoutes(router, { config, file, quality, readSettings, settingsFile })

  router.get('/api/library.json', async (_req, res) => {
    try {
      res.json(await readLibrary(file))
    } catch (err) {
      log.error(err, `Failed to read library`)
      sendError(res, 500, 'Failed to read library')
    }
  })

  router.put('/api/library.json', async (req, res) => {
    const body = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendError(res, 400, 'Library body must be an object')
    }
    const next = { ...emptyLibrary(), ...body }
    try {
      await writeLibrary(file, next)
      res.json(next)
    } catch (err) {
      log.error(err, `Failed to write library`)
      sendError(res, 500, 'Failed to write library')
    }
  })

  registerSourceRoutes(router, context)
  registerPhotosRoutes(router)
  registerFileRoutes(router, { config, file })

  router.get('/api/library/storage', async (_req, res) => {
    try {
      const buckets = {
        local: { count: 0, bytes: 0 },
        photos: { count: 0, bytes: 0 },
        quark: { count: 0, bytes: 0 }
      }
      await forEachCatalogEntry(context, entry => {
        const file = (entry.files || []).find(item => !/\.(xmp|aae|thm)$/i.test(item.filename || ''))
        const size = Number(file?.size) || 0
        const name = file?.filename || ''
        const bucket = name.includes('Photos Library.photoslibrary/') ? buckets.photos : buckets.local
        bucket.count += 1
        bucket.bytes += size
      })
      try {
        const catalog = await quark.catalog()
        ;(catalog?.files || []).forEach(file => {
          buckets.quark.count += 1
          buckets.quark.bytes += Number(file.size) || 0
        })
      } catch {
        // Quark may be logged out.
      }
      res.json(buckets)
    } catch (err) {
      log.error(err, 'Failed to read storage stats')
      sendError(res, 500, '没有读到存储占用')
    }
  })
}
