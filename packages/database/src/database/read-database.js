import { readJsonGzip } from '@home-gallery/common';

import { migrate, getDatabaseFileType } from './migrate.js'
import { isSqliteFile, readSqliteDatabase } from './sqlite.js'

const finish = (database, cb) => {
  migrate(database).then(database => cb(null, database), cb)
}

export function readDatabase(filename, cb) {
  if (isSqliteFile(filename)) {
    try {
      finish(readSqliteDatabase(filename), cb)
    } catch (err) {
      cb(err)
    }
    return
  }
  readJsonGzip(filename, (err, database) => {
    if (err) {
      return cb(err);
    }
    finish(database, cb)
  });
}

export const initDatabase = (entries) => {
  const databaseFileType = getDatabaseFileType()
  return {
    type: databaseFileType.toString(),
    created: new Date().toISOString(),
    data: entries
  }
}

export const readOrCreateDatabase = (filename, cb) => {
  readDatabase(filename, (err, database) => {
    if (err && err.code == 'ENOENT') {
      cb(null, initDatabase([]))
    } else {
      cb(err, database)
    }
  })
}
