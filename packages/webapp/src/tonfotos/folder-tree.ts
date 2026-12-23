import type { Entry } from '../store/entry'

export type FolderNode = {
  key: string
  name: string
  level: number
  parent: FolderNode | null
  children: FolderNode[]
  entries: Entry[]
}

const photosLibraryIndex = (dirs: string[]) => {
  return dirs.findIndex(part => part === 'Photos Library.photoslibrary' || part.endsWith('.photoslibrary'))
}

const partsOf = (entry: Entry) => {
  const file = entry.files?.[0]
  if (!file) {
    return []
  }
  const dirs = (file.filename || '').split('/').filter(Boolean)
  dirs.pop()
  const libraryAt = photosLibraryIndex(dirs)
  if (libraryAt >= 0) {
    return [file.index, ...dirs.slice(0, libraryAt), '照片']
  }
  return [file.index, ...dirs]
}

export const folderKeyOf = (entry: Entry) => partsOf(entry).join('/')

const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

const byDateDesc = (a: Entry, b: Entry) => (a.date || '') < (b.date || '') ? 1 : -1

export const buildFolderTree = (entries: Entry[]) => {
  const roots: FolderNode[] = []
  const byKey = new Map<string, FolderNode>()
  entries.forEach(entry => {
    const parts = partsOf(entry)
    if (!parts.length) {
      return
    }
    let parent: FolderNode | null = null
    let key = ''
    parts.forEach(part => {
      key = key ? `${key}/${part}` : part
      let node = byKey.get(key)
      if (!node) {
        node = { key, name: part, level: 0, parent, children: [], entries: [] }
        byKey.set(key, node)
        if (parent) {
          parent.children.push(node)
        } else {
          roots.push(node)
        }
      }
      parent = node
    })
    parent!.entries.push(entry)
  })

  const finish = (node: FolderNode, level: number, compress: boolean): FolderNode => {
    let current = node
    if (compress) {
      while (!current.entries.length && current.children.length === 1) {
        const child = current.children[0]
        current = { ...child, name: `${current.name} / ${child.name}` }
      }
    }
    current.level = level
    current.entries.sort(byDateDesc)
    current.children = current.children
      .sort((a, b) => collator.compare(a.name, b.name))
      .map(child => {
        const done = finish(child, level + 1, true)
        done.parent = current
        return done
      })
    return current
  }

  const tree = roots.sort((a, b) => collator.compare(a.name, b.name)).map(root => finish(root, 0, false))
  const index = new Map<string, FolderNode>()
  const groups: FolderNode[] = []
  const walk = (node: FolderNode) => {
    index.set(node.key, node)
    if (node.entries.length) {
      groups.push(node)
    }
    node.children.forEach(walk)
  }
  tree.forEach(walk)
  return { tree, index, groups }
}

export const firstGroupIn = (node: FolderNode): FolderNode | null => {
  if (node.entries.length) {
    return node
  }
  for (const child of node.children) {
    const found = firstGroupIn(child)
    if (found) {
      return found
    }
  }
  return null
}

export const nodeForKey = (index: Map<string, FolderNode>, key: string) => {
  let current = key
  while (current) {
    const node = index.get(current)
    if (node) {
      return node
    }
    current = current.split('/').slice(0, -1).join('/')
  }
  return null
}
