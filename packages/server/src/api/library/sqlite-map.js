import fs from 'fs'
import { DatabaseSync } from 'node:sqlite'

const SQLITE_HEADER = 'SQLite format 3\0'

export const isSqliteFile = filename => {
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

export const openMapDb = filename => {
  const db = new DatabaseSync(filename)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      json TEXT NOT NULL
    );
  `)
  return db
}

export const mapCount = db => db.prepare('SELECT COUNT(*) AS c FROM items').get()?.c || 0

export const readMap = db => {
  const items = {}
  db.prepare('SELECT id, json FROM items').all().forEach(row => {
    try {
      items[row.id] = JSON.parse(row.json)
    } catch {
      // Skip broken rows and keep the rest of the index.
    }
  })
  return items
}

export const writeMapItems = (db, items) => {
  const upsert = db.prepare('INSERT INTO items(id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json')
  db.exec('BEGIN')
  try {
    Object.entries(items || {}).forEach(([id, value]) => {
      if (!id) {
        return
      }
      upsert.run(id, JSON.stringify(value ?? null))
    })
    db.exec('COMMIT')
  } catch (err) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // Ignore rollback errors after a failed write.
    }
    throw err
  }
}

export const replaceMap = (db, items) => {
  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM items')
    const insert = db.prepare('INSERT INTO items(id, json) VALUES (?, ?)')
    Object.entries(items || {}).forEach(([id, value]) => {
      if (!id) {
        return
      }
      insert.run(id, JSON.stringify(value ?? null))
    })
    db.exec('COMMIT')
  } catch (err) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // Ignore rollback errors after a failed write.
    }
    throw err
  }
}

export const migrateJsonMap = (jsonFile, dbFile, pickItems) => {
  const db = openMapDb(dbFile)
  if (mapCount(db) > 0) {
    return db
  }
  if (!fs.existsSync(jsonFile)) {
    return db
  }
  try {
    const raw = JSON.parse(fs.readFileSync(jsonFile, 'utf8'))
    const items = pickItems ? pickItems(raw) : raw
    if (items && typeof items === 'object' && !Array.isArray(items)) {
      writeMapItems(db, items)
    }
  } catch {
    // Keep an empty SQLite index if the old JSON file cannot be read.
  }
  return db
}
