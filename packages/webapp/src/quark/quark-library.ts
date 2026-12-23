import type { Entry } from '../store/entry'
import { useEntryStore } from '../store/entry-store'
import { placeFromAddress } from '../library/places'
import { readAnalysisCache, writeAnalysisCache } from '../library/analysis-cache'

export type QuarkFile = {
  fid: string
  name: string
  size: number
  video: boolean
  width: number
  height: number
  shotAt: number
  address: string
  path: string
  folderFid: string
}

export type QuarkDir = {
  fid: string
  name: string
  path: string
}

export type QuarkCatalog = {
  name: string
  album: string
  dirs: QuarkDir[]
  files: QuarkFile[]
  cached?: boolean
  stale?: boolean
}

export type QuarkAnalysisItem = {
  faces?: Entry['faces']
  visual?: Entry['visual']
  width?: number
  height?: number
}

export type QuarkAnalysis = {
  active: boolean
  done: number
  total: number
  items: Record<string, QuarkAnalysisItem>
}

export const QUARK_ROOT = '夸克网盘'

let cache: QuarkCatalog | null = null
let pending: Promise<QuarkCatalog> | null = null
let analysis: QuarkAnalysis = { active: false, done: 0, total: 0, items: {} }
let appliedAnalysis = ''
const analysisListeners = new Set<() => void>()

export const quarkStableId = (fid: string) => {
  const value = fid || ''
  const pos = value.lastIndexOf('|')
  return pos >= 0 ? value.slice(pos + 1) : value
}
export const quarkThumbUrl = (fid: string) => `/api/library/quark/thumb/${encodeURIComponent(quarkStableId(fid))}`
export const quarkMediaUrl = (fid: string) => `/api/library/quark/media/${encodeURIComponent(quarkStableId(fid))}`
export const quarkViewUrl = (fid: string) => `/view/quark:${encodeURIComponent(quarkStableId(fid))}`
export const isQuarkEntry = (entry?: { id?: string } | null) => Boolean(entry?.id?.startsWith('quark:'))
export const quarkFidOf = (entry?: { id?: string, hash?: string } | null) => quarkStableId(entry?.id?.startsWith('quark:') ? entry.id.slice(6) : entry?.hash || '')
export const sameQuarkFile = (file: { fid: string }, fid: string) => quarkStableId(file.fid) === quarkStableId(fid)

const dateOf = (shotAt: number) => {
  if (!shotAt) {
    return ''
  }
  const date = new Date(shotAt)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

export const quarkEntryOf = (file: QuarkFile, extra?: QuarkAnalysisItem): Entry => {
  const id = quarkStableId(file.fid)
  const place = placeFromAddress(file.address)
  const width = file.width || extra?.width || 1
  const height = file.height || extra?.height || 1
  return {
    id: `quark:${id}`,
    hash: id,
    shortId: `quark:${id}`,
    type: file.video ? 'video' : 'image',
    date: dateOf(file.shotAt),
    updated: dateOf(file.shotAt),
    year: file.shotAt ? new Date(file.shotAt).getFullYear() : 0,
    width,
    height,
    latitude: place?.latitude || 0,
    longitude: place?.longitude || 0,
    country: place?.country,
    city: place?.city,
    metro: place?.metro,
    description: file.address || '',
    tags: [],
    similarityHash: '',
    faces: extra?.faces || [],
    visual: extra?.visual,
    files: [{
      index: QUARK_ROOT,
      filename: `${file.path}/${file.name}`,
      size: file.size,
      type: file.video ? 'video' : 'image'
    }],
    previews: []
  } as Entry
}

export const quarkEntriesOf = (catalog: QuarkCatalog | null, items: Record<string, QuarkAnalysisItem> = analysis.items) => {
  return (catalog?.files || []).map(file => quarkEntryOf(file, items[quarkStableId(file.fid)]))
}

export const getQuarkAnalysis = () => analysis

export const subscribeQuarkAnalysis = (listener: () => void) => {
  analysisListeners.add(listener)
  return () => analysisListeners.delete(listener)
}

const publishAnalysis = (next: QuarkAnalysis) => {
  analysis = next
  analysisListeners.forEach(listener => listener())
}

export const clearQuarkCatalog = () => {
  cache = null
  pending = null
  appliedAnalysis = ''
  publishAnalysis({ active: false, done: 0, total: 0, items: {} })
}

export const loadQuarkCatalog = async (force = false) => {
  if (!force && cache) {
    return cache
  }
  if (!force && pending) {
    return pending
  }
  pending = (async () => {
    const status = await fetch('/api/library/quark/status').then(response => response.ok ? response.json() : null).catch(() => null)
    const version = Number(status?.catalogCount) > 0 ? String(status.catalogCount) : ''
    if (!force && version) {
      const cached = await readAnalysisCache<QuarkCatalog>('quark-catalog', version)
      if (cached?.files?.length) {
        cache = cached
        return cache
      }
    }
    const response = await fetch('/api/library/quark/catalog')
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      throw new Error(data.error?.message || '没有读到夸克相片')
    }
    cache = data as QuarkCatalog
    const nextVersion = String(cache.files?.length || version || '')
    if (nextVersion) {
      writeAnalysisCache('quark-catalog', nextVersion, cache).catch(() => {})
    }
    return cache
  })().finally(() => {
    pending = null
  })
  return pending
}

