import { fileKey, useLibraryStore, type TrashItem } from './library-store'
import { useEntryStore } from '../store/entry-store'
import { isQuarkEntry, quarkFidOf, syncQuarkLibrary } from '../quark/quark-library'
import type { Entry } from '../store/entry'

const fileOf = (entry: Entry) => (entry.files || []).find(file => file.type === 'video' || file.type === 'image' || file.type === 'rawImage') || entry.files?.[0]

export const trashItems = () => useLibraryStore.getState().trash || []

export const moveEntryToTrash = async (entry: Entry, options?: { confirmed?: boolean }) => {
  const file = fileOf(entry)
  if (!file) {
    return false
  }
  const name = (file.filename || '').split('/').pop() || entry.id
  if (isQuarkEntry(entry)) {
    if (!options?.confirmed && !window.confirm(`把这张放进回收站？\n${name}\n清空回收站后才会从夸克网盘删除。`)) {
      return false
    }
    const item: TrashItem = {
      id: `quark-${entry.id}-${Date.now()}`,
      entryId: entry.id,
      name,
      kind: 'quark',
      fid: quarkFidOf(entry),
      deletedAt: new Date().toISOString()
    }
    useLibraryStore.getState().update(data => ({ ...data, trash: [...(data.trash || []), item] }), { undo: false })
    useEntryStore.getState().removeEntries([entry])
    return true
  }
  const inPhotos = String(file.filename).includes('Photos Library.photoslibrary/')
  const prompt = inPhotos
    ? `从「照片」和 iCloud 删除这张？\n会先放进「照片」的最近删除。`
    : `把这张放进回收站？\n${file.filename}\n之后可以在回收站里恢复。`
  if (!options?.confirmed && !window.confirm(prompt)) {
    return false
  }
  const response = await fetch('api/library/files/remove', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ index: file.index, filename: file.filename })
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    window.alert(body?.error?.message || '没有删掉这个文件')
    return false
  }
  const key = fileKey(entry.id, file.index, file.filename)
  const item: TrashItem = {
    id: `${entry.id}-${Date.now()}`,
    entryId: entry.id,
    name,
    kind: inPhotos ? 'photos' : 'local',
    index: file.index,
    filename: file.filename,
    trashId: body?.trashId,
    deletedAt: new Date().toISOString()
  }
  useLibraryStore.getState().update(data => {
    const removedFiles = data.removedFiles || []
    return {
      ...data,
      removedFiles: removedFiles.includes(key) ? removedFiles : [...removedFiles, key],
      trash: [...(data.trash || []), item]
    }
  }, { undo: false })
  useEntryStore.getState().setHiddenFiles(useLibraryStore.getState().removedFiles || [])
  return true
}

export const restoreTrashItem = async (item: TrashItem) => {
  if (item.kind === 'photos') {
    window.alert('这张已经交给「照片」的最近删除。请打开「照片」，在最近删除里恢复。')
    return false
  }
  if (item.kind === 'quark') {
    useLibraryStore.getState().update(data => ({ ...data, trash: (data.trash || []).filter(entry => entry.id !== item.id) }), { undo: false })
    await syncQuarkLibrary().catch(() => {})
    return true
  }
  if (!item.index || !item.filename || !item.trashId) {
    window.alert('这件回收站记录不完整，没法恢复')
    return false
  }
  const response = await fetch('api/library/files/restore', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ index: item.index, filename: item.filename, trashId: item.trashId })
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    window.alert(body?.error?.message || '没有恢复这个文件')
    return false
  }
  const key = fileKey(item.entryId, item.index, item.filename)
  useLibraryStore.getState().update(data => ({
    ...data,
    removedFiles: (data.removedFiles || []).filter(entry => entry !== key),
    trash: (data.trash || []).filter(entry => entry.id !== item.id)
  }), { undo: false })
  useEntryStore.getState().setHiddenFiles(useLibraryStore.getState().removedFiles || [])
  return true
}

export const purgeTrashItem = async (item: TrashItem) => {
  if (item.kind === 'quark' && item.fid) {
    const response = await fetch('/api/library/quark/remove', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fid: item.fid })
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      window.alert(data.error?.message || '没有从夸克网盘删掉这个文件')
      return false
    }
  } else if (item.kind === 'local' && item.trashId) {
    const response = await fetch('api/library/files/purge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ trashId: item.trashId })
    })
    if (!response.ok) {
      window.alert('没有彻底删除这个文件')
      return false
    }
  }
  useLibraryStore.getState().update(data => ({ ...data, trash: (data.trash || []).filter(entry => entry.id !== item.id) }), { undo: false })
  return true
}
