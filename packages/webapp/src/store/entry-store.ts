import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'

import { type Entry } from './entry'
import { collapseLibrary, photosAssetId, photosAssetIdFromFilename } from '../library/live-photo'
import { applyPlace, type PlaceInfo } from '../library/places'
import { applyOverrides, type LibraryOverrides } from '../library/overrides'
import type { VisionItem } from '../library/vision-store'

export type Id2EntryMap = {[key: string]: Entry}

export interface EntryStore {
  sourceEntries: Id2EntryMap
  id2Entries: Id2EntryMap
  allEntries: Entry[]
  entries: Entry[]

  reset: () => void
  addEntries: (entries: Entry[]) => void
  removeEntries: (entries: Entry[]) => void
  photosIds: Set<string> | null
  hiddenFiles: string[]
  hiddenPhotos: string[]
  places: Record<string, PlaceInfo>
  overrides: LibraryOverrides
  vision: Record<string, VisionItem>
  setEntries: (entries: Entry[]) => void
  setPhotosAssets: (ids: string[]) => void
  setHiddenFiles: (files: string[]) => void
  setHiddenPhotos: (ids: string[]) => void
  setPlaces: (places: Record<string, PlaceInfo>) => void
  setOverrides: (overrides: LibraryOverrides) => void
  setVision: (vision: Record<string, VisionItem>) => void
}

const sameList = (left: string[] = [], right: string[] = []) => left.length === right.length && left.every((item, index) => item === right[index])

const sameJson = (left: unknown, right: unknown) => left === right || JSON.stringify(left) === JSON.stringify(right)

export const collectHidden = (hiddenFiles: string[] = []) => {
  const files = new Set(hiddenFiles)
  const assets = new Set<string>()
  hiddenFiles.forEach(key => {
    const asset = photosAssetIdFromFilename(key.split('|').slice(2).join('|'))
    if (asset) {
      assets.add(asset)
    }
  })
  return { files, assets }
}

const sidecarName = (filename: string) => /\.(xmp|aae|thm)$/i.test(filename || '')

const thmOnly = (entry: Entry) => {
  const files = (entry.files || []).filter(file => !/\.(xmp|aae)$/i.test(file.filename || ''))
  return files.length > 0 && files.every(file => /\.thm$/i.test(file.filename || ''))
}

const compactEntry = (entry: Entry) => {
  if (!entry.textCache && !entry.appliedEventIds) {
    return entry
  }
  const next = { ...entry }
  delete next.textCache
  delete next.appliedEventIds
  return next
}

export const entryIsHidden = (entry: Entry, hidden: { files: Set<string>, assets: Set<string> }) => {
  const asset = photosAssetId(entry)
  if (asset && hidden.assets.has(asset)) {
    return true
  }
  const files = (entry.files || []).filter(file => !sidecarName(file.filename))
  return files.length > 0 && files.every(file => hidden.files.has(`${entry.id}|${file.index}|${file.filename}`))
}

const emptyOverrides = (): LibraryOverrides => ({ dates: {}, locations: {}, tags: {}, rotations: {}, captions: {}, ratings: {} })

const publish = (
  sourceEntries: Id2EntryMap,
  photosIds: Set<string> | null,
  hiddenFiles: string[] = [],
  places: Record<string, PlaceInfo> = {},
  overrides: LibraryOverrides = emptyOverrides(),
  vision: Record<string, VisionItem> = {},
  hiddenPhotos: string[] = []
) => {
  const hidden = collectHidden(hiddenFiles)
  const hiddenIds = new Set(hiddenPhotos)
  const visible = Object.values(sourceEntries).filter(entry => {
    if (thmOnly(entry) || hiddenIds.has(entry.id)) {
      return false
    }
    return !hiddenFiles.length || !entryIsHidden(entry, hidden)
  })
  const allEntries = collapseLibrary(visible, photosIds).map(entry => applyPlace(applyOverrides(entry, overrides, vision), places))
  allEntries.sort((a, b) => a.id <= b.id ? -1 : 1)
  const id2Entries: Id2EntryMap = {}
  allEntries.forEach(entry => {
    id2Entries[entry.id] = entry
  })
  return { sourceEntries, id2Entries, allEntries, photosIds, places, overrides, vision, hiddenPhotos }
}

