import { execFile } from 'child_process'
import fs from 'fs/promises'
import path from 'path'

import { sourcesConfigDir, writeSourcesList } from '@home-gallery/common'
import { sendError } from '../error/index.js'

const sameDir = (left, right) => path.resolve(left) === path.resolve(right)

const persistSources = async config => {
  await writeSourcesList(sourcesConfigDir(config), config.sources || [])
}

const rememberSource = (config, dir) => {
  const configDir = path.dirname(config.database.file)
  let base = path.basename(dir)
  let index = path.join(configDir, `${base}.idx`)
  while ((config.sources || []).some(source => source.index === index && !sameDir(source.dir, dir))) {
    base = `${path.basename(dir)}-${Date.now().toString(36)}`
    index = path.join(configDir, `${base}.idx`)
  }
  const existing = (config.sources || []).find(source => sameDir(source.dir, dir))
  if (existing) {
    existing.downloadable = true
    return existing
  }
  const source = {
    dir,
    index,
    offline: false,
    downloadable: true,
    excludeIfPresent: '.galleryignore'
  }
  config.sources = [...(config.sources || []), source]
  return source
}

const MEDIA_EXT = new Set('jpg,jpeg,jpe,jfif,png,gif,webp,avif,heic,heif,tif,tiff,bmp,dng,cr2,cr3,nef,arw,orf,raf,rw2,mp4,mov,m4v,avi,mkv,webm'.split(','))
const mediaTotals = new Map()

const countMedia = async dir => {
  let count = 0
  const pending = [dir]
  while (pending.length) {
    const current = pending.pop()
    const entries = await fs.readdir(current, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.name.startsWith('.')) {
        continue
      }
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        pending.push(full)
      } else if (MEDIA_EXT.has(path.extname(entry.name).slice(1).toLowerCase())) {
        count++
      }
    }
  }
  return count
}

const ensureMediaTotal = dir => {
  if (!dir || mediaTotals.has(dir)) {
    return mediaTotals.get(dir)
  }
  mediaTotals.set(dir, null)
  countMedia(dir).then(total => mediaTotals.set(dir, total)).catch(() => mediaTotals.set(dir, null))
  return null
}

const readLogTail = async file => {
  const stat = await fs.stat(file).catch(() => null)
  if (!stat) {
    return ''
  }
  const length = Math.min(stat.size, 2 * 1024 * 1024)
  const handle = await fs.open(file, 'r')
  try {
    const buffer = Buffer.alloc(length)
    await handle.read(buffer, 0, length, stat.size - length)
    return buffer.toString('utf8')
  } finally {
    await handle.close()
  }
}

