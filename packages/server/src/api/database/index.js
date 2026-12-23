import fs from 'fs'
import path from 'path'
import Logger from '@home-gallery/logger'

import { debounce } from '@home-gallery/common'
import { applyEvents } from './events-facade.js'
import { waitReadWatch } from './read-database.js';
import { cache } from './cache-middleware.js';
import { sanitizeInt } from './sanitize.js';
import { sendError } from '../error/index.js'
import { createQueryContext } from './queryContext.js'
import { closeSqliteReader, ensureSqliteDatabase, isSqliteFile, readSqliteAll, readSqliteMeta, readSqlitePage } from '@home-gallery/database'

const log = Logger('server.api.database');

/**
 * @param {import('../../types.js').TServerContext} context
 */
export async function databaseApi(context) {
  const { config, eventbus, router, events: { read: getEvents }, executeQuery } = context
  const databaseFilename = config.database.file
  let database = false;
  const databaseCache = cache(30);
  let entryCache = {};
  let sqliteReady = isSqliteFile(databaseFilename);
  let memoryLoad = null

  const readEvents = () => new Promise((resolve, reject) => {
    getEvents((err, events) => {
      if (err && err.code === 'ENOENT') {
        resolve({ data: [] })
        return
      }
      if (err) {
        reject(err)
        return
      }
      resolve(events || { data: [] })
    })
  })

  const applyCatalogEvents = async (catalog) => {
    const events = await readEvents()
    applyEvents(catalog, events.data || [])
    return catalog
  }

  const readSqliteCatalog = async () => {
    const catalog = readSqliteAll(databaseFilename)
    return applyCatalogEvents(catalog)
  }

  const sendSqlitePage = async (req, res) => {
    const meta = readSqliteMeta(databaseFilename)
    const offset = sanitizeInt(req.query.offset, 0, meta.count, 0)
    const limit = sanitizeInt(req.query.limit, Math.min(10, meta.count || 10), meta.count || 10, meta.count || 10)
    const page = {
      type: meta.type,
      created: meta.created,
      data: readSqlitePage(databaseFilename, offset, limit)
    }
    await applyCatalogEvents(page)
    res.send({ type: page.type, created: page.created, limit, offset, data: page.data })
  }

  /**
   * @param {object} database
   * @param {string} [term]
   * @param {object} [req]
   * @returns {Promise<object>}
   */
  const filterDatabase = async (database, term = '', req = {}) => {
    /** @type {import('@home-gallery/types').TQueryContext} */
    const queryContext = createQueryContext(context, req)
    const data = await executeQuery(database.data, term, queryContext)
    log.trace({ast: queryContext.ast, queryAst: queryContext.queryAst}, `Queried database with ${queryContext.stringifiedQueryAst}`)
    return {...database, data}
  }

  const ensureMemoryDatabase = async () => {
    if (database?.data?.length) {
      return database
    }
    if (!sqliteReady && !isSqliteFile(databaseFilename)) {
      return database
    }
    sqliteReady = true
    if (!memoryLoad) {
      memoryLoad = readSqliteCatalog()
        .then(catalog => {
          database = catalog
          return catalog
        })
        .finally(() => {
          memoryLoad = null
        })
    }
    return memoryLoad
  }

  function send(req, res) {
    const paged = Boolean(req.query?.offset || req.query?.limit)
    if (paged && !req.query?.q && sqliteReady) {
      sendSqlitePage(req, res).catch(err => {
        log.error(err, `Failed to read SQLite database page: ${err}`)
        sendError(res, 500, '没有读到图库目录')
      })
      return
    }
    if (sqliteReady && !req.query?.q) {
      readSqliteCatalog()
        .then(catalog => res.send(catalog))
        .catch(err => {
          log.error(err, `Failed to read SQLite catalog: ${err}`)
          sendError(res, 500, '没有读到图库目录')
        })
      return
    }
    ensureMemoryDatabase()
      .then(loaded => {
        if (!loaded) {
          log.info(`Database file is not loaded yet.`);
          return sendError(res, 404, 'Database file is not loaded yet.')
        }
        sendMemory(req, res, loaded)
      })
      .catch(err => {
        log.error(err, `Failed to load database for query: ${err}`)
        sendError(res, 500, '没有读到图库目录')
      })
  }

  function sendMemory(req, res, loaded = database) {
    filterDatabase(loaded, req.query?.q || '', req)
      .then(filtered => {
        if (!req.query?.offset && !req.query?.limit) {
          return res.send(filtered)
        }
        const length = filtered.data.length;
        const offset = sanitizeInt(req.query.offset, 0, length, 0);
        const limit = sanitizeInt(req.query.limit, Math.min(10, length), length, length);
        const data = filtered.data.slice(offset, offset + limit);
        res.send({type: filtered.type, limit, offset, ...filtered, data });
      })
      .catch(err => {
        log.error(err, `Failed to filter database with query '${req.query?.q}': ${err}`)
        return sendError(res, 400, `Failed to filter database with query '${req.query?.q}': ${err}`)
      })
  }

  const clearCaches = () => {
    databaseCache.clear();
    entryCache = {};
    log.trace(`Cleared caches`);
  }

  eventbus.on('userAction', event => {
    if (database?.data?.length) {
      const changedEntries = applyEvents(database, [event])
      if (!changedEntries.length) {
        log.debug(`Event did not change current database`);
        return
      }
      log.debug(`Applied user action event to ${changedEntries.length} database entries`);
      clearCaches()
      eventbus.emit('database', {
        action: 'updateEntries',
        entries: changedEntries
      })
      return
    }
    clearCaches()
  })

  const watchSqliteCatalog = () => {
    const onChange = debounce(() => {
      closeSqliteReader()
      sqliteReady = isSqliteFile(databaseFilename)
      database = false
      memoryLoad = null
      clearCaches()
      if (sqliteReady) {
        const meta = readSqliteMeta(databaseFilename)
        log.info(`SQLite catalog changed, ${meta.count} entries`)
      }
      eventbus.emit('server', {
        action: 'databaseReloaded'
      })
    }, 1000)
    const watcher = fs.watch(path.dirname(databaseFilename), (_, name) => {
      if (name == path.basename(databaseFilename)) {
        onChange()
      }
    })
    process.once('SIGINT', () => watcher.close())
  }

  ensureSqliteDatabase(databaseFilename).then(() => {
    sqliteReady = isSqliteFile(databaseFilename)
    if (sqliteReady) {
      const meta = readSqliteMeta(databaseFilename)
      log.info(`SQLite catalog ready with ${meta.count} entries`)
      watchSqliteCatalog()
    }
  }).catch(err => {
    log.warn(err, `Could not prepare SQLite catalog ${databaseFilename}`)
  })

  router.get('/api/database/meta', async (_req, res) => {
    try {
      if (sqliteReady || isSqliteFile(databaseFilename)) {
        sqliteReady = true
        return res.json(readSqliteMeta(databaseFilename))
      }
      if (database?.data) {
        return res.json({ type: database.type, created: database.created, count: database.data.length })
      }
      return sendError(res, 404, 'Database file is not loaded yet.')
    } catch (err) {
      log.error(err, 'Failed to read database meta')
      return sendError(res, 500, '没有读到图库目录信息')
    }
  })

  if (!sqliteReady) {
    waitReadWatch(databaseFilename, getEvents, (err, newDatabase) => {
      if (err) {
        log.error(err, `Could not read database file ${databaseFilename}: ${err}`)
        return
      }
      clearCaches()
      filterDatabase(newDatabase, '', {})
        .then(filteredDatabase => {
          if (filteredDatabase.data.length != newDatabase.data.length) {
            log.info(`New database entries are filtered from ${newDatabase.data.length} to ${filteredDatabase.data.length} entries`)
          }
          database = filteredDatabase;
          eventbus.emit('server', {
            action: 'databaseReloaded'
          })
        })
    })
  }

  context.database = {
    async getFirstEntries(count, req) {
      if (sqliteReady || isSqliteFile(databaseFilename)) {
        sqliteReady = true
        const page = {
          type: readSqliteMeta(databaseFilename).type,
          created: readSqliteMeta(databaseFilename).created,
          data: readSqlitePage(databaseFilename, 0, count)
        }
        await applyCatalogEvents(page)
        return page.data
      }
      const key = `firstEntries:${req.username || ''}:${count}` + Date.now();
      if (!database?.data?.length) {
        return []
      } else if (entryCache[key]?.length) {
        return entryCache[key]
      }

      return filterDatabase(database, '', req)
        .then(filteredDatabase => {
          entryCache[key] = filteredDatabase.data.slice(0, count);
          return entryCache[key]
        })
        .catch(err => {
          log.warn(err, `Failed to query database for first entries. Return empty list`)
          return []
        })
    },
    read() {
      if (database?.data?.length) {
        return database
      }
      if (sqliteReady || isSqliteFile(databaseFilename)) {
        sqliteReady = true
        const meta = readSqliteMeta(databaseFilename)
        return { type: meta.type, created: meta.created, data: [], count: meta.count }
      }
      return database
    },
    count() {
      if (sqliteReady || isSqliteFile(databaseFilename)) {
        return readSqliteMeta(databaseFilename).count || 0
      }
      return database?.data?.length || 0
    },
    filterDatabase(term, req) {
      return ensureMemoryDatabase().then(loaded => filterDatabase(loaded || { data: [] }, term, req))
    },
  }

  router.get('/api/database.json', (req, res) => {
    if (req.query?.offset || req.query?.limit) {
      send(req, res)
      return
    }
    databaseCache.middleware(req, res, () => send(req, res))
  })
}
