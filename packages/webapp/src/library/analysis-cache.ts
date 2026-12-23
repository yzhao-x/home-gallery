const CACHE_NAME = 'hg-analysis-v1'

const metaUrl = (name: string) => `/hg-analysis-meta/${name}`
const dataUrl = (name: string) => `/hg-analysis-data/${name}`

export const readAnalysisCache = async <T,>(name: string, version: string): Promise<T | null> => {
  if (!version || typeof caches === 'undefined') {
    return null
  }
  try {
    const cache = await caches.open(CACHE_NAME)
    const meta = await cache.match(metaUrl(name)).then(response => response?.json()).catch(() => null)
    if (!meta || String(meta.version) !== String(version)) {
      return null
    }
    const data = await cache.match(dataUrl(name)).then(response => response?.json()).catch(() => null)
    return data == null ? null : data as T
  } catch {
    return null
  }
}

export const writeAnalysisCache = async (name: string, version: string, data: unknown) => {
  if (!version || typeof caches === 'undefined') {
    return
  }
  try {
    const cache = await caches.open(CACHE_NAME)
    await cache.put(metaUrl(name), new Response(JSON.stringify({ version }), { headers: { 'content-type': 'application/json' } }))
    await cache.put(dataUrl(name), new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } }))
  } catch {
    // Cache Storage may be unavailable; the API still loads the gallery.
  }
}
