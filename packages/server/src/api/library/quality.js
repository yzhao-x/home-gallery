import fs from 'fs/promises'
import fsSync from 'fs'
import path from 'path'

import Logger from '@home-gallery/logger'
import { catalogCount, collectCatalogEntries, forEachCatalogEntry } from './catalog-entries.js'
import { migrateJsonMap, readMap, writeMapItems } from './sqlite-map.js'

const log = Logger('server.api.library.quality')

export const BLUR_MAX = 420
export const BLINK_MIN = 0.28
export const CONTRAST_MIN = 24
export const LUMA_MIN = 48
export const FOCUS_MIN = 360

const qualityFile = config => path.join(path.dirname(config.events.file), 'quality.json')
const qualityDbFile = config => path.join(path.dirname(config.events.file), 'quality.db')

const previewFile = (storageDir, entry) => {
  const previews = [...(entry.previews || [])].sort((a, b) => {
    const size = name => Number(String(name).match(/image-preview-(\d+)/)?.[1] || 0)
    return size(a) - size(b)
  })
  const preview = previews.find(name => /image-preview-(128|320)\./.test(name)) || previews[0]
  return preview ? path.join(storageDir, preview) : ''
}

const laplacian = (data, width, height) => {
  const gray = index => data[index]
  let total = 0
  let count = 0
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const center = y * width + x
      const lap = 4 * gray(center) - gray(center - 1) - gray(center + 1) - gray(center - width) - gray(center + width)
      total += lap * lap
      count += 1
    }
  }
  return count ? total / count : undefined
}

const useful = bits => bits && typeof bits === 'object' && (bits.sharp != null || bits.blink != null || bits.contrast != null || bits.focus != null)

