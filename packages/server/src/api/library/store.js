import fs from 'fs/promises'
import fsSync from 'fs'
import path from 'path'
import { DatabaseSync } from 'node:sqlite'

import { writeJsonAtomic } from './json-file.js'

export const emptyLibrary = () => ({
  people: [],
  faces: [],
  albums: [],
  favorites: [],
  captions: {},
  locations: {},
  dates: {},
  tags: {},
  rotations: {},
  removedFiles: [],
  hiddenFolders: [],
  hiddenPhotos: [],
  ratings: {},
  trash: [],
  smartAlbums: []
})

export const libraryFile = config => path.join(path.dirname(config.events.file), 'library.json')

const libraryDbFile = file => path.join(path.dirname(file), 'library.db')

const SQLITE_HEADER = 'SQLite format 3\0'

const isSqliteFile = filename => {
  try {
    const fd = fsSync.openSync(filename, 'r')
    const buf = Buffer.alloc(16)
    fsSync.readSync(fd, buf, 0, 16, 0)
    fsSync.closeSync(fd)
    return buf.toString('utf8') === SQLITE_HEADER
  } catch {
    return false
  }
}

const openLibraryDb = filename => {
  const db = new DatabaseSync(filename)
  db.exec(`
    PRAGMA journal_mode = DELETE;
    CREATE TABLE IF NOT EXISTS library (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      json TEXT NOT NULL,
      updated TEXT NOT NULL
    )
  `)
  return db
}

export const backupLibrary = async file => {
  const jsonExists = await fs.access(file).then(() => true, () => false)
  if (jsonExists) {
    await fs.copyFile(file, `${file}.bak`)
  }
  const dbFile = libraryDbFile(file)
  if (isSqliteFile(dbFile)) {
    await fs.copyFile(dbFile, `${dbFile}.bak`)
  }
  const day = new Date().toISOString().slice(0, 10)
  const daily = path.join(path.dirname(file), `library-${day}.json`)
  const dailyExists = await fs.access(daily).then(() => true, () => false)
  if (!dailyExists && jsonExists) {
    await fs.copyFile(file, daily)
  }
  const names = (await fs.readdir(path.dirname(file))).filter(name => /^library-\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort()
  const extra = names.slice(0, Math.max(0, names.length - 7))
  await Promise.all(extra.map(name => fs.unlink(path.join(path.dirname(file), name)).catch(() => {})))
}

const readJsonLibrary = async file => {
  const raw = await fs.readFile(file, 'utf8').catch(err => {
    if (err.code === 'ENOENT') {
      return null
    }
    throw err
  })
  if (!raw) {
    return emptyLibrary()
  }
  const data = JSON.parse(raw)
  return { ...emptyLibrary(), ...data }
}

const readSqliteLibrary = file => {
  const dbFile = libraryDbFile(file)
  const db = openLibraryDb(dbFile)
  try {
    const row = db.prepare('SELECT json FROM library WHERE id = 1').get()
    if (!row?.json) {
      return null
    }
    return { ...emptyLibrary(), ...JSON.parse(row.json) }
  } finally {
    db.close()
  }
}

const writeSqliteLibrary = (file, data) => {
  const dbFile = libraryDbFile(file)
  const tmp = `${dbFile}.tmp`
  if (fsSync.existsSync(tmp)) {
    fsSync.unlinkSync(tmp)
  }
  const db = openLibraryDb(tmp)
  try {
    db.prepare('INSERT INTO library(id, json, updated) VALUES (1, ?, ?)').run(JSON.stringify(data), new Date().toISOString())
  } finally {
    db.close()
  }
  fsSync.renameSync(tmp, dbFile)
}

export const readLibrary = async file => {
  const dbFile = libraryDbFile(file)
  if (isSqliteFile(dbFile)) {
    const data = readSqliteLibrary(file)
    if (data) {
      return data
    }
  }
  const data = await readJsonLibrary(file)
  writeSqliteLibrary(file, data)
  return data
}

export const writeLibrary = async (file, data) => {
  await backupLibrary(file)
  writeSqliteLibrary(file, data)
  await writeJsonAtomic(file, data)
}
