import fs from 'fs'
import { promisify } from 'util'
import { DatabaseSync } from 'node:sqlite'

import Logger from '@home-gallery/logger'
import { readJsonGzip } from '@home-gallery/common'
import { getDatabaseFileType, migrate } from './migrate.js'

const log = Logger('database.sqlite')

const SQLITE_HEADER = 'SQLite format 3\0'

export const isSqliteFile = (filename) => {
  try {
    const fd = fs.openSync(filename, 'r')
    const buf = Buffer.alloc(16)
    fs.readSync(fd, buf, 0, 16, 0)
    fs.closeSync(fd)
    return buf.toString('utf8') === SQLITE_HEADER
  } catch {
    return false
  }
}

const initDatabase = (entries, created = new Date().toISOString()) => ({
  type: getDatabaseFileType().toString(),
  created,
  data: entries
})

export const readSqliteDatabase = (filename) => {
  const db = new DatabaseSync(filename, { readOnly: true })
  try {
    const metaRows = db.prepare('SELECT key, value FROM meta').all()
    const meta = Object.fromEntries(metaRows.map(row => [row.key, row.value]))
    const data = db.prepare('SELECT json FROM entries ORDER BY ord ASC').all().map(row => JSON.parse(row.json))
    return {
      type: meta.type || getDatabaseFileType().toString(),
      created: meta.created || new Date().toISOString(),
      data
    }
  } finally {
    db.close()
  }
}

export const writeSqliteDatabase = (filename, database) => {
  const tmp = `${filename}.tmp`
  if (fs.existsSync(tmp)) {
    fs.unlinkSync(tmp)
  }
  const db = new DatabaseSync(tmp)
  try {
    db.exec(`
      PRAGMA journal_mode = DELETE;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE entries (
        ord INTEGER PRIMARY KEY,
        id TEXT NOT NULL,
        date TEXT,
        type TEXT,
        hash TEXT,
        json TEXT NOT NULL
      );
      CREATE INDEX entries_id_idx ON entries(id);
      CREATE INDEX entries_date_idx ON entries(date);
    `)
    const insertMeta = db.prepare('INSERT INTO meta(key, value) VALUES (?, ?)')
    const insertEntry = db.prepare('INSERT INTO entries(ord, id, date, type, hash, json) VALUES (?, ?, ?, ?, ?, ?)')
    db.exec('BEGIN')
    insertMeta.run('type', database.type || getDatabaseFileType().toString())
    insertMeta.run('created', database.created || new Date().toISOString())
    database.data.forEach((entry, index) => {
      insertEntry.run(
        index,
        entry.id || `missing-${index}`,
        entry.date || null,
        entry.type || null,
        entry.hash || null,
        JSON.stringify(entry)
      )
    })
    db.exec('COMMIT')
  } catch (err) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // Ignore rollback errors after a failed write.
    }
    db.close()
    if (fs.existsSync(tmp)) {
      fs.unlinkSync(tmp)
    }
    throw err
  }
  db.close()
  fs.renameSync(tmp, filename)
  return database
}

export const writeSqliteEntries = (filename, entries, created) => {
  return writeSqliteDatabase(filename, initDatabase(entries, created))
}

let sqliteReader = null
let sqliteReaderFile = ''
let sqliteReaderMtime = 0

const fileMtime = (filename) => {
  try {
    return fs.statSync(filename).mtimeMs
  } catch {
    return 0
  }
}

export const closeSqliteReader = () => {
  if (!sqliteReader) {
    return
  }
  try {
    sqliteReader.close()
  } catch {
    // Ignore close errors after the catalog file was replaced.
  }
  sqliteReader = null
  sqliteReaderFile = ''
  sqliteReaderMtime = 0
}

export const openSqliteReader = (filename) => {
  const mtime = fileMtime(filename)
  if (sqliteReader && sqliteReaderFile === filename && sqliteReaderMtime === mtime) {
    return sqliteReader
  }
  closeSqliteReader()
  sqliteReader = new DatabaseSync(filename, { readOnly: true })
  sqliteReaderFile = filename
  sqliteReaderMtime = mtime
  return sqliteReader
}

export const readSqliteMeta = (filename) => {
  const db = openSqliteReader(filename)
  const metaRows = db.prepare('SELECT key, value FROM meta').all()
  const meta = Object.fromEntries(metaRows.map(row => [row.key, row.value]))
  const count = db.prepare('SELECT COUNT(*) AS c FROM entries').get()?.c || 0
  return {
    type: meta.type || getDatabaseFileType().toString(),
    created: meta.created || '',
    count
  }
}

export const readSqlitePage = (filename, offset = 0, limit = 1000) => {
  const db = openSqliteReader(filename)
  const rows = db.prepare('SELECT json FROM entries ORDER BY ord ASC LIMIT ? OFFSET ?').all(limit, offset)
  return rows.map(row => JSON.parse(row.json))
}

export const readSqliteAll = (filename) => {
  const meta = readSqliteMeta(filename)
  const data = []
  for (let offset = 0; offset < meta.count; offset += 2000) {
    data.push(...readSqlitePage(filename, offset, 2000))
  }
  return {
    type: meta.type,
    created: meta.created,
    data
  }
}

export const forEachSqlitePage = (filename, pageSize, fn) => {
  const size = Math.max(1, pageSize || 1000)
  let offset = 0
  while (true) {
    const page = readSqlitePage(filename, offset, size)
    if (!page.length) {
      break
    }
    fn(page, offset)
    offset += page.length
    if (page.length < size) {
      break
    }
  }
}

const readGzipDatabase = promisify(readJsonGzip)

export const ensureSqliteDatabase = async (filename) => {
  const exists = fs.existsSync(filename)
  if (!exists || isSqliteFile(filename)) {
    return false
  }
  const raw = await readGzipDatabase(filename)
  const database = await migrate(raw)
  const backup = `${filename}.gzip.bak`
  if (!fs.existsSync(backup)) {
    fs.copyFileSync(filename, backup)
  }
  writeSqliteDatabase(filename, database)
  log.info(`Migrated gzip database ${filename} to SQLite with ${database.data.length} entries`)
  return true
}