export const createQualityService = (context) => {
  const { config } = context
  const file = qualityFile(config)
  const dbFile = qualityDbFile(config)
  const storageDir = config.storage?.dir
  let cache = {}
  let db = null
  let loaded = false
  let revision = 0
  let status = { active: false, done: 0, total: 0, message: '' }
  let pending = null
  let sharpLib = null
  let writing = Promise.resolve()

  const loadSharp = async () => {
    if (sharpLib) {
      return sharpLib
    }
    sharpLib = (await import('sharp')).default
    return sharpLib
  }

  const parseQuality = (raw) => {
    let data
    if (raw && typeof raw === 'object') {
      data = raw
    } else {
      try {
        data = JSON.parse(raw)
      } catch (err) {
        const split = String(raw || '').indexOf('}{')
        if (split < 0) {
          throw err
        }
        data = JSON.parse(String(raw).slice(0, split + 1))
        log.warn('Recovered concatenated quality index')
      }
    }
    const next = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
    Object.keys(next).forEach(id => {
      if (!useful(next[id])) {
        delete next[id]
      }
    })
    return next
  }

  const ensureDb = () => {
    if (!db) {
      db = migrateJsonMap(file, dbFile, raw => parseQuality(raw || {}))
    }
    return db
  }

  const readDisk = async () => {
    if (loaded) {
      return cache
    }
    cache = parseQuality(readMap(ensureDb()))
    loaded = true
    return cache
  }

  const read = async () => {
    if (pending && loaded) {
      return cache
    }
    cache = await readDisk()
    if (!revision) {
      revision = 1
    }
    return cache
  }

  const mergeBits = (target, source) => {
    Object.entries(source || {}).forEach(([id, bits]) => {
      if (useful(bits)) {
        target[id] = { ...(target[id] || {}), ...bits }
      }
    })
    return target
  }

  const writeNow = async (data) => {
    await readDisk()
    const changed = {}
    Object.entries(data || {}).forEach(([id, bits]) => {
      if (!useful(bits)) {
        return
      }
      cache[id] = { ...(cache[id] || {}), ...bits }
      changed[id] = cache[id]
    })
    revision += 1
    if (Object.keys(changed).length) {
      writeMapItems(ensureDb(), changed)
    }
    return cache
  }

  const write = (data) => {
    writing = writing.then(() => writeNow(data), () => writeNow(data))
    return writing
  }

  const waitDatabase = async () => {
    for (let i = 0; i < 90; i++) {
      if (catalogCount(context) > 0) {
        return true
      }
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
    return catalogCount(context) > 0
  }

  const scoreFile = async (filename) => {
    const sharp = await loadSharp()
    const { data, info } = await sharp(filename).resize(64, 64, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true })
    const width = info.width
    const height = info.height
    const channels = info.channels || 1
    const gray = new Float64Array(width * height)
    let sum = 0
    let sum2 = 0
    let topR = 0
    let topB = 0
    let topL = 0
    let botL = 0
    let topN = 0
    let botN = 0
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * channels
        const r = data[i]
        const g = channels > 1 ? data[i + 1] : r
        const b = channels > 2 ? data[i + 2] : r
        const value = r * 0.299 + g * 0.587 + b * 0.114
        gray[y * width + x] = value
        sum += value
        sum2 += value * value
        if (y < height / 3) {
          topR += r
          topB += b
          topL += value
          topN += 1
        }
        if (y >= (height * 2) / 3) {
          botL += value
          botN += 1
        }
      }
    }
    const luma = gray.length ? sum / gray.length : 0
    const contrast = gray.length ? Math.sqrt(Math.max(0, sum2 / gray.length - luma * luma)) : 0
    const blocks = []
    for (let by = 0; by < height; by += 8) {
      for (let bx = 0; bx < width; bx += 8) {
        let total = 0
        let count = 0
        for (let y = Math.max(1, by); y < Math.min(height - 1, by + 8); y++) {
          for (let x = Math.max(1, bx); x < Math.min(width - 1, bx + 8); x++) {
            const center = y * width + x
            const lap = 4 * gray[center] - gray[center - 1] - gray[center + 1] - gray[center - width] - gray[center + width]
            total += lap * lap
            count += 1
          }
        }
        if (count) {
          blocks.push(total / count)
        }
      }
    }
    return {
      sharp: laplacian(gray, width, height),
      contrast,
      luma,
      focus: blocks.length ? Math.max(...blocks) : 0,
      topWarm: topN ? (topR - topB) / topN : 0,
      sky: topN && botN ? topL / topN - botL / botN : 0,
      topLuma: topN ? topL / topN : luma
    }
  }

  const start = () => {
    if (pending) {
      return status
    }
    pending = (async () => {
      cache = await readDisk()
      await waitDatabase()
      let total = 0
      let scored = 0
      await forEachCatalogEntry(context, entry => {
        if (entry.type === 'video' || String(entry.id || '').startsWith('quark:')) {
          return
        }
        total += 1
        if (cache[entry.id]?.sharp != null && cache[entry.id]?.contrast != null && cache[entry.id]?.focus != null) {
          scored += 1
        }
      })
      if (total && scored >= Math.floor(total * 0.98)) {
        status = { active: false, done: total, total, message: '' }
        return
      }
      const entries = await collectCatalogEntries(context, entry => entry.type !== 'video' && !String(entry.id || '').startsWith('quark:'))
      status = { active: true, done: 0, total: entries.length, message: '正在检查模糊照片' }
      const changed = {}
      for (const entry of entries) {
        if (!useful(cache[entry.id]) || cache[entry.id].sharp == null || cache[entry.id].contrast == null || cache[entry.id].focus == null) {
          const preview = previewFile(storageDir, entry)
          if (preview) {
            const exists = await fs.access(preview).then(() => true, () => false)
            if (exists) {
              try {
                const scoredFile = await scoreFile(preview)
                if (scoredFile?.sharp != null) {
                  cache[entry.id] = { ...(cache[entry.id] || {}), ...scoredFile }
                  changed[entry.id] = cache[entry.id]
                }
              } catch (err) {
                log.warn(err, `Quality scan skipped ${entry.id}`)
              }
            }
          }
        }
        status.done += 1
        if (status.done % 80 === 0) {
          await write(changed)
          Object.keys(changed).forEach(id => delete changed[id])
          status.message = `正在检查模糊照片 ${status.done} / ${status.total}`
        }
      }
      await write(changed)
      status = { active: false, done: status.total, total: status.total, message: '' }
    })().catch(err => {
      log.error(err, 'Quality scan failed')
      status = { ...status, active: false, message: '模糊检查没有完成' }
    }).finally(() => {
      pending = null
    })
    return status
  }

  return {
    read,
    write,
    start,
    status: () => {
      if (!loaded) {
        try {
          cache = parseQuality(readMap(ensureDb()))
          loaded = true
        } catch {
          // Keep the empty cache until the next successful read.
        }
      }
      let stamp = String(revision)
      try {
        const stat = fsSync.statSync(dbFile)
        stamp = `${stat.mtimeMs}:${stat.size}:${Object.keys(cache).length}`
      } catch {
        stamp = `${revision}:${Object.keys(cache).length}`
      }
      return { ...status, revision, cached: Object.keys(cache).length, stamp, blurMax: BLUR_MAX, blinkMin: BLINK_MIN, contrastMin: CONTRAST_MIN, lumaMin: LUMA_MIN, focusMin: FOCUS_MIN }
    }
  }
}
