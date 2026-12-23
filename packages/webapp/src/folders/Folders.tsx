import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useEntryStore } from '../store/entry-store'
import { useLibraryStore } from '../library/library-store'
import { Reel, type ReelGroup, type ReelHandle } from '../tonfotos/Reel'
import { buildFolderTree, firstGroupIn, folderKeyOf, nodeForKey, type FolderNode } from '../tonfotos/folder-tree'
import { sourceDirOf } from '../tonfotos/FileInfo'
import { showMenu, type MenuItem } from '../tonfotos/Menu'
import { ChevronRightIcon, FolderIcon, GridIcon, MinusSquareIcon, PlusCircleIcon, PlusSquareIcon, ThreeDotsVerticalIcon, XCircleIcon } from '../tonfotos/icons'
import { QuarkPanel } from './QuarkPanel'
import { applyQuarkAnalysis, isQuarkEntry, QUARK_ROOT, syncQuarkLibrary } from '../quark/quark-library'
import { moveEntryToTrash } from '../library/trash'
import { localDate } from '../utils/local-date'

const expandedMemory = new Set<string>()

const dayTitle = (value?: string) => {
  const date = localDate(value)
  if (!date) {
    return '未注明日期'
  }
  return `${date.year}年${Number(date.month)}月${Number(date.day)}日`
}

const dayKeyOf = (value?: string) => localDate(value)?.key || 'unknown'
const groupIdOf = (folderKey: string, day: string) => `${folderKey}::${day}`
const folderKeyOfGroup = (groupId: string) => groupId.split('::')[0]
const folderKeyOfItem = (key: string | undefined, id: string) => {
  if (key?.endsWith(`|${id}`)) {
    return key.slice(0, -(id.length + 1))
  }
  return key?.split('|')[0] || ''
}

type DesktopBridge = {
  pickFolder?: () => Promise<string | null>
}

const desktopBridge = () => (window as Window & { homeGallery?: DesktopBridge }).homeGallery

const nearestVisible = (node: FolderNode | null, open: Set<string>) => {
  let current = node
  while (current) {
    let parent = current.parent
    let shown = true
    while (parent) {
      if (!open.has(parent.key)) {
        shown = false
        break
      }
      parent = parent.parent
    }
    if (shown) {
      return current
    }
    current = current.parent
  }
  return null
}

