import { useEffect } from 'react'
import { create } from 'zustand'
import { useEntryStore } from '../store/entry-store'
import { folderKeyOf } from '../tonfotos/folder-tree'
import { useVisionStore } from './vision-store'

export type RelationKind = 'parent' | 'child' | 'partner' | 'sibling' | 'other'

export type Person = {
  id: string
  name: string
  bio: string
  relations: { personId: string, kind: RelationKind }[]
  cover?: { entryId: string, faceIndex: number }
}

export type SmartAlbum = {
  id: string
  name: string
  query: string
}

export type FaceMark = {
  entryId: string
  faceIndex: number
  personId: string
  status: 'confirmed' | 'rejected' | 'ignored'
}

export type Album = {
  id: string
  name: string
  entryIds: string[]
}

export type TrashItem = {
  id: string
  entryId: string
  name: string
  kind: 'local' | 'photos' | 'quark'
  index?: string
  filename?: string
  fid?: string
  trashId?: string
  deletedAt: string
}

export type LibraryData = {
  people: Person[]
  faces: FaceMark[]
  albums: Album[]
  favorites: string[]
  captions: Record<string, string>
  locations: Record<string, { latitude: number, longitude: number, name?: string }>
  dates: Record<string, string>
  tags: Record<string, string[]>
  rotations: Record<string, number>
  removedFiles: string[]
  hiddenFolders: { key: string }[]
  hiddenPhotos: string[]
  ratings: Record<string, number>
  trash: TrashItem[]
  smartAlbums: SmartAlbum[]
}

export type ImportProgress = {
  active: boolean
  phase: string
  message: string
  done: number
  total: number
  found: number
  file: string
  dir: string
  libraryTotal: number | null
  overallDone: number | null
  overallTotal: number | null
}

export type LibraryStatus = {
  entries: number
  importing: boolean
  progress?: ImportProgress
  updated: string | null
  sources: { dir: string, index?: string, offline: boolean }[]
  watching?: boolean
}

const empty = (): LibraryData => ({
  people: [],
  faces: [],
  albums: [],
  favorites: [],
  captions: {},
  locations: {},
  dates: {},
  tags: {},
  rotations: {},
  removedFiles: [],
  hiddenFolders: [],
  hiddenPhotos: [],
  ratings: {},
  trash: [],
  smartAlbums: []
})

type LibraryStore = LibraryData & {
  loaded: boolean
  status: LibraryStatus
  load: () => Promise<void>
  refreshStatus: () => Promise<void>
  update: (recipe: (data: LibraryData) => LibraryData, options?: { undo?: boolean }) => void
  undo: () => boolean
  canUndo: boolean
  saveError: string
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
let pendingSave: LibraryData | null = null
let saveInFlight = false
const undoStack: LibraryData[] = []

const cloneLibrary = (data: LibraryData): LibraryData => JSON.parse(JSON.stringify(data))

const dataOf = (state: LibraryData): LibraryData => ({
  people: state.people,
  faces: state.faces,
  albums: state.albums,
  favorites: state.favorites,
  captions: state.captions,
  locations: state.locations,
  dates: state.dates || {},
  tags: state.tags || {},
  rotations: state.rotations || {},
  removedFiles: state.removedFiles,
  hiddenFolders: state.hiddenFolders || [],
  hiddenPhotos: state.hiddenPhotos || [],
  ratings: state.ratings || {},
  trash: state.trash || [],
  smartAlbums: state.smartAlbums || []
})

const writeLibrary = (data: LibraryData) => {
  pendingSave = null
  if (saveInFlight) {
    pendingSave = data
    return
  }
  saveInFlight = true
  fetch('api/library.json', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data)
  }).then(response => {
    if (!response.ok) {
      throw new Error('save failed')
    }
    useLibraryStore.setState({ saveError: '' })
  }).catch(() => {
    pendingSave = pendingSave || data
    useLibraryStore.setState({ saveError: '图库没有保存成功，正在重试' })
    if (saveTimer) {
      clearTimeout(saveTimer)
    }
    saveTimer = setTimeout(() => {
      saveTimer = null
      if (pendingSave) {
        writeLibrary(pendingSave)
      }
    }, 2000)
  }).finally(() => {
    saveInFlight = false
    if (pendingSave && !saveTimer) {
      writeLibrary(pendingSave)
    }
  })
}

const flushSave = () => {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  if (pendingSave) {
    writeLibrary(pendingSave)
  }
}

const scheduleSave = (data: LibraryData) => {
  pendingSave = data
  if (saveTimer) {
    clearTimeout(saveTimer)
  }
  saveTimer = setTimeout(() => {
    saveTimer = null
    if (pendingSave) {
      writeLibrary(pendingSave)
    }
  }, 250)
}

