import React, { useEffect, useRef } from 'react'
import { useLoadDatabase } from "./useLoadDatabase";
import { useLoadEvents } from "./useLoadEvents";
import { useSearchFilter } from './useSearchFilter';
import { useEnsureLibrary, useLibraryStore } from '../library/library-store';
import { useEntryStore } from '../store/entry-store';
import { applyQuarkAnalysis, syncQuarkLibrary } from '../quark/quark-library';
import { useVisionStore } from '../library/vision-store';
import { fetchAll } from '../api/ApiService';
import { useOnEntries } from './useOnEntries';
import { startQualityScan } from '../library/quality-store';
import { autoConfirmHighFacesInBackground } from '../people/face-actions';
import { autoFillMissingPlaces } from '../library/fill-place';

const LoadDatabaseAndEvents : React.FC<{children: React.ReactNode}> = ({children}) => {
  useLoadEvents()
  useLoadDatabase()
  useSearchFilter()
  useEnsureLibrary()
  const onEntries = useOnEntries()
  const allEntries = useEntryStore(state => state.allEntries)
  const updated = useLibraryStore(state => state.status.updated)
  const importing = useLibraryStore(state => state.status.importing)
  const libraryLoaded = useLibraryStore(state => state.loaded)
  const people = useLibraryStore(state => state.people)
  const faces = useLibraryStore(state => state.faces)
  const seenUpdated = useRef<string | null>(null)
  useEffect(() => {
    if (!updated || importing) {
      return
    }
    if (seenUpdated.current && seenUpdated.current !== updated) {
      fetchAll([1000, 2000, 4000, 8000, 16000, 32000], onEntries).catch(() => {})
    }
    seenUpdated.current = updated
  }, [updated, importing, onEntries])
  useEffect(() => {
    if (allEntries.length) {
      startQualityScan(allEntries)
    }
  }, [allEntries.length])
  useEffect(() => {
    if (!libraryLoaded || !allEntries.length || !people.length) {
      return
    }
    const timer = window.setTimeout(() => {
      autoConfirmHighFacesInBackground(allEntries).catch(() => {})
    }, 600)
    return () => window.clearTimeout(timer)
  }, [libraryLoaded, allEntries, people, faces])
  useEffect(() => {
    if (!libraryLoaded || allEntries.length < 200) {
      return
    }
    let last = 0
    let stable = 0
    const timer = window.setInterval(() => {
      const count = useEntryStore.getState().allEntries.length
      if (count && count === last) {
        stable += 1
      } else {
        stable = 0
        last = count
      }
      if (stable >= 2) {
        window.clearInterval(timer)
        autoFillMissingPlaces(useEntryStore.getState().allEntries)
      }
    }, 1200)
    return () => window.clearInterval(timer)
  }, [libraryLoaded, allEntries.length])
  useEffect(() => {
    let cancel = false
    let placesCached = -1
    const loadPlaces = () => {
      fetch('/api/library/places/status')
        .then(response => response.ok ? response.json() : null)
        .then(status => {
          const cached = Number(status?.cached)
          if (placesCached >= 0 && Number.isFinite(cached) && cached === placesCached && !status?.active) {
            return null
          }
          if (Number.isFinite(cached)) {
            placesCached = cached
          }
          return fetch('/api/library/places').then(response => response.ok ? response.json() : null)
        })
        .then(data => {
          if (!cancel && data && typeof data === 'object') {
            useEntryStore.getState().setPlaces(data)
          }
        })
        .catch(() => {})
    }
    fetch('/api/library/places/fill', { method: 'POST' }).catch(() => {})
    let placesTimer = 0
    let visionTimer = 0
    let quarkTimer = 0
    const schedulePlaces = (delay: number) => {
      placesTimer = window.setTimeout(() => {
        fetch('/api/library/places/status').then(response => response.ok ? response.json() : null).then(status => {
          if (cancel) {
            return
          }
          loadPlaces()
          schedulePlaces(status?.active ? 8000 : 30000)
        }).catch(() => {
          if (!cancel) {
            schedulePlaces(30000)
          }
        })
      }, delay)
    }
    loadPlaces()
    schedulePlaces(8000)
    fetch('/api/library/vision/fill', { method: 'POST' }).catch(() => {})
    const loadVision = () => useVisionStore.getState().load()
    const scheduleVision = (delay: number) => {
      visionTimer = window.setTimeout(() => {
        loadVision().finally(() => {
          if (!cancel) {
            scheduleVision(useVisionStore.getState().message ? 8000 : 30000)
          }
        })
      }, delay)
    }
    loadVision()
    scheduleVision(8000)
    const loadQuark = () => {
      syncQuarkLibrary()
        .then(() => applyQuarkAnalysis())
        .catch(() => {})
    }
    const scheduleQuark = (delay: number) => {
      quarkTimer = window.setTimeout(() => {
        applyQuarkAnalysis().then(next => {
          if (!cancel) {
            scheduleQuark(next?.active ? 6000 : 15000)
          }
        }).catch(() => {
          if (!cancel) {
            scheduleQuark(15000)
          }
        })
      }, delay)
    }
    loadQuark()
    scheduleQuark(6000)
    fetch('/api/library/photos-assets')
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!cancel && Array.isArray(data?.ids)) {
          useEntryStore.getState().setPhotosAssets(data.ids)
        }
      })
      .catch(() => {})
    return () => {
      cancel = true
      window.clearTimeout(placesTimer)
      window.clearTimeout(quarkTimer)
      window.clearTimeout(visionTimer)
    }
  }, [])

  return (
    <>
      {children}
    </>
  )
}

export default LoadDatabaseAndEvents