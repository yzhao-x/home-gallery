import type { Entry } from '../store/entry'
import { localDate } from '../utils/local-date'
import { folderKeyOf } from '../tonfotos/folder-tree'
import { detectTrips } from './trips'
import { useLibraryStore } from './library-store'

const WINDOW_MS = 6 * 60 * 60 * 1000

const hasGeo = (entry: Entry) => !!(entry.latitude && entry.longitude)

type PlaceUpdate = { latitude: number, longitude: number, name?: string }

const overlayLocations = (entries: Entry[], locations: Record<string, PlaceUpdate>) => {
  return entries.map(entry => {
    const saved = locations[entry.id]
    if (!saved?.latitude || !saved?.longitude) {
      return entry
    }
    return {
      ...entry,
      latitude: saved.latitude,
      longitude: saved.longitude,
      city: entry['city'] || saved.name
    }
  })
}

const placeOf = (entry: Entry): PlaceUpdate => ({
  latitude: entry.latitude,
  longitude: entry.longitude,
  name: entry['city'] || entry['metro'] || undefined
})

const majorityPlace = (entries: Entry[]) => {
  const located = entries.filter(hasGeo)
  if (!located.length) {
    return null
  }
  const counts = new Map<string, { count: number, entry: Entry }>()
  located.forEach(entry => {
    const key = `${entry.latitude.toFixed(3)},${entry.longitude.toFixed(3)}`
    const current = counts.get(key)
    if (current) {
      current.count += 1
    } else {
      counts.set(key, { count: 1, entry })
    }
  })
  return [...counts.values()].sort((a, b) => b.count - a.count)[0]?.entry || located[0]
}

const applyToWorking = (entries: Entry[], updates: Record<string, PlaceUpdate>) => {
  return entries.map(entry => {
    const saved = updates[entry.id]
    if (!saved) {
      return entry
    }
    return {
      ...entry,
      latitude: saved.latitude,
      longitude: saved.longitude,
      city: entry['city'] || saved.name
    }
  })
}

const dayUpdates = (entries: Entry[]) => {
  const located = entries.filter(hasGeo)
  const missing = entries.filter(entry => !hasGeo(entry) && entry.date)
  const updates: Record<string, PlaceUpdate> = {}
  missing.forEach(entry => {
    const day = localDate(entry.date)?.key
    const time = Date.parse(entry.date)
    let best: Entry | null = null
    let bestGap = WINDOW_MS
    located.forEach(other => {
      if (localDate(other.date)?.key !== day) {
        return
      }
      const gap = Math.abs(Date.parse(other.date) - time)
      if (gap <= bestGap) {
        best = other
        bestGap = gap
      }
    })
    if (best) {
      updates[entry.id] = placeOf(best)
    }
  })
  return updates
}

const folderUpdates = (entries: Entry[]) => {
  const byFolder = new Map<string, Entry[]>()
  entries.forEach(entry => {
    const key = folderKeyOf(entry)
    if (!key) {
      return
    }
    const list = byFolder.get(key) || []
    list.push(entry)
    byFolder.set(key, list)
  })
  const updates: Record<string, PlaceUpdate> = {}
  byFolder.forEach(group => {
    const source = majorityPlace(group)
    if (!source) {
      return
    }
    group.filter(entry => !hasGeo(entry)).forEach(entry => {
      updates[entry.id] = placeOf(source)
    })
  })
  return updates
}

const tripUpdates = (entries: Entry[]) => {
  const trips = detectTrips(entries)
  const updates: Record<string, PlaceUpdate> = {}
  trips.forEach(trip => {
    const source = majorityPlace(trip.entries)
    if (!source) {
      return
    }
    const folders = new Set(trip.entries.map(folderKeyOf).filter(Boolean))
    entries.forEach(entry => {
      if (hasGeo(entry) || !entry.date) {
        return
      }
      const day = localDate(entry.date)?.key
      if (!day || day < trip.start || day > trip.end) {
        return
      }
      const folder = folderKeyOf(entry)
      if (folder && !folders.has(folder)) {
        return
      }
      updates[entry.id] = {
        ...placeOf(source),
        name: trip.city || source['city'] || source['metro'] || undefined
      }
    })
  })
  return updates
}

const commit = (updates: Record<string, PlaceUpdate>) => {
  const count = Object.keys(updates).length
  if (!count) {
    return 0
  }
  useLibraryStore.getState().update(data => ({
    ...data,
    locations: { ...data.locations, ...updates }
  }))
  return count
}

export const fillMissingPlaces = (entries: Entry[]) => {
  const working = overlayLocations(entries, useLibraryStore.getState().locations)
  return commit(dayUpdates(working))
}

export const fillPlacesFromFolders = (entries: Entry[]) => {
  const working = overlayLocations(entries, useLibraryStore.getState().locations)
  return commit(folderUpdates(working))
}

export const fillPlacesFromTrips = (entries: Entry[]) => {
  const working = overlayLocations(entries, useLibraryStore.getState().locations)
  return commit(tripUpdates(working))
}

export const fillMissingPlacesFully = (entries: Entry[]) => {
  let working = overlayLocations(entries, useLibraryStore.getState().locations)
  const updates: Record<string, PlaceUpdate> = {}
  const day = dayUpdates(working)
  Object.assign(updates, day)
  working = applyToWorking(working, day)
  const folder = folderUpdates(working)
  Object.assign(updates, folder)
  working = applyToWorking(working, folder)
  const trip = tripUpdates(working)
  Object.assign(updates, trip)
  return commit(updates)
}

let autoFillToken = ''

export const autoFillMissingPlaces = (entries: Entry[]) => {
  if (!entries.length) {
    return 0
  }
  const token = `${entries.length}:${Object.keys(useLibraryStore.getState().locations || {}).length}`
  if (token === autoFillToken) {
    return 0
  }
  autoFillToken = token
  return fillMissingPlacesFully(entries)
}