const slice = (set) => ({
  sourceEntries: {},
  id2Entries: {},
  allEntries: [],
  entries: [],
  photosIds: null,
  hiddenFiles: [],
  hiddenPhotos: [],
  places: {},
  overrides: emptyOverrides(),
  vision: {},

  reset: () => set((state) => {
    return {
      ...state,
      sourceEntries: {},
      id2Entries: {},
      allEntries: [],
      entries: []
    }
  }),
  addEntries: (entries: Entry[]) => set((state) => {
    if (!entries.length) {
      return state
    }
    const sourceEntries: Id2EntryMap = { ...state.sourceEntries }
    entries.forEach(entry => {
      sourceEntries[entry.id] = compactEntry(entry)
    })
    return {
      ...state,
      ...publish(sourceEntries, state.photosIds, state.hiddenFiles, state.places, state.overrides, state.vision, state.hiddenPhotos)
    }
  }),
  setPhotosAssets: (ids: string[]) => set((state) => ({
    ...state,
    ...publish(state.sourceEntries, new Set(ids), state.hiddenFiles, state.places, state.overrides, state.vision, state.hiddenPhotos)
  })),
  setHiddenFiles: (hiddenFiles: string[]) => set((state) => {
    if (sameList(state.hiddenFiles, hiddenFiles)) {
      return state
    }
    return {
      ...state,
      hiddenFiles,
      ...publish(state.sourceEntries, state.photosIds, hiddenFiles, state.places, state.overrides, state.vision, state.hiddenPhotos)
    }
  }),
  setHiddenPhotos: (hiddenPhotos: string[]) => set((state) => {
    if (sameList(state.hiddenPhotos, hiddenPhotos)) {
      return state
    }
    return {
      ...state,
      hiddenPhotos,
      ...publish(state.sourceEntries, state.photosIds, state.hiddenFiles, state.places, state.overrides, state.vision, hiddenPhotos)
    }
  }),
  setPlaces: (places: Record<string, PlaceInfo>) => set((state) => {
    if (sameJson(state.places, places)) {
      return state
    }
    return {
      ...state,
      ...publish(state.sourceEntries, state.photosIds, state.hiddenFiles, places, state.overrides, state.vision, state.hiddenPhotos)
    }
  }),
  setOverrides: (overrides: LibraryOverrides) => set((state) => {
    if (sameJson(state.overrides, overrides)) {
      return state
    }
    return {
      ...state,
      ...publish(state.sourceEntries, state.photosIds, state.hiddenFiles, state.places, overrides, state.vision, state.hiddenPhotos)
    }
  }),
  setVision: (vision: Record<string, VisionItem>) => set((state) => {
    if (sameJson(state.vision, vision)) {
      return state
    }
    return {
      ...state,
      ...publish(state.sourceEntries, state.photosIds, state.hiddenFiles, state.places, state.overrides, vision, state.hiddenPhotos)
    }
  }),
  removeEntries: (entries: Entry[]) => set((state) => {
    if (!entries.length) {
      return state
    }
    const drop = new Set(entries.flatMap(entry => [entry.id, ...(entry.hiddenIds || [])]))
    const dropAssets = new Set(entries.map(photosAssetId).filter(Boolean))
    const sourceEntries: Id2EntryMap = {}
    Object.values(state.sourceEntries).forEach(entry => {
      const asset = photosAssetId(entry)
      if (drop.has(entry.id) || (asset && dropAssets.has(asset))) {
        return
      }
      sourceEntries[entry.id] = entry
    })
    return {
      ...state,
      ...publish(sourceEntries, state.photosIds, state.hiddenFiles, state.places, state.overrides, state.vision, state.hiddenPhotos)
    }
  }),

  setEntries: (entries: Entry[]) => set((state) => ({...state, entries}))
})

export const useEntryStore = create<
  EntryStore,
  [
    ["zustand/subscribeWithSelector", never]
  ]
>(subscribeWithSelector<EntryStore>(slice))
