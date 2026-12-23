import { forEachSqlitePage, isSqliteFile, readSqliteMeta, readSqlitePage } from '@home-gallery/database'

export const catalogFileOf = context => context.config?.database?.file

export const catalogCount = context => {
  const file = catalogFileOf(context)
  if (file && isSqliteFile(file)) {
    return readSqliteMeta(file).count || 0
  }
  return context.database?.read?.()?.data?.length || 0
}

export const forEachCatalogPage = async (context, fn, pageSize = 1000) => {
  const file = catalogFileOf(context)
  if (file && isSqliteFile(file)) {
    const meta = readSqliteMeta(file)
    for (let offset = 0; offset < meta.count; offset += pageSize) {
      await fn(readSqlitePage(file, offset, pageSize), offset)
    }
    return
  }
  const data = context.database?.read?.()?.data || []
  for (let offset = 0; offset < data.length; offset += pageSize) {
    await fn(data.slice(offset, offset + pageSize), offset)
  }
}

export const forEachCatalogEntry = async (context, fn) => {
  await forEachCatalogPage(context, async page => {
    for (const entry of page) {
      await fn(entry)
    }
  })
}

export const collectCatalogEntries = async (context, filter) => {
  const entries = []
  await forEachCatalogEntry(context, entry => {
    if (!filter || filter(entry)) {
      entries.push(entry)
    }
  })
  return entries
}

export { forEachSqlitePage }