const importProgress = async (logFile, journal) => {
  const text = await readLogTail(logFile)
  const rows = text.split('\n').map(line => {
    if (!line.startsWith('{')) {
      return null
    }
    try {
      const data = JSON.parse(line)
      return { time: data.time, msg: data.msg || '' }
    } catch {
      return null
    }
  }).filter(Boolean)
  let start = 0
  rows.forEach((row, index) => {
    if (row.msg.startsWith('Run batch import:') || row.msg.startsWith('Import files from source dirs:')) {
      start = index
    }
  })
  const progress = {
    active: false,
    phase: 'idle',
    message: '',
    done: 0,
    total: 0,
    found: 0,
    file: '',
    dir: '',
    libraryTotal: null,
    overallDone: null,
    overallTotal: null
  }
  let previews = 0
  const fileOf = msg => {
    const match = msg.match(/[0-9a-f]{5,}:[^:\s]+:(.+?\.(?:jpe?g|png|gif|webp|heic|heif|tiff?|dng|cr2|cr3|nef|arw|orf|raf|rw2|mp4|mov|m4v|avi|mkv|webm))/i)
    return match ? match[1].split('/').pop() : ''
  }
  for (const row of rows.slice(start)) {
    const msg = row.msg
    let match
    const file = fileOf(msg)
    if (file) {
      progress.file = file
    }
    if ((match = msg.match(/^Run batch import: (.+)/))) {
      progress.phase = 'batch'
      progress.done = 0
      previews = 0
      progress.file = ''
      progress.message = match[1].includes('20 MB') ? '正在导入较小的照片' : match[1].includes('200 MB') ? '正在导入较大的文件' : '正在导入剩余的大文件'
    } else if ((match = msg.match(/^Read (\d+) files in (.+)/))) {
      progress.found = Number(match[1])
      progress.dir = match[2]
      if (progress.phase === 'idle' || progress.phase === 'batch') {
        progress.phase = 'scan'
        progress.message = `已扫描 ${progress.found} 个文件`
      }
    } else if (msg.startsWith('No changes found') || msg.startsWith('No file changes') || msg.startsWith('Created empty file index journal')) {
      progress.phase = 'idle'
      progress.message = '没有新文件'
    } else if ((match = msg.match(/^Calculating ids for (\d+) entries/))) {
      progress.phase = 'hash'
      progress.total = Number(match[1])
      progress.done = 0
      previews = 0
      progress.message = `正在识别 ${progress.total} 个新文件`
    } else if ((match = msg.match(/Index limit of (\d+) exceeded/))) {
      progress.total = Number(match[1])
      progress.phase = 'extract'
      progress.message = '后面还有更多文件，正在处理这一批'
    } else if ((match = msg.match(/^Processed (\d+) entries \(#/))) {
      progress.phase = 'extract'
      progress.done = Number(match[1])
    } else if (msg.startsWith('Created ') && msg.includes(' image previews from ')) {
      previews += 1
      progress.phase = 'extract'
    } else if ((match = msg.match(/Extract all meta data and calculated all preview files from (\d+) entries/))) {
      progress.phase = 'database'
      progress.done = Number(match[1])
      progress.total = Math.max(progress.total, progress.done)
      progress.message = `这一批 ${progress.done} 张已经处理完，正在写入图库`
    } else if ((match = msg.match(/Created database with (\d+) entries/))) {
      progress.phase = 'ready'
      progress.done = 0
      previews = 0
      progress.message = `图库已更新，目前 ${match[1]} 张，继续导入后面的文件`
    } else if (msg.includes('Continue with next chunk')) {
      progress.phase = 'chunk'
      progress.done = 0
      previews = 0
      progress.file = ''
      progress.message = '这一批可以浏览了，继续导入后面的文件'
    }
  }
  if (progress.phase === 'extract' || progress.phase === 'hash') {
    progress.done = Math.max(progress.done, previews)
    const file = progress.file ? ` · ${progress.file}` : ''
    progress.message = progress.total
      ? `正在导入 ${Math.min(progress.done, progress.total)} / ${progress.total}${file}`
      : `正在导入，已处理 ${progress.done} 张${file}`
  }
  progress.libraryTotal = progress.dir ? ensureMediaTotal(progress.dir) : null
  const noise = /^(?:\d{3} )?(?:GET|POST|PUT|DELETE|HEAD) /
  const latest = [...rows].reverse().find(row => row.msg && !noise.test(row.msg))
  const fresh = latest ? Date.now() - new Date(latest.time).getTime() < 20000 : false
  progress.active = progress.phase !== 'idle' && (journal || fresh)
  if (!progress.active) {
    progress.message = ''
  }
  return progress
}

export const chooseFolder = () => new Promise(resolve => {
  if (process.platform !== 'darwin') {
    resolve(null)
    return
  }
  execFile('osascript', ['-e', 'POSIX path of (choose folder with prompt "选择照片目录")'], { timeout: 120000 }, (err, stdout) => {
    if (err) {
      resolve(null)
      return
    }
    resolve(stdout.trim().replace(/\/$/, ''))
  })
})

const addSourceDir = async (context, dir) => {
  const resolved = path.resolve(dir)
  const stat = await fs.stat(resolved).catch(() => null)
  if (!stat || !stat.isDirectory()) {
    return { error: '这个路径不是文件夹', status: 400 }
  }
  const already = (context.config.sources || []).some(source => sameDir(source.dir, resolved))
  const source = rememberSource(context.config, resolved)
  await persistSources(context.config)
  if (context.restartImport) {
    context.restartImport()
  }
  return {
    dir: source.dir,
    already,
    importing: true
  }
}

export const registerSourceRoutes = (router, context) => {
  const { config } = context

  router.get('/api/library/status', async (_req, res) => {
    const configDir = path.dirname(config.events.file)
    const names = await fs.readdir(configDir).catch(() => [])
    const journal = names.some(name => name.endsWith('.journal'))
    const progress = await importProgress(path.join(configDir, 'gallery.log'), journal)
    let updated = null
    try {
      const stat = await fs.stat(config.database.file)
      updated = stat.mtime.toISOString()
    } catch {
      updated = null
    }
    const entries = context.database?.count?.() || context.database?.read?.()?.data?.length || 0
    if (progress.libraryTotal) {
      const extra = progress.phase === 'extract' || progress.phase === 'hash' ? progress.done : 0
      progress.overallDone = entries + extra
      progress.overallTotal = progress.libraryTotal
      if (progress.active) {
        progress.message = `${progress.message} · 文件夹大约 ${progress.libraryTotal} 张`
      }
    }
    res.json({
      entries,
      importing: progress.active,
      progress,
      updated,
      sources: (config.sources || []).map(source => ({
        dir: source.dir,
        index: path.basename(source.index || '').replace(/\.[^.]+$/, ''),
        offline: !!source.offline
      })),
      watching: Boolean(config.server?.watchSources !== false && context.importChild && context.importChild.exitCode == null)
    })
  })

  router.post('/api/library/folders/pick', async (_req, res) => {
    const dir = await chooseFolder()
    if (!dir) {
      return res.json({ cancelled: true })
    }
    res.json({ dir })
  })

  router.post('/api/library/sources/pick', async (_req, res) => {
    const dir = await chooseFolder()
    if (!dir) {
      return res.json({ cancelled: true })
    }
    const result = await addSourceDir(context, dir)
    if (result.error) {
      return sendError(res, result.status || 400, result.error)
    }
    res.json(result)
  })

  router.post('/api/library/sources', async (req, res) => {
    const dir = req.body?.dir
    if (!dir || typeof dir !== 'string') {
      return sendError(res, 400, 'dir is required')
    }
    const result = await addSourceDir(context, dir)
    if (result.error) {
      return sendError(res, result.status || 400, result.error)
    }
    res.json(result)
  })

  router.post('/api/library/folders/remove', async (req, res) => {
    const dir = req.body?.dir
    if (!dir || typeof dir !== 'string') {
      return sendError(res, 400, 'dir is required')
    }
    const resolved = path.resolve(dir)
    const sources = config.sources || []
    const source = sources.find(item => sameDir(item.dir, resolved))
      || sources.find(item => resolved.startsWith(path.resolve(item.dir) + path.sep))
    if (!source) {
      return sendError(res, 404, '这个文件夹不在图库里')
    }
    if (sameDir(source.dir, resolved)) {
      config.sources = sources.filter(item => !sameDir(item.dir, source.dir))
    } else {
      const relative = path.relative(path.resolve(source.dir), resolved).split(path.sep).join('/')
      const patterns = [`${relative}/**`]
      source.excludes = [...new Set([...(source.excludes || []), ...patterns])]
    }
    await persistSources(config)
    if (context.restartImport) {
      context.restartImport()
    }
    res.json({ ok: true })
  })

  router.delete('/api/library/sources', async (req, res) => {
    const dir = req.body?.dir
    if (!dir || typeof dir !== 'string') {
      return sendError(res, 400, 'dir is required')
    }
    const resolved = path.resolve(dir)
    config.sources = (config.sources || []).filter(source => !sameDir(source.dir, resolved))
    await persistSources(config)
    if (context.restartImport) {
      context.restartImport()
    }
    res.json({ ok: true })
  })
}