if (typeof window !== 'undefined') {
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushSave()
    }
  })
  window.addEventListener('pagehide', flushSave)
}

export const useLibraryStore = create<LibraryStore>((set, get) => ({
  ...empty(),
  loaded: false,
  canUndo: false,
  saveError: '',
  status: { entries: 0, importing: false, updated: null, sources: [] },
  async load() {
    const response = await fetch('api/library.json')
    const data = response.ok ? await response.json() : empty()
    undoStack.length = 0
    set({ ...empty(), ...data, loaded: true, canUndo: false })
    get().refreshStatus()
  },
  async refreshStatus() {
    const response = await fetch('api/library/status')
    if (!response.ok) {
      return
    }
    set({ status: await response.json() })
  },
  update(recipe, options) {
    const current = dataOf(get())
    const next = recipe(current)
    if (options?.undo !== false) {
      undoStack.push(cloneLibrary(current))
      if (undoStack.length > 40) {
        undoStack.shift()
      }
    }
    set({ ...next, canUndo: undoStack.length > 0 })
    scheduleSave(next)
  },
  undo() {
    const prev = undoStack.pop()
    if (!prev) {
      return false
    }
    set({ ...prev, canUndo: undoStack.length > 0 })
    scheduleSave(prev)
    return true
  }
}))

export const useEnsureLibrary = () => {
  const loaded = useLibraryStore(state => state.loaded)
  const load = useLibraryStore(state => state.load)
  const refreshStatus = useLibraryStore(state => state.refreshStatus)
  const importing = useLibraryStore(state => state.status.importing)

  useEffect(() => {
    if (!loaded) {
      load()
    }
  }, [loaded, load])

  useEffect(() => {
    const timer = setInterval(refreshStatus, importing ? 1000 : 15000)
    return () => clearInterval(timer)
  }, [importing, refreshStatus])

  const removedFiles = useLibraryStore(state => state.removedFiles)
  const hiddenPhotos = useLibraryStore(state => state.hiddenPhotos)
  const hiddenFolders = useLibraryStore(state => state.hiddenFolders)
  const trash = useLibraryStore(state => state.trash)
  const dates = useLibraryStore(state => state.dates)
  const tags = useLibraryStore(state => state.tags)
  const rotations = useLibraryStore(state => state.rotations)
  const locations = useLibraryStore(state => state.locations)
  const captions = useLibraryStore(state => state.captions)
  const ratings = useLibraryStore(state => state.ratings)
  const visionItems = useVisionStore(state => state.items)
  const allEntries = useEntryStore(state => state.allEntries)
  useEffect(() => {
    useEntryStore.getState().setHiddenFiles(removedFiles || [])
  }, [removedFiles])
  useEffect(() => {
    useEntryStore.getState().setHiddenPhotos(hiddenPhotos || [])
  }, [hiddenPhotos])
  useEffect(() => {
    useEntryStore.getState().setOverrides({
      dates: dates || {},
      tags: tags || {},
      rotations: rotations || {},
      locations: locations || {},
      captions: captions || {},
      ratings: ratings || {}
    })
  }, [dates, tags, rotations, locations, captions, ratings])
  useEffect(() => {
    useEntryStore.getState().setVision(visionItems || {})
  }, [visionItems])
  useEffect(() => {
    const quarkIds = new Set((trash || []).filter(item => item.kind === 'quark').map(item => item.entryId))
    if (!quarkIds.size || !allEntries.length) {
      return
    }
    const gone = allEntries.filter(entry => quarkIds.has(entry.id))
    if (gone.length) {
      useEntryStore.getState().removeEntries(gone)
    }
  }, [trash, allEntries])
  useEffect(() => {
    if (!hiddenFolders?.length || !allEntries.length) {
      return
    }
    const gone = allEntries.filter(entry => {
      const key = folderKeyOf(entry)
      return hiddenFolders.some(item => item.key === key || key.startsWith(`${item.key}/`))
    })
    if (gone.length) {
      useEntryStore.getState().removeEntries(gone)
    }
  }, [hiddenFolders, allEntries])
}

export const newId = () => crypto.randomUUID()

export const fileKey = (entryId: string, index: string, filename: string) => `${entryId}|${index}|${filename}`

export const fileFromKey = <T extends { index: string, filename: string }>(entry: { id: string, files?: T[] } | undefined, key: string | null) => {
  const files = entry?.files || []
  if (!files.length || !entry) {
    return undefined
  }
  const prefix = `${entry.id}|`
  if (key?.startsWith(prefix)) {
    const rest = key.slice(prefix.length)
    const split = rest.indexOf('|')
    if (split >= 0) {
      const index = rest.slice(0, split)
      const filename = rest.slice(split + 1)
      const found = files.find(file => file.index === index && file.filename === filename)
      if (found) {
        return found
      }
    }
  }
  return files[0]
}
