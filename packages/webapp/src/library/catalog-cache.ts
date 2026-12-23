import type { Entry } from '../store/entry'
import { toAbsoluteUrl } from '../utils/toAbsoluteUrl'

const CACHE_NAME = 'hg-catalog-v1'
const META_URL = '/hg-catalog-meta'
const DATA_URL = '/hg-catalog-entries'

export type CatalogMeta = {
  type?: string
  created?: string
  count?: number
}

const localEntries = (entries: Entry[]) => entries.filter(entry => entry?.id && !String(entry.id).startsWith('quark:'))

export const fetchCatalogMeta = async (): Promise<CatalogMeta | null> => {
  const response = await fetch(toAbsoluteUrl('api/database/meta')).catch(() => null)
  if (!response?.ok) {
    return null
  }
  return response.json().catch(() => null)
}

export const readCatalogCache = async (meta: CatalogMeta | null): Promise<Entry[] | null> => {
  if (!meta?.created || !meta.count || typeof caches === 'undefined') {
    return null
  }
  try {
    const cache = await caches.open(CACHE_NAME)
    const cachedMeta = await cache.match(META_URL).then(response => response?.json()).catch(() => null)
    if (!cachedMeta || cachedMeta.created !== meta.created || Number(cachedMeta.serverCount || cachedMeta.count) !== Number(meta.count)) {
      return null
    }
    const cached = await cache.match(DATA_URL).then(response => response?.json()).catch(() => null)
    return Array.isArray(cached) && cached.length ? cached : null
  } catch {
    return null
  }
}

export const writeCatalogCache = async (entries: Entry[], meta: CatalogMeta | null) => {
  if (!meta?.created || typeof caches === 'undefined') {
    return
  }
  const data = localEntries(entries)
  if (!data.length) {
    return
  }
  try {
    const cache = await caches.open(CACHE_NAME)
    await cache.put(META_URL, new Response(JSON.stringify({ ...meta, count: data.length, serverCount: meta.count || data.length }), { headers: { 'content-type': 'application/json' } }))
    await cache.put(DATA_URL, new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } }))
  } catch {
    // Cache Storage may be unavailable; the paged API still loads the gallery.
  }
}
