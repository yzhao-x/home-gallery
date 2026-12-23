import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useEntryStore } from '../store/entry-store'
import { useSearchStore } from '../store/search-store'
import { useLibraryStore } from '../library/library-store'
import { addToAlbum, toggleFavorite } from '../albums/album-actions'
import { hidePhotos, ratePhotos } from '../library/photo-actions'
import { entriesForPerson } from '../library/person-entries'
import { moveEntryToTrash } from '../library/trash'
import { exportEntries } from '../library/export-files'
import { FileInfo } from './FileInfo'
import { CompareView } from '../albums/Compare'
import { MenuHost, showMenu } from './Menu'
import { askName, NameDialog } from './NameDialog'
import { ShortcutHelp } from './ShortcutHelp'
import { useUiStore, modeOfPath, type ReelMode } from './ui-store'
import { folderKeyOf } from './folder-tree'
import { FolderIcon, HeartFillIcon, HeartIcon, ImageIcon, InfoSquareIcon, PersonBoxIcon, PlayCircleIcon, SearchIcon, TagIcon, UserBigIcon, UserIcon, GridIcon } from './icons'
import './tonfotos.css'

const MODES = [
  { mode: 'folders', to: '/folders', label: '文件夹' },
  { mode: 'events', to: '/events', label: '事件' },
  { mode: 'memories', to: '/memories', label: '那年今日' },
  { mode: 'calendar', to: '/calendar', label: '日历' },
  { mode: 'locations', to: '/map', label: '地点' },
  { mode: 'albums', to: '/albums', label: '相册' },
  { mode: 'videos', to: '/videos', label: '视频' },
  { mode: 'people', to: '/people', label: '人物' }
] as const

type Hit = { key: string, icon: ReactNode, label: string, count?: number, go: () => void }

const highlight = (text: string, term: string) => {
  const index = text.toLowerCase().indexOf(term.toLowerCase())
  if (index < 0 || !term) {
    return text
  }
  return <>{text.slice(0, index)}<em>{text.slice(index, index + term.length)}</em>{text.slice(index + term.length)}</>
}

