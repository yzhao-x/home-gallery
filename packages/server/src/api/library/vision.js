import { execFile, spawn } from 'child_process'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import { promisify } from 'util'

import Logger from '@home-gallery/logger'
import { collectCatalogEntries, forEachCatalogEntry } from './catalog-entries.js'
import { migrateJsonMap, readMap, writeMapItems } from './sqlite-map.js'

const log = Logger('server.api.library.vision')
const execFileAsync = promisify(execFile)
const here = path.dirname(fileURLToPath(import.meta.url))

const previewPath = (storageDir, entry) => {
  const preview = (entry.previews || []).find(item => item.includes('image-preview-320'))
    || (entry.previews || []).find(item => item.includes('image-preview-128'))
    || (entry.previews || []).find(item => item.includes('image-preview'))
  return preview ? path.join(storageDir, preview) : ''
}

const isScreenshot = entry => {
  const text = (entry.files || []).map(file => file.filename || '').join(' ').toLowerCase()
  if (!text) {
    return false
  }
  if (/(^|\/)screenshots?\//.test(text) || /screenshot|screen[ _-]?shot|截屏|截图|screencapture|wp_ss_/.test(text)) {
    return true
  }
  const png = (entry.files || []).some(file => /\.png$/i.test(file.filename || ''))
  const make = String(entry.make || '').toLowerCase()
  const wechat = /weixin|wechat|mmexport/.test(text)
  return png && !wechat && (!make || make === 'unknown') && entry.type !== 'video'
}

export function createVisionService(context) {
  const configDir = path.dirname(context.config.events.file)
  const file = path.join(configDir, 'vision.json')
  const dbFile = path.join(configDir, 'vision.db')
  const toolSrc = path.join(here, 'vision.swift')
  const toolBin = path.join(configDir, 'vision-tool')
  const storageDir = context.config.storage?.dir
  const status = { active: false, done: 0, total: 0, message: '' }
  let cache = { items: {} }
  let db = null
  let loaded = false
  let running = false
  let child = null

  const ensureDb = () => {
    if (!db) {
      db = migrateJsonMap(file, dbFile, raw => raw?.items && typeof raw.items === 'object' ? raw.items : raw)
    }
    return db
  }

  const readCache = async () => {
    if (loaded) {
      return cache
    }
    cache = { items: readMap(ensureDb()) }
    loaded = true
    return cache
  }

  const writeCache = async (changed) => {
    const items = changed && typeof changed === 'object' ? changed : cache.items
    writeMapItems(ensureDb(), items)
  }

  const ensureTool = async () => {
    const srcStat = await fs.stat(toolSrc).catch(() => null)
    const binStat = await fs.stat(toolBin).catch(() => null)
    if (binStat && srcStat && binStat.mtimeMs >= srcStat.mtimeMs) {
      return toolBin
    }
    await execFileAsync('swiftc', ['-O', toolSrc, '-o', toolBin], { timeout: 120000 })
    return toolBin
  }

  const startTool = async () => {
    const bin = await ensureTool()
    const proc = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'] })
    let buffer = ''
    const pending = []
    proc.stdout.on('data', chunk => {
      buffer += chunk.toString('utf8')
      let index
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        const next = pending.shift()
        if (next) {
          next(line)
        }
      }
    })
    proc.on('exit', () => {
      while (pending.length) {
        pending.shift()('')
      }
      if (child === proc) {
        child = null
      }
    })
    const ask = (imagePath, ocr) => new Promise(resolve => {
      pending.push(line => {
        try {
          resolve(line ? JSON.parse(line) : { error: 'empty' })
        } catch {
          resolve({ error: 'parse' })
        }
      })
      proc.stdin.write(`${imagePath}\t${ocr ? 'ocr' : 'scene'}\n`)
    })
    return { proc, ask }
  }

  const quarkThumb = async entry => {
    const fid = String(entry.id || '').startsWith('quark:') ? entry.id.slice(6) : ''
    if (!fid) {
      return ''
    }
    const dir = path.join(os.tmpdir(), 'home-gallery-vision')
    await fs.mkdir(dir, { recursive: true })
    const dest = path.join(dir, `${fid}.jpg`)
    const exists = await fs.stat(dest).catch(() => null)
    if (exists) {
      return dest
    }
    try {
      const response = await fetch(`http://127.0.0.1:${context.config.server?.port || 3000}/api/library/quark/thumb/${encodeURIComponent(fid)}`)
      if (!response.ok) {
        return ''
      }
      await fs.writeFile(dest, Buffer.from(await response.arrayBuffer()))
      return dest
    } catch {
      return ''
    }
  }

  const imagePathOf = async entry => {
    if (String(entry.id || '').startsWith('quark:')) {
      return quarkThumb(entry)
    }
    const preview = previewPath(storageDir, entry)
    if (preview && await fs.stat(preview).catch(() => null)) {
      return preview
    }
    return ''
  }

  const fill = async () => {
    if (running) {
      return status
    }
    running = true
    status.active = true
    try {
      await readCache()
      let catalogReady = false
      for (let i = 0; i < 40 && !catalogReady; i++) {
        let seen = 0
        await forEachCatalogEntry(context, () => {
          seen += 1
        })
        catalogReady = seen > 0
        if (!catalogReady) {
          await new Promise(resolve => setTimeout(resolve, 500))
        }
      }
      const pending = []
      await forEachCatalogEntry(context, entry => {
        if (entry.type !== 'image' && entry.type !== 'rawImage') {
          return
        }
        const item = cache.items[entry.id]
        if (!item || (isScreenshot(entry) && item.text == null)) {
          pending.push(entry)
        }
      })
      pending.sort((left, right) => Number(isScreenshot(right)) - Number(isScreenshot(left)))
      status.total = pending.length
      status.done = 0
      status.message = pending.length ? '正在识别画面和截图文字' : '画面识别已完成'
      if (!pending.length) {
        return status
      }
      const tool = await startTool()
      child = tool.proc
      for (const entry of pending) {
        const imagePath = await imagePathOf(entry)
        if (!imagePath) {
          cache.items[entry.id] = { scenes: [], text: isScreenshot(entry) ? '' : undefined }
        } else {
          const result = await tool.ask(imagePath, isScreenshot(entry))
          const scenes = (result.scenes || []).map(item => item.id).filter(Boolean)
          cache.items[entry.id] = {
            scenes,
            text: isScreenshot(entry) ? String(result.text || '') : (cache.items[entry.id]?.text)
          }
        }
        status.done += 1
        status.message = `正在识别画面 ${status.done}/${status.total}`
        if (status.done % 25 === 0) {
          await writeCache()
        }
      }
      await writeCache()
      tool.proc.stdin.end()
      status.message = '画面识别已完成'
    } catch (err) {
      log.error(err, 'Failed to index vision features')
      status.message = '画面识别没有完成'
    } finally {
      status.active = false
      running = false
      child = null
    }
    return status
  }

  return {
    async read() {
      const data = await readCache()
      return data.items || {}
    },
    status() {
      if (!loaded) {
        try {
          cache = { items: readMap(ensureDb()) }
          loaded = true
        } catch {
          // Keep the empty cache until the next successful read.
        }
      }
      return { ...status, cached: Object.keys(cache.items || {}).length }
    },
    start() {
      fill().catch(err => log.error(err, 'Failed to start vision index'))
      return status
    }
  }
}
