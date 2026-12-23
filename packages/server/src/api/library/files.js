import { execFile } from 'child_process'
import fs from 'fs/promises'
import path from 'path'

import Logger from '@home-gallery/logger'
import { sendError } from '../error/index.js'
import { deletePhotosAsset, photosAssetId } from './photos.js'

const log = Logger('server.api.library.files')

export const sourceOf = (config, indexName) => (config.sources || []).find(source => {
  return path.basename(source.index).replace(/\.[^.]+$/, '') === indexName
})

export const resolveInside = (dir, filename) => {
  const root = path.resolve(dir)
  const target = path.resolve(root, filename)
  if (target !== root && !target.startsWith(root + path.sep)) {
    return null
  }
  return target
}

const xmlEscape = value => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

const xmpFor = ({ caption, latitude, longitude, people }) => {
  const description = caption
    ? `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(caption)}</rdf:li></rdf:Alt></dc:description>`
    : ''
  const gps = Number.isFinite(latitude) && Number.isFinite(longitude)
    ? `<exif:GPSLatitude>${latitude}</exif:GPSLatitude><exif:GPSLongitude>${longitude}</exif:GPSLongitude>`
    : ''
  const subjects = people?.length
    ? `<dc:subject><rdf:Bag>${people.map(name => `<rdf:li>${xmlEscape(name)}</rdf:li>`).join('')}</rdf:Bag></dc:subject>`
    : ''
  return `<?xml version="1.0" encoding="UTF-8"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:exif="http://ns.adobe.com/exif/1.0/">
    ${description}
    ${subjects}
    ${gps}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
`
}