export const Folders = () => {
  const entries = useEntryStore(state => state.allEntries)
  const sources = useLibraryStore(state => state.status.sources)
  const watching = useLibraryStore(state => state.status.watching)
  const refreshStatus = useLibraryStore(state => state.refreshStatus)
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const [quarkLoggedIn, setQuarkLoggedIn] = useState(false)
  const [quarkReady, setQuarkReady] = useState(false)
  const [quarkError, setQuarkError] = useState('')
  const quarkEntries = useMemo(() => entries.filter(entry => isQuarkEntry(entry)), [entries])
  const { tree, index, groups: folderGroups } = useMemo(() => buildFolderTree(entries), [entries])
  const [expanded, setExpanded] = useState(() => new Set(expandedMemory))
  const [selected, setSelected] = useState<string | null>(null)
  const [pathPrompt, setPathPrompt] = useState(false)
  const [pathValue, setPathValue] = useState('')
  const [picking, setPicking] = useState(false)
  const reelRef = useRef<ReelHandle>(null)
  const navRef = useRef<HTMLElement>(null)
  const fromNav = useRef(0)
  const pendingPath = useRef('')
  const primedDays = useRef(false)
  const userChose = useRef(false)
  const [openDays, setOpenDays] = useState<Set<string>>(new Set())
  const [anchorGroup, setAnchorGroup] = useState('')

  useEffect(() => {
    if (!quarkLoggedIn) {
      setQuarkError('')
      return
    }
    let cancelled = false
    syncQuarkLibrary().then(catalog => {
      if (!cancelled && catalog) {
        setQuarkError('')
        setExpanded(current => new Set([...current, QUARK_ROOT, `${QUARK_ROOT}/${catalog.album}`]))
        applyQuarkAnalysis().catch(() => {})
      }
    }).catch(err => {
      if (!cancelled) {
        setQuarkError(err instanceof Error ? err.message : '没有读到夸克相片')
      }
    })
    return () => {
      cancelled = true
    }
  }, [quarkLoggedIn])

  useEffect(() => {
    expandedMemory.clear()
    expanded.forEach(key => expandedMemory.add(key))
  }, [expanded])

  const expandTo = (node: FolderNode | null) => {
    const keys: string[] = []
    let parent = node?.parent
    while (parent) {
      keys.push(parent.key)
      parent = parent.parent
    }
    if (keys.some(key => !expanded.has(key))) {
      setExpanded(current => new Set([...current, ...keys]))
    }
  }

  const expandDay = useCallback((id: string) => {
    setOpenDays(current => current.has(id) ? current : new Set(current).add(id))
  }, [])

  const toggleDay = (id: string) => {
    setOpenDays(current => {
      const next = new Set(current)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const newestDayId = (node: FolderNode | null) => {
    const group = node ? firstGroupIn(node) : null
    const newest = group?.entries[0]
    return group && newest ? groupIdOf(group.key, dayKeyOf(newest.date)) : ''
  }

  const goTo = (node: FolderNode) => {
    setSelected(node.key)
    const id = newestDayId(node)
    if (id) {
      fromNav.current = Date.now()
      expandDay(id)
      setAnchorGroup(id)
      reelRef.current?.scrollToGroup(id)
    }
  }

  useEffect(() => {
    const path = params.get('path')
    if (path) {
      pendingPath.current = path
    }
  }, [params])

  useEffect(() => {
    const path = pendingPath.current
    if (!path || !index.size) {
      return
    }
    const node = nodeForKey(index, path)
    if (!node) {
      if (quarkReady && (!quarkLoggedIn || quarkEntries.length || quarkError)) {
        pendingPath.current = ''
        if (params.get('path')) {
          setParams({}, { replace: true })
        }
      }
      return
    }
    expandTo(node)
    goTo(node)
    pendingPath.current = ''
    if (params.get('path')) {
      setParams({}, { replace: true })
    }
  }, [params, index, folderGroups, quarkLoggedIn, quarkReady, quarkEntries.length, quarkError])

  const addDir = async (dir: string) => {
    const response = await fetch('api/library/sources', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dir })
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      window.alert(body.error?.message || '没有加上这个目录')
      return
    }
    const root = dir.split('/').filter(Boolean).pop()
    if (root) {
      updateHidden(data => data.hiddenFolders.filter(item => item.key !== root && !item.key.startsWith(`${root}/`)))
    }
    refreshStatus()
  }

  const pick = async () => {
    if (picking) {
      return
    }
    setPicking(true)
    try {
      const bridge = desktopBridge()
      if (bridge?.pickFolder) {
        const dir = await bridge.pickFolder()
        if (dir) {
          await addDir(dir)
        }
        return
      }
      const response = await fetch('api/library/sources/pick', { method: 'POST' })
      const body = await response.json().catch(() => ({}))
      if (body.cancelled) {
        setPathPrompt(true)
        return
      }
      if (!response.ok) {
        window.alert(body.error?.message || '没有加上这个目录')
        return
      }
      refreshStatus()
    } catch {
      window.alert('图库服务没有响应。请退出 Home Gallery 后重新打开。')
    } finally {
      setPicking(false)
    }
  }

  const isQuarkNode = (node: FolderNode) => node.key === QUARK_ROOT || node.key.startsWith(`${QUARK_ROOT}/`)

  const sourceFor = (node: FolderNode) => {
    const root = node.key.split('/')[0]
    return sources.find(source => source.index === root)
      || sources.find(source => source.dir.split('/').filter(Boolean).pop() === root)
  }

  const folderPath = (node: FolderNode) => {
    const source = sourceFor(node)
    if (!source) {
      return sourceDirOf(node.key.split('/')[0], sources)
    }
    const relative = node.key.split('/').slice(1).join('/')
    return relative ? `${source.dir}/${relative}` : source.dir
  }

  const updateHidden = (pick: (data: { hiddenFolders: { key: string }[] }) => { key: string }[]) => {
    useLibraryStore.getState().update(data => ({ ...data, hiddenFolders: pick(data) }))
  }

  const deleteFolder = async (node: FolderNode) => {
    if (isQuarkNode(node)) {
      return
    }
    const dir = folderPath(node)
    if (!window.confirm(`从图库去掉「${node.name}」？\n${dir}\n磁盘上的照片不会删除。`)) {
      return
    }
    if (sourceFor(node)) {
      const response = await fetch('api/library/folders/remove', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ dir })
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        window.alert(body.error?.message || '没有去掉这个文件夹')
        return
      }
    }
    updateHidden(data => data.hiddenFolders.some(item => item.key === node.key) ? data.hiddenFolders : [...data.hiddenFolders, { key: node.key }])
    const prefix = node.key
    useEntryStore.getState().removeEntries(entries.filter(entry => {
      const key = folderKeyOf(entry)
      return key === prefix || key.startsWith(`${prefix}/`)
    }))
    if (selected === node.key || selected?.startsWith(`${node.key}/`)) {
      setSelected(null)
    }
    refreshStatus()
  }

  const menuFor = (node: FolderNode): MenuItem[] => {
    if (isQuarkNode(node)) {
      return [
        { label: '复制路径', onClick: () => navigator.clipboard?.writeText(node.key) }
      ]
    }
    const fullPath = folderPath(node)
    return [
      { label: '复制路径', onClick: () => navigator.clipboard?.writeText(fullPath) },
      'separator',
      { label: '添加文件夹…', onClick: pick },
      { label: '删除文件夹', onClick: () => deleteFolder(node) }
    ]
  }

  const removeQuarkEntry = async (entry: { id: string, hash?: string, files?: { filename?: string }[] }) => {
    await moveEntryToTrash(entry as any)
  }

  const dayGroups = useMemo(() => folderGroups.flatMap(node => {
    const days = new Map<string, typeof node.entries>()
    node.entries.forEach(entry => {
      const key = dayKeyOf(entry.date)
      const list = days.get(key) || []
      list.push(entry)
      days.set(key, list)
    })
    return [...days.entries()].map(([day, items]) => ({ node, day, items, id: groupIdOf(node.key, day) }))
  }), [folderGroups])

  useEffect(() => {
    if (!dayGroups.length || !quarkReady) {
      return
    }
    if (quarkLoggedIn && !quarkEntries.length && !quarkError) {
      return
    }
    if (!entries.some(entry => !entry.id.startsWith('quark:'))) {
      return
    }
    const pictures = [...index.values()].find(node => node.name === 'Pictures' || node.key === 'Pictures' || node.key.endsWith('/Pictures'))
    const firstLocal = dayGroups.find(group => !group.node.key.startsWith('夸克') && group.node.key !== 'quark')
    const startNode = pictures || firstLocal?.node
    const start = startNode ? dayGroups.find(group => group.node.key === startNode.key || group.node.key.startsWith(`${startNode.key}/`)) : firstLocal
    if (!primedDays.current) {
      primedDays.current = true
      setOpenDays(current => current.size ? current : new Set([start?.id || dayGroups[0].id]))
    }
    if (userChose.current || params.get('path') || pendingPath.current || !startNode) {
      return
    }
    if ((location.state as { id?: string } | null)?.id) {
      return
    }
    expandTo(startNode)
    setExpanded(current => current.has(startNode.key) ? current : new Set(current).add(startNode.key))
    goTo(startNode)
  }, [dayGroups, quarkReady, quarkLoggedIn, quarkEntries.length, quarkError, index, params, location.state])

  useEffect(() => {
    const state = location.state as { id?: string, key?: string } | null
    if (!state?.id) {
      return
    }
    const entry = entries.find(item => item.id === state.id)
    if (!entry) {
      return
    }
    const folderKey = folderKeyOfItem(state.key, entry.id) || folderKeyOf(entry)
    expandDay(groupIdOf(folderKey, dayKeyOf(entry.date)))
  }, [location.state, entries, expandDay])

  const groups: ReelGroup[] = useMemo(() => dayGroups.map(({ node, items, id }) => {
    const open = openDays.has(id)
    return {
      id,
      title: dayTitle(items[0]?.date),
      subtitle: node.key.replace(/\/照片$/, ' · 照片').replace(/^Pictures\/照片$/, '照片'),
      collapsed: !open,
      onHeaderClick: () => toggleDay(id),
      lead: <button type="button" className="tf-group-menu" onClick={event => { event.stopPropagation(); showMenu(event, menuFor(node)) }}><ThreeDotsVerticalIcon /></button>,
      count: items.length,
      items: items.map(entry => {
        const quark = entry.id.startsWith('quark:')
        return {
          key: `${node.key}|${entry.id}`,
          entry,
          onDelete: quark ? () => removeQuarkEntry(entry) : undefined
        }
      })
    }
  }), [dayGroups, openDays, sources])

  const onActiveGroup = (key: string) => {
    if (anchorGroup || Date.now() - fromNav.current < 1800) {
      return
    }
    const node = nearestVisible(index.get(folderKeyOfGroup(key)) || null, expanded)
    if (node && node.key !== selected) {
      setSelected(node.key)
    }
  }

  const onUserInteract = () => {
    userChose.current = true
    setAnchorGroup('')
  }

  const toggleNode = (event: { preventDefault: () => void, stopPropagation: () => void }, key: string) => {
    event.preventDefault()
    event.stopPropagation()
    userChose.current = true
    setAnchorGroup('')
    setExpanded(current => {
      const next = new Set(current)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
    setSelected(key)
  }

  useEffect(() => {
    if (!selected) {
      return
    }
    navRef.current?.querySelector(`[data-key="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const renderNode = (node: FolderNode) => {
    const open = expanded.has(node.key)
    const hasChildren = node.children.length > 0
    return (
      <div key={node.key}>
        <label
          className="tf-nav-item"
          data-key={node.key}
          data-level={node.level}
          data-selected={selected === node.key ? '' : undefined}
          title={node.key}
          onMouseDown={() => { userChose.current = true; goTo(node) }}
          onContextMenu={event => showMenu(event, menuFor(node))}
        >
          {hasChildren && (
            <button
              type="button"
              className="tf-nav-collapse"
              data-open={open ? '' : undefined}
              aria-label={open ? '收起' : '展开'}
              onMouseDown={event => toggleNode(event, node.key)}
            ><ChevronRightIcon /></button>
          )}
          {node.entries.length && node.level > 0 ? <GridIcon className="tf-nav-icon" /> : <FolderIcon className="tf-nav-icon" />}
          <span>{node.name}</span>
          {!isQuarkNode(node) && (
            <button
              type="button"
              className="tf-nav-delete"
              title="删除文件夹"
              onMouseDown={event => { event.preventDefault(); event.stopPropagation() }}
              onClick={event => { event.preventDefault(); event.stopPropagation(); deleteFolder(node) }}
            ><XCircleIcon size={12} /></button>
          )}
        </label>
        {hasChildren && open && node.children.map(renderNode)}
      </div>
    )
  }

  const allKeys = () => [...index.values()].filter(node => node.children.length).map(node => node.key)

  return (
    <>
      <nav className="tf-nav" ref={navRef} tabIndex={0}>
        <div className="tf-nav-header">
          <h3>照片</h3>
          <button type="button" className="tf-nav-option" title="全部收起" onClick={() => setExpanded(new Set())}><MinusSquareIcon /></button>
          <button type="button" className="tf-nav-option" title="全部展开" onClick={() => setExpanded(new Set(allKeys()))}><PlusSquareIcon /></button>
          <button type="button" className="tf-nav-option" data-always title="添加文件夹" disabled={picking} onClick={pick}><PlusCircleIcon /></button>
        </div>
        {pathPrompt && (
          <form className="tf-nav-add" onSubmit={async event => {
            event.preventDefault()
            const dir = pathValue.trim()
            if (!dir) {
              return
            }
            await addDir(dir)
            setPathPrompt(false)
            setPathValue('')
          }}>
            <input className="tf-nav-edit" autoFocus placeholder="粘贴文件夹路径" value={pathValue} onChange={event => setPathValue(event.target.value)} />
            <button type="submit">添加</button>
          </form>
        )}
        <QuarkPanel onChange={loggedIn => { setQuarkLoggedIn(loggedIn); setQuarkReady(true) }} />
        {quarkLoggedIn && !quarkEntries.length && !quarkError && (
          <label className="tf-nav-item" data-level={0}>
            <FolderIcon className="tf-nav-icon" />
            <span>正在读取夸克网盘…</span>
          </label>
        )}
        {quarkError && (
          <label className="tf-nav-item" data-level={0}>
            <FolderIcon className="tf-nav-icon" />
            <span>{quarkError}</span>
          </label>
        )}
        {tree.map(renderNode)}
      </nav>
      <section className="tf-section">
        {!sources.length && !entries.length && !quarkEntries.length ? (
          <div className="tf-banner">
            <FolderIcon size={80} />
            <h1>添加照片文件夹</h1>
            <h4>照片留在原来的位置，不会被移动或复制</h4>
            <button type="button" className="tf-button" onClick={pick}>添加文件夹…</button>
          </div>
        ) : (
          <Reel
            ref={reelRef}
            mode="folders"
            groups={groups}
            onActiveGroup={onActiveGroup}
            anchorGroup={anchorGroup || undefined}
            onUserInteract={onUserInteract}
            top={entries.length ? <div className="tf-page-note">{entries.length} 张照片 · {watching === false ? '新照片暂时不会自动进来' : '文件夹有新照片时会自动进来'}</div> : undefined}
          />
        )}
      </section>
    </>
  )
}