const SearchButton = () => {
  const navigate = useNavigate()
  const search = useSearchStore(state => state.search)
  const query = useSearchStore(state => state.query)
  const entries = useEntryStore(state => state.allEntries)
  const people = useLibraryStore(state => state.people)
  const albums = useLibraryStore(state => state.albums)
  const faces = useLibraryStore(state => state.faces)
  const [extended, setExtended] = useState(false)
  const [term, setTerm] = useState('')
  const [cursor, setCursor] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const close = () => {
    setExtended(false)
    setTerm('')
  }

  useEffect(() => {
    if (!extended) {
      return
    }
    const onDown = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) {
        close()
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [extended])

  const hits = useMemo<Hit[]>(() => {
    const value = term.trim().toLowerCase()
    if (!value) {
      return []
    }
    const result: Hit[] = []
    people.filter(person => person.name.toLowerCase().includes(value)).slice(0, 5).forEach(person => {
      result.push({
        key: `p-${person.id}`,
        icon: <UserIcon size={13} />,
        label: person.name,
        count: entriesForPerson(entries, faces, person.id).length,
        go: () => { search({ type: 'query', value: person.name }); navigate('/events') }
      })
    })
    albums.filter(album => album.name.toLowerCase().includes(value)).slice(0, 5).forEach(album => {
      result.push({ key: `a-${album.id}`, icon: <TagIcon size={13} />, label: album.name, count: album.entryIds.length, go: () => navigate(`/albums/${album.id}`) })
    })
    const folders = new Map<string, number>()
    const places = new Map<string, number>()
    entries.forEach(entry => {
      const parts = folderKeyOf(entry).split('/')
      const hit = parts.findLastIndex(part => part.toLowerCase().includes(value))
      if (hit >= 0) {
        const key = parts.slice(0, hit + 1).join('/')
        folders.set(key, (folders.get(key) || 0) + 1)
      }
      const city = entry['city']
      if (city && String(city).toLowerCase().includes(value)) {
        places.set(city, (places.get(city) || 0) + 1)
      }
    })
    ;[...folders.entries()].slice(0, 6).forEach(([key, count]) => {
      result.push({ key: `f-${key}`, icon: <FolderIcon size={13} />, label: key.split('/').pop() || key, count, go: () => navigate(`/folders?path=${encodeURIComponent(key)}`) })
    })
    ;[...places.entries()].slice(0, 4).forEach(([city, count]) => {
      result.push({ key: `c-${city}`, icon: <GridIcon size={13} />, label: city, count, go: () => { search({ type: 'query', value: city }); navigate('/events') } })
    })
    const person = people.find(item => item.name.toLowerCase() === value)
    result.push({
      key: 'q',
      icon: <SearchIcon size={13} />,
      label: person ? `查看「${person.name}」的照片` : `搜索“${term.trim()}”`,
      go: () => { search({ type: 'query', value: person ? person.name : term.trim() }); navigate('/events') }
    })
    return result
  }, [term, people, albums, entries, faces, search, navigate])

  useEffect(() => setCursor(0), [term])

  const pick = (hit: Hit) => {
    hit.go()
    close()
  }

  return (
    <div ref={boxRef} className="tf-hdr-btn tf-has-tip" data-extended={extended ? '' : undefined} data-active={query.type === 'query' && !extended ? '' : undefined}
      onClick={() => { if (!extended) { setExtended(true); setTimeout(() => inputRef.current?.focus(), 50) } }}>
      <SearchIcon />
      <input
        ref={inputRef}
        className="tf-search-field"
        maxLength={100}
        value={term}
        onChange={event => setTerm(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Escape') close()
          if (event.key === 'ArrowDown') { event.preventDefault(); setCursor(value => Math.min(hits.length - 1, value + 1)) }
          if (event.key === 'ArrowUp') { event.preventDefault(); setCursor(value => Math.max(0, value - 1)) }
          if (event.key === 'Enter' && hits[cursor]) pick(hits[cursor])
        }}
      />
      <span className="tf-tip">搜索 (Ctrl+F)</span>
      {extended && hits.length > 0 && (
        <div className="tf-search-results">
          {hits.map((hit, index) => (
            <div key={hit.key} className="tf-search-hit" data-selected={index === cursor ? '' : undefined} onMouseDown={event => { event.preventDefault(); pick(hit) }}>
              {hit.icon}
              <span>{hit.key === 'q' ? hit.label : highlight(hit.label, term.trim())}</span>
              <span className="tf-search-hit-count">{hit.count ?? ''}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const Header = ({ mode }: { mode: ReelMode | 'locations' | 'settings' }) => {
  const navigate = useNavigate()
  const location = useLocation()
  const zoom = useUiStore(state => mode === 'locations' || mode === 'settings' ? 5 : (state.zoom[mode as ReelMode] ?? 5))
  const setZoom = useUiStore(state => state.setZoom)
  const infoOpen = useUiStore(state => state.infoOpen)
  const setInfoOpen = useUiStore(state => state.setInfoOpen)
  const showFaces = useUiStore(state => state.showFaces)
  const setShowFaces = useUiStore(state => state.setShowFaces)
  const selectedId = useUiStore(state => state.selectedId)
  const selected = useEntryStore(state => selectedId ? state.id2Entries[selectedId] : undefined)
  const viewList = useUiStore(state => state.viewList)
  const id2Entries = useEntryStore(state => state.id2Entries)
  const favorites = useLibraryStore(state => state.favorites)
  const favorite = !!selected && favorites.includes(selected.id)
  const reel = mode !== 'locations' && mode !== 'settings'

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
        event.preventDefault()
        setInfoOpen(!useUiStore.getState().infoOpen)
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
        const id = useUiStore.getState().selectedId
        if (id) {
          event.preventDefault()
          toggleFavorite(id)
        }
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        ;(document.querySelector('.tf-tools .tf-has-tip') as HTMLElement | null)?.click()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setInfoOpen])

  const startSlideshow = () => {
    const start = selected || id2Entries[viewList[0]]
    if (start) {
      navigate(`/view/${start.shortId}`, { state: { slideshow: true, listLocation: { pathname: location.pathname, search: location.search, hash: '' } } })
    }
  }

  return (
    <header className="tf-header">
      <nav className="tf-modes">
        {MODES.map(item => (
          <Link key={item.mode} to={item.to} className={`tf-mode${item.mode === mode ? ' active' : ''}`}>{item.label}</Link>
        ))}
      </nav>
      {reel && (
        <div className="tf-zoom">
          <button type="button" className="tf-zoom-btn" title="缩小 (Ctrl + 滚轮向下)" onClick={() => setZoom(mode as ReelMode, zoom + 1)}><ImageIcon size={8} /></button>
          <input type="range" className="tf-zoom-slider" min={-12} max={-5} value={-zoom} onChange={event => setZoom(mode as ReelMode, -Number(event.target.value))} />
          <button type="button" className="tf-zoom-btn" title="放大 (Ctrl + 滚轮向上)" onClick={() => setZoom(mode as ReelMode, zoom - 1)}><ImageIcon size={12} /></button>
        </div>
      )}
      {reel ? (
        <div className="tf-tools">
          <SearchButton />
          <button type="button" className="tf-hdr-btn tf-has-tip" data-active={infoOpen ? '' : undefined} onClick={() => setInfoOpen(!infoOpen)}>
            <InfoSquareIcon /><span className="tf-tip">显示/隐藏文件信息 (Ctrl+P)</span>
          </button>
          {mode === 'people' && (
            <button type="button" className="tf-hdr-btn tf-has-tip" data-active={showFaces ? '' : undefined} onClick={() => setShowFaces(!showFaces)}>
              <PersonBoxIcon /><span className="tf-tip">显示人脸 / 整张照片</span>
            </button>
          )}
          <button type="button" className="tf-hdr-btn tf-has-tip" disabled={!selected} onClick={() => selected && toggleFavorite(selected.id)}>
            {favorite ? <HeartFillIcon /> : <HeartIcon />}<span className="tf-tip">添加到 / 移出收藏 (Ctrl+L)</span>
          </button>
          <button type="button" className="tf-hdr-btn tf-has-tip" disabled={!viewList.length} onClick={startSlideshow}>
            <PlayCircleIcon /><span className="tf-tip">开始 / 停止幻灯片</span>
          </button>
          <button type="button" className="tf-hdr-btn tf-has-tip" onClick={() => navigate('/settings')}>
            <span>设置</span>
          </button>
        </div>
      ) : <div />}
    </header>
  )
}

const BatchBar = () => {
  const picked = useUiStore(state => state.picked)
  const clearPicked = useUiStore(state => state.clearPicked)
  const albums = useLibraryStore(state => state.albums)
  const id2Entries = useEntryStore(state => state.id2Entries)
  if (!picked.length) {
    return null
  }
  const entries = picked.map(id => id2Entries[id]).filter(Boolean)
  const favoriteAll = () => {
    entries.forEach(entry => {
      if (!useLibraryStore.getState().favorites.includes(entry.id)) {
        toggleFavorite(entry.id)
      }
    })
  }
  const addAll = async () => {
    if (!albums.length) {
      const name = await askName('新相册名称', '', '创建')
      if (!name) {
        return
      }
      const album = { id: crypto.randomUUID(), name, entryIds: entries.map(entry => entry.id) }
      useLibraryStore.getState().update(data => ({ ...data, albums: [...data.albums, album] }))
      return
    }
    showMenu({ clientX: window.innerWidth / 2, clientY: 80, preventDefault() {}, stopPropagation() {} } as any, albums.map(album => ({
      label: album.name,
      onClick: () => entries.forEach(entry => addToAlbum(album.id, entry.id))
    })))
  }
  const removeAll = async () => {
    if (!window.confirm(`把选中的 ${entries.length} 张放进回收站？`)) {
      return
    }
    for (const entry of entries) {
      await moveEntryToTrash(entry, { confirmed: true })
    }
    clearPicked()
  }
  return (
    <div className="tf-batch-bar">
      <span>已选 {picked.length} 张</span>
      <button type="button" onClick={favoriteAll}>收藏</button>
      <button type="button" onClick={addAll}>加入相册</button>
      <button type="button" onClick={() => exportEntries(entries)}>导出</button>
      <button type="button" onClick={async () => {
        const name = await askName('标签', '', '添加')
        if (!name) {
          return
        }
        useLibraryStore.getState().update(data => {
          const tags = { ...data.tags }
          entries.forEach(entry => {
            tags[entry.id] = Array.from(new Set([...(tags[entry.id] || []), name]))
          })
          return { ...data, tags }
        })
      }}>标签</button>
      <button type="button" onClick={async () => {
        const value = await askName('拍摄时间，例如 2024-05-01 18:30', '', '保存')
        if (!value) {
          return
        }
        const next = new Date(value.replace(' ', 'T'))
        if (Number.isNaN(next.getTime())) {
          window.alert('这个时间看不懂')
          return
        }
        const iso = next.toISOString()
        useLibraryStore.getState().update(data => {
          const dates = { ...data.dates }
          entries.forEach(entry => { dates[entry.id] = iso })
          return { ...data, dates }
        })
      }}>日期</button>
      <button type="button" onClick={() => {
        useLibraryStore.getState().update(data => {
          const rotations = { ...data.rotations }
          entries.forEach(entry => { rotations[entry.id] = ((rotations[entry.id] || 0) + 270) % 360 })
          return { ...data, rotations }
        })
      }}>左转</button>
      <button type="button" onClick={() => {
        useLibraryStore.getState().update(data => {
          const rotations = { ...data.rotations }
          entries.forEach(entry => { rotations[entry.id] = ((rotations[entry.id] || 0) + 90) % 360 })
          return { ...data, rotations }
        })
      }}>右转</button>
      {picked.length === 2 && <button type="button" onClick={() => useUiStore.getState().setCompareIds(picked)}>对比</button>}
      <button type="button" onClick={() => {
        hidePhotos(entries.map(entry => entry.id))
        clearPicked()
      }}>隐藏</button>
      <button type="button" onClick={() => {
        ratePhotos(entries.map(entry => entry.id), 5)
      }}>五星</button>
      <button type="button" onClick={removeAll}>删除</button>
      <button type="button" onClick={clearPicked}>取消</button>
    </div>
  )
}

const percentOf = (done?: number | null, total?: number | null) => {
  if (!total || total <= 0) {
    return null
  }
  return Math.max(0, Math.min(100, Math.round(((done || 0) / total) * 100)))
}

export const Footer = () => {
  const navigate = useNavigate()
  const progress = useLibraryStore(state => state.status.progress)
  const watching = useLibraryStore(state => state.status.watching)
  const saveError = useLibraryStore(state => state.saveError)
  const total = useLibraryStore(state => state.status.entries)
  const faces = useLibraryStore(state => state.faces)
  const entries = useEntryStore(state => state.allEntries)
  const hasUnknownFaces = useMemo(() => {
    const detected = entries.reduce((sum, entry) => sum + (entry.faces?.length || 0), 0)
    return detected > faces.length
  }, [entries, faces])
  const active = !!progress?.active
  const percent = active ? (percentOf(progress!.overallDone, progress!.overallTotal) ?? percentOf(progress!.done, progress!.total)) : null

  return (
    <footer className="tf-footer">
      {hasUnknownFaces && <UserBigIcon className="tf-status-icon" onClick={() => navigate('/people')} style={{ cursor: 'pointer' }} />}
      {active ? (
        <>
          <span className="tf-progress"><span className="tf-progress-fill" style={{ width: `${percent ?? 30}%` }} /></span>
          <span className="tf-footer-text">正在导入 {progress!.message}</span>
          <div className="tf-process">
            <div>
              <p className="tf-process-title"><span>正在导入</span><span>{percent != null ? `${percent}%` : ''}</span></p>
              <div className="tf-process-row">
                <span className="tf-progress"><span className="tf-progress-fill" style={{ width: `${percent ?? 30}%` }} /></span>
                <span className="tf-process-desc">{progress!.message}</span>
              </div>
            </div>
            <div style={{ borderTop: '1px solid var(--bar-edge-color)', paddingTop: 9.75 }}>
              <p className="tf-process-title"><span>图库</span><span>{total || 0} 张</span></p>
              {progress!.file && <div className="tf-process-row"><span className="tf-process-desc">{progress!.file}</span></div>}
            </div>
          </div>
        </>
      ) : <span className="tf-footer-text">{saveError || (watching === false ? '新照片暂时不会自动进来' : '就绪。')}</span>}
    </footer>
  )
}

export const TonfotosShell = ({ children }: { children: ReactNode }) => {
  const location = useLocation()
  const mode = modeOfPath(location.pathname)
  const infoOpen = useUiStore(state => state.infoOpen)
  const selectedId = useUiStore(state => state.selectedId)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z' || event.shiftKey) {
        return
      }
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"]')) {
        return
      }
      if (useLibraryStore.getState().undo()) {
        event.preventDefault()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (location.pathname.startsWith('/share')) {
    return <>{children}</>
  }
  if (mode === 'view') {
    return (
      <div className="tf">
        {children}
        <Footer />
        <MenuHost />
        <NameDialog />
        <CompareView />
        <ShortcutHelp />
      </div>
    )
  }
  const reelMode = mode ?? 'events'
  return (
    <div className="tf">
      <Header mode={reelMode} />
      {children}
      <BatchBar />
      {infoOpen && selectedId && reelMode !== 'locations' && reelMode !== 'settings' && <FileInfo />}
      <Footer />
      <MenuHost />
      <NameDialog />
      <CompareView />
      <ShortcutHelp />
    </div>
  )
}
