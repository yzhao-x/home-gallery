import { Writable } from 'stream'

import { through } from '@home-gallery/stream'
import Logger from '@home-gallery/logger'

import { getDatabaseFileType } from './migrate.js'
import { writeSqliteDatabase } from './sqlite.js'

const log = Logger('database.writeStream')

/**
 * @param {string} filename
 * @param {Date} [created]
 * @returns {Promise<Writable>}
 */
export const createWriteStream = async (filename, created = new Date()) => {
  const entries = []
  return new Writable({
    objectMode: true,
    write(entry, _enc, cb) {
      entries.push(entry)
      cb()
    },
    final(cb) {
      try {
        writeSqliteDatabase(filename, {
          type: getDatabaseFileType().toString(),
          created: created.toISOString(),
          data: entries
        })
        log.debug(`Database written to ${filename}`)
        cb()
      } catch (err) {
        cb(err)
      }
    }
  })
}

/**
 * @param {Date} created
 * @returns {Transform}
 */
export const createStringifyEntry = (databaseFileType, created = new Date()) => {
  let isFirstEntry = true

  const headerJson = JSON.stringify({
    type: databaseFileType.toString(),
    created: created.toISOString(),
    data: []
  })

  return through(function(entry, enc, cb) {
    let data = ''
    if (isFirstEntry) {
      data += headerJson.substring(0, headerJson.length - 2)
      isFirstEntry = false
    } else {
      data += ','
    }

    data += JSON.stringify(entry)
    cb(null, data)
  }, function(cb) {
    const data = isFirstEntry ? headerJson : "]}"
    cb(null, data)
  })
}