export const loadQuarkAnalysis = async () => {
  const progress = await fetch('/api/library/quark/analysis/status').then(response => response.ok ? response.json() : null).catch(() => null)
  const version = progress ? `${Number(progress.done) || 0}/${Number(progress.total) || 0}` : ''
  if (version && !progress?.active) {
    const cached = await readAnalysisCache<QuarkAnalysis>('quark-analysis', version)
    if (cached?.items && typeof cached.items === 'object') {
      publishAnalysis({
        active: Boolean(cached.active),
        done: Number(cached.done) || Number(progress.done) || 0,
        total: Number(cached.total) || Number(progress.total) || 0,
        items: cached.items
      })
      return analysis
    }
  }
  const response = await fetch('/api/library/quark/analysis')
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data.error?.message || '没有读到夸克识别进度')
  }
  publishAnalysis({
    active: Boolean(data.active),
    done: Number(data.done) || 0,
    total: Number(data.total) || 0,
    items: data.items && typeof data.items === 'object' ? data.items : {}
  })
  const nextVersion = `${analysis.done}/${analysis.total}`
  if (nextVersion && !analysis.active) {
    writeAnalysisCache('quark-analysis', nextVersion, analysis).catch(() => {})
  }
  return analysis
}

const replaceQuarkEntries = (entries: Entry[]) => {
  const store = useEntryStore.getState()
  const previous = store.allEntries.filter(entry => isQuarkEntry(entry))
  if (previous.length) {
    store.removeEntries(previous)
  }
  if (entries.length) {
    useEntryStore.getState().addEntries(entries)
  }
}

export const syncQuarkLibrary = async () => {
  const status = await fetch('/api/library/quark/status').then(response => response.ok ? response.json() : null).catch(() => null)
  if (!status?.loggedIn) {
    replaceQuarkEntries([])
    clearQuarkCatalog()
    return null
  }
  const catalog = await loadQuarkCatalog()
  replaceQuarkEntries(quarkEntriesOf(catalog))
  if (catalog.stale) {
    window.setTimeout(() => {
      loadQuarkCatalog(true).then(next => replaceQuarkEntries(quarkEntriesOf(next))).catch(() => {})
    }, 1500)
  }
  return catalog
}

export const applyQuarkAnalysis = async () => {
  if (!cache) {
    return analysis
  }
  const progress = await fetch('/api/library/quark/analysis/status').then(response => response.ok ? response.json() : null).catch(() => null)
  if (progress && appliedAnalysis && Number(progress.done) === analysis.done && Number(progress.total) === analysis.total && Boolean(progress.active) === analysis.active) {
    return analysis
  }
  const next = await loadQuarkAnalysis()
  const token = `${next.done}/${next.total}/${Object.keys(next.items).length}`
  if (token !== appliedAnalysis) {
    appliedAnalysis = token
    replaceQuarkEntries(quarkEntriesOf(cache, next.items))
  }
  return next
}

export const removeQuarkFile = async (fid: string, name: string) => {
  const entry = useEntryStore.getState().id2Entries[`quark:${quarkStableId(fid)}`]
  if (entry) {
    const { moveEntryToTrash } = await import('../library/trash')
    return moveEntryToTrash(entry)
  }
  if (!window.confirm(`从夸克网盘删除这张？\n${name}`)) {
    return false
  }
  const response = await fetch('/api/library/quark/remove', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fid })
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    window.alert(data.error?.message || '没有从夸克网盘删掉这个文件')
    return false
  }
  return true
}
