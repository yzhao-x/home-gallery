import { useEffect } from 'react'
import { useLogger, usePluginManager } from '../AppContext'
import { useEntryStore } from '../store/entry-store'
import type { TQueryContext } from '@home-gallery/types'
import { stringifyEntry } from '@home-gallery/query'
import { useSearchStore } from '../store/search-store'
import { findAllEntriesByIdPrefix } from '../utils/findAllEntriesByIdPrefix'
import { type Entry } from '../store/entry'
import { useLibraryStore } from '../library/library-store'
import { entriesForPerson } from '../library/person-entries'
import { similarEntries } from '../library/visual'
import { entriesMatchingQuery } from '../library/query-match'

/**
 * Bind entry store and search store with plugin manager and its executeQuery()
 */
export const useSearchFilter = () => {
  const allEntries = useEntryStore(state => state.allEntries)
  const sourceEntries = useEntryStore(state => state.sourceEntries)
  const setEntries = useEntryStore(state => state.setEntries)
  const query = useSearchStore(state => state.query)
  const people = useLibraryStore(state => state.people)
  const faces = useLibraryStore(state => state.faces)
  const manager = usePluginManager()
  const log = useLogger('SearchFilter')

  useEffect(() => {
    const databaseApi = createDatabaseApi(allEntries)
    const term = query.type === 'query' ? String(query.value || '').trim().toLowerCase() : ''
    const named = term ? people.filter(person => person.name.toLowerCase().includes(term)) : []
    const personEntries = named.flatMap(person => entriesForPerson(allEntries, faces, person.id))

    if (query.type === 'query' && term) {
      setEntries(entriesMatchingQuery(allEntries, String(query.value || ''), people, faces))
      return
    }

    if (query.type === 'similar') {
      const value = String(query.value || '')
      const match = (entry: { id: string, shortId?: string, hiddenIds?: string[] }) =>
        entry.id === value || entry.shortId === value || entry.id.startsWith(value) || (entry.hiddenIds || []).includes(value)
      const seed = allEntries.find(match) || Object.values(sourceEntries).find(match)
      setEntries(seed ? similarEntries(seed, allEntries) : [])
      return
    }

    run(databaseApi, query, manager, log)
      .then(entries => {
        const extra = term ? entriesMatchingQuery(allEntries, term, people, faces) : []
        const merged = [...personEntries, ...entries, ...extra]
        const seen = new Set<string>()
        setEntries(merged.filter(entry => {
          if (seen.has(entry.id)) {
            return false
          }
          seen.add(entry.id)
          return true
        }))
      })
  }, [allEntries, sourceEntries, query, people, faces])

}

const run = async (databaseApi, query, manager, log) => {
  const queryContext: TQueryContext = createQueryContext(databaseApi, log)

  let term = ''
  switch (query.type) {
    case 'none': term = ''; break
    case 'query': term = query.value || ''; ; break
    case 'year': term = query.query || ''; queryContext.plugin.year = { value: query.value }; break
    case 'similar': term = query.query || ''; queryContext.plugin.similar = { seedId: query.value }; break
    case 'faces': term = query.query || ''; queryContext.plugin.face = { id: `${query.value.id}.${query.value.faceIndex}` }; break
    default:
      log.warn(`Search type ${query.type} NYI`)
      break
  }

  return manager.executeQuery(databaseApi.entries.findAll(), term, queryContext)
}

function createQueryContext(databaseApi, log): TQueryContext {
  return {
    textFn(entry) {
      return stringifyEntry(entry)
    },
    queryErrorHandler(ast, context, reason) {
      log.warn(ast, `Unhandled query ast ${ast.type}: ${reason}. Skip it`)
      return true
    },
    plugin: {
      database: databaseApi
    }
  }
}

type TQueryDatabaseApi = {
  entries: TQueryEntryApi
}

type TQueryEntryApi = {
  findAll: () => Entry[]
  findAllByIdPrefix: (idPrefix: string) => Entry[]
}

function createDatabaseApi(allEntries: Entry[]): TQueryDatabaseApi {
  return {
    entries: {
      findAll() {
        return allEntries
      },
      findAllByIdPrefix(idPrefix: string) {
        if (!idPrefix) {
          return []
        }
        return findAllEntriesByIdPrefix(allEntries, idPrefix)
      }
    }
  }
}
