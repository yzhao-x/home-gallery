import type { Entry } from '../store/entry'
import { useLibraryStore } from '../library/library-store'
import { hidePhotos, ratePhotos } from '../library/photo-actions'
import { toggleFavorite, addToAlbum } from '../albums/album-actions'
import { useSearchStore } from '../store/search-store'
import { exportEntries } from '../library/export-files'
import { revealEntry } from '../library/reveal'
import { useUiStore } from './ui-store'
import type { MenuItem } from './Menu'

export const entryMenuItems = (entry: Entry, open: () => void): MenuItem[] => {
  const { favorites, albums } = useLibraryStore.getState()
  const items: MenuItem[] = [
    { label: '打开', onClick: open },
    { label: favorites.includes(entry.id) ? '从收藏中移除' : '添加到收藏', onClick: () => toggleFavorite(entry.id) },
    { label: '找相似照片', onClick: () => {
      useSearchStore.getState().search({ type: 'similar', value: entry.id })
    } },
    { label: '导出这张', onClick: () => exportEntries([entry]) },
    { label: '在访达中显示', onClick: () => revealEntry(entry) },
    { label: '隐藏这张', onClick: () => hidePhotos([entry.id]) },
    { label: '五星', onClick: () => ratePhotos([entry.id], 5) },
    { label: '三星', onClick: () => ratePhotos([entry.id], 3) },
    { label: '清除星级', onClick: () => ratePhotos([entry.id], 0) }
  ]
  const picked = useUiStore.getState().picked
  if (picked.length === 2) {
    items.push({ label: '对比这两张', onClick: () => useUiStore.getState().setCompareIds(picked) })
  }
  if (albums.length) {
    items.push('separator')
    albums.forEach(album => {
      if (!album.entryIds.includes(entry.id)) {
        items.push({ label: `加入相册「${album.name}」`, onClick: () => addToAlbum(album.id, entry.id) })
      }
    })
  }
  return items
}
