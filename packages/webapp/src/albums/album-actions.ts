import { useLibraryStore } from '../library/library-store'

export const addToAlbum = (albumId: string, entryId: string) => {
  useLibraryStore.getState().update(data => ({
    ...data,
    albums: data.albums.map(album => album.id === albumId && !album.entryIds.includes(entryId)
      ? { ...album, entryIds: [...album.entryIds, entryId] }
      : album)
  }))
}

export const toggleFavorite = (entryId: string) => {
  useLibraryStore.getState().update(data => ({
    ...data,
    favorites: data.favorites.includes(entryId)
      ? data.favorites.filter(item => item !== entryId)
      : [...data.favorites, entryId]
  }))
}
