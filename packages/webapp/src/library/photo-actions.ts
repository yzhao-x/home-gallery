import { useLibraryStore } from './library-store'

export const hidePhotos = (ids: string[]) => {
  const next = ids.filter(Boolean)
  if (!next.length) {
    return
  }
  useLibraryStore.getState().update(data => ({
    ...data,
    hiddenPhotos: Array.from(new Set([...(data.hiddenPhotos || []), ...next]))
  }))
}

export const unhidePhoto = (id: string) => {
  useLibraryStore.getState().update(data => ({
    ...data,
    hiddenPhotos: (data.hiddenPhotos || []).filter(item => item !== id)
  }))
}

export const ratePhotos = (ids: string[], rating: number) => {
  const next = ids.filter(Boolean)
  if (!next.length) {
    return
  }
  useLibraryStore.getState().update(data => {
    const ratings = { ...(data.ratings || {}) }
    next.forEach(id => {
      if (rating > 0) {
        ratings[id] = rating
      } else {
        delete ratings[id]
      }
    })
    return { ...data, ratings }
  })
}

export const toggleRating = (id: string, value: number) => {
  const current = useLibraryStore.getState().ratings?.[id] || 0
  ratePhotos([id], current === value ? 0 : value)
}