export const registerFileRoutes = (router, { config, file }) => {
  router.post('/api/library/files/reveal', async (req, res) => {
    const { index, filename } = req.body || {}
    if (!index || !filename) {
      return sendError(res, 400, 'index and filename are required')
    }
    const source = sourceOf(config, index)
    if (!source) {
      return sendError(res, 404, 'Source not found')
    }
    const target = resolveInside(source.dir, filename)
    if (!target) {
      return sendError(res, 400, 'File is outside the source directory')
    }
    const stat = await fs.stat(target).catch(() => null)
    if (!stat) {
      return sendError(res, 404, '没有找到这个文件')
    }
    execFile('open', ['-R', target], err => {
      if (err) {
        log.error(err, `Failed to reveal ${target}`)
        sendError(res, 500, '没有在访达中打开这个文件')
        return
      }
      res.json({ ok: true, path: target })
    })
  })

  router.post('/api/library/files/remove', async (req, res) => {
    const { index, filename } = req.body || {}
    if (!index || !filename) {
      return sendError(res, 400, 'index and filename are required')
    }
    const source = sourceOf(config, index)
    if (!source) {
      return sendError(res, 404, 'Source not found')
    }
    const target = resolveInside(source.dir, filename)
    if (!target) {
      return sendError(res, 400, 'File is outside the source directory')
    }
    const assetId = photosAssetId(filename)
    if (assetId) {
      try {
        const result = await deletePhotosAsset(assetId)
        log.info(`Photos asset ${assetId} -> ${result}`)
        return res.json({ ok: true, photos: true, alreadyGone: result === 'missing', file: target })
      } catch (err) {
        log.error(err, `Failed to delete Photos asset ${assetId}`)
        return sendError(res, 500, '没有从「照片」里删掉。请允许 Home Gallery 控制「照片」后再试。')
      }
    }
    try {
      const trashId = `${Date.now()}-${Math.random().toString(16).slice(2)}`
      const trashDir = path.join(path.dirname(file), 'trash', trashId)
      await fs.mkdir(trashDir, { recursive: true })
      const dest = path.join(trashDir, path.basename(target))
      try {
        await fs.rename(target, dest)
      } catch (err) {
        if (err.code !== 'EXDEV') {
          throw err
        }
        await fs.copyFile(target, dest)
        await fs.unlink(target)
      }
      log.info(`Moved file to trash ${target}`)
      res.json({ ok: true, file: target, trashId })
    } catch (err) {
      if (err.code === 'ENOENT') {
        return res.json({ ok: true, missing: true })
      }
      log.error(err, `Failed to remove ${target}`)
      sendError(res, 500, 'Failed to remove file')
    }
  })

  router.post('/api/library/files/restore', async (req, res) => {
    const { index, filename, trashId } = req.body || {}
    if (!index || !filename || !trashId) {
      return sendError(res, 400, 'index, filename and trashId are required')
    }
    const source = sourceOf(config, index)
    if (!source) {
      return sendError(res, 404, 'Source not found')
    }
    const target = resolveInside(source.dir, filename)
    if (!target) {
      return sendError(res, 400, 'File is outside the source directory')
    }
    const trashDir = path.join(path.dirname(file), 'trash', trashId)
    const stored = path.join(trashDir, path.basename(target))
    try {
      await fs.mkdir(path.dirname(target), { recursive: true })
      try {
        await fs.rename(stored, target)
      } catch (err) {
        if (err.code !== 'EXDEV') {
          throw err
        }
        await fs.copyFile(stored, target)
        await fs.unlink(stored)
      }
      await fs.rm(trashDir, { recursive: true, force: true })
      res.json({ ok: true, file: target })
    } catch (err) {
      log.error(err, `Failed to restore ${target}`)
      sendError(res, 500, '没有恢复这个文件')
    }
  })

  router.post('/api/library/files/purge', async (req, res) => {
    const trashId = req.body?.trashId
    if (!trashId) {
      return sendError(res, 400, 'trashId is required')
    }
    try {
      await fs.rm(path.join(path.dirname(file), 'trash', trashId), { recursive: true, force: true })
      res.json({ ok: true })
    } catch (err) {
      log.error(err, `Failed to purge trash ${trashId}`)
      sendError(res, 500, '没有清空这件回收站文件')
    }
  })

  router.post('/api/library/files/export', async (req, res) => {
    const dir = req.body?.dir
    const files = Array.isArray(req.body?.files) ? req.body.files : []
    if (!dir || typeof dir !== 'string') {
      return sendError(res, 400, 'dir is required')
    }
    const destRoot = path.resolve(dir)
    const destStat = await fs.stat(destRoot).catch(() => null)
    if (!destStat?.isDirectory()) {
      return sendError(res, 400, '导出目录不存在')
    }
    let copied = 0
    try {
      for (const item of files) {
        const source = sourceOf(config, item.index)
        if (!source || !item.filename) {
          continue
        }
        const from = resolveInside(source.dir, item.filename)
        if (!from) {
          continue
        }
        const base = path.basename(from)
        let dest = path.join(destRoot, base)
        let n = 1
        while (await fs.stat(dest).catch(() => null)) {
          const ext = path.extname(base)
          dest = path.join(destRoot, `${path.basename(base, ext)}-${n}${ext}`)
          n += 1
        }
        await fs.copyFile(from, dest)
        copied += 1
      }
      res.json({ ok: true, copied, dir: destRoot })
    } catch (err) {
      log.error(err, 'Failed to export files')
      sendError(res, 500, '没有导出这些照片')
    }
  })

  router.post('/api/library/metadata', async (req, res) => {
    const { index, filename, caption, latitude, longitude, people } = req.body || {}
    if (!index || !filename) {
      return sendError(res, 400, 'index and filename are required')
    }
    const source = sourceOf(config, index)
    if (!source) {
      return sendError(res, 404, 'Source not found')
    }
    const target = resolveInside(source.dir, filename)
    if (!target) {
      return sendError(res, 400, 'File is outside the source directory')
    }
    const sidecar = target.replace(/\.[^.]+$/, '') + '.xmp'
    try {
      await fs.writeFile(sidecar, xmpFor({
        caption,
        latitude: latitude === '' || latitude == null ? null : Number(latitude),
        longitude: longitude === '' || longitude == null ? null : Number(longitude),
        people: Array.isArray(people) ? people : []
      }))
      res.json({ ok: true, sidecar })
    } catch (err) {
      log.error(err, `Failed to write sidecar for ${target}`)
      sendError(res, 500, 'Failed to write metadata')
    }
  })
}
