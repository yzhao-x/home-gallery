import fs from 'fs/promises'
import path from 'path'

import Logger from '@home-gallery/logger'
import { writeJsonAtomic, readJson } from './json-file.js'

const log = Logger('server.api.library.cache')

const DEFAULT_LIMIT = 6 * 1024 * 1024 * 1024
const STATS_TTL_MS = 60 * 1000

let memoryStats = null
let refreshPromise = null

const walkFiles = async (dir, files = []) => {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await walkFiles(full, files)
    } else if (entry.isFile()) {
      const stat = await fs.stat(full).catch(() => null)
      if (stat) {
        files.push({ path: full, size: stat.size, mtime: stat.mtimeMs })
      }
    }
  }
  return files
}

const statsFileOf = (storageDir) => path.join(path.dirname(storageDir), 'cache-stats.json')

const scanStats = async (storageDir) => {
  const files = await walkFiles(storageDir)
  const stats = {
    files: files.length,
    bytes: files.reduce((sum, file) => sum + file.size, 0),
    at: Date.now()
  }
  memoryStats = stats
  await writeJsonAtomic(statsFileOf(storageDir), stats, false).catch(() => {})
  return stats
}

const refreshStats = (storageDir) => {
  if (!refreshPromise) {
    refreshPromise = scanStats(storageDir).finally(() => {
      refreshPromise = null
    })
  }
  return refreshPromise
}

export const storageStats = async (storageDir) => {
  if (memoryStats && Date.now() - memoryStats.at < STATS_TTL_MS) {
    return { files: memoryStats.files, bytes: memoryStats.bytes }
  }
  if (memoryStats) {
    refreshStats(storageDir).catch(err => log.warn(err, 'Failed to refresh preview cache stats'))
    return { files: memoryStats.files, bytes: memoryStats.bytes }
  }
  const disk = await readJson(statsFileOf(storageDir), null).catch(() => null)
  if (disk && Number.isFinite(disk.files) && Number.isFinite(disk.bytes)) {
    memoryStats = { files: disk.files, bytes: disk.bytes, at: Number(disk.at) || 0 }
    refreshStats(storageDir).catch(err => log.warn(err, 'Failed to refresh preview cache stats'))
    return { files: memoryStats.files, bytes: memoryStats.bytes }
  }
  const stats = await scanStats(storageDir)
  return { files: stats.files, bytes: stats.bytes }
}

export const trimStorage = async (storageDir, limit = DEFAULT_LIMIT) => {
  if (refreshPromise) {
    await refreshPromise.catch(() => {})
  }
  if (memoryStats && memoryStats.bytes <= limit) {
    return { bytes: memoryStats.bytes, removed: 0, limit }
  }
  const files = await walkFiles(storageDir)
  let bytes = files.reduce((sum, file) => sum + file.size, 0)
  if (bytes <= limit) {
    memoryStats = { files: files.length, bytes, at: Date.now() }
    await writeJsonAtomic(statsFileOf(storageDir), memoryStats, false).catch(() => {})
    return { bytes, removed: 0, limit }
  }
  const previewRank = (filename) => {
    const name = path.basename(filename)
    if (/image-preview-128\./.test(name)) {
      return 0
    }
    if (/image-preview-320\./.test(name)) {
      return 1
    }
    if (/image-preview-800\./.test(name)) {
      return 3
    }
    if (/image-preview-1920\.|video-preview/.test(name)) {
      return 4
    }
    return 2
  }
  files.sort((a, b) => previewRank(b.path) - previewRank(a.path) || a.mtime - b.mtime)
  let removed = 0
  for (const file of files) {
    if (bytes <= limit) {
      break
    }
    await fs.unlink(file.path).catch(() => {})
    bytes -= file.size
    removed += 1
  }
  memoryStats = { files: files.length - removed, bytes, at: Date.now() }
  await writeJsonAtomic(statsFileOf(storageDir), memoryStats, false).catch(() => {})
  log.info(`Trimmed preview cache, removed ${removed} files`)
  return { bytes, removed, limit }
}

export const trimStorageNearLimit = async (storageDir, limit = DEFAULT_LIMIT) => {
  const stats = await storageStats(storageDir)
  if (stats.bytes < limit * 0.8) {
    return { bytes: stats.bytes, removed: 0, limit, auto: false }
  }
  const result = await trimStorage(storageDir, Math.floor(limit * 0.75))
  return { ...result, auto: result.removed > 0 }
}
