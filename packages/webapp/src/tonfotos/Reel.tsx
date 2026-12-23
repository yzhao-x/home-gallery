import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { previewUrlForEntry } from '../utils/preview'
import { useLibraryStore } from '../library/library-store'
import { useUiStore, type ReelMode } from './ui-store'
import { localDate } from '../utils/local-date'
import { showMenu } from './Menu'
import { OkSticker, PlayIcon, QuestionSticker, XCircleFillIcon, HeartFillIcon, ChevronRightIcon } from './icons'
import { faceStyle } from './face-style'
import { groupWindow, photoBox, smallFont } from './reel-layout'
import { entryMenuItems } from './reel-menu'
import { Thumb } from './Thumb'
import type { ReelGroup, ReelHandle, ReelItem } from './reel-types'

export type { FaceBox, ReelGroup, ReelHandle, ReelItem } from './reel-types'
export { faceStyle } from './face-style'
export { entryMenuItems } from './reel-menu'

type ReelProps = {
  mode: ReelMode
  groups: ReelGroup[]
  onActiveGroup?: (id: string) => void
  top?: ReactNode
  empty?: ReactNode
  anchorGroup?: string
  onUserInteract?: () => void
}

const scrollMemory = new Map<string, number>()

const fileName = (entry: ReelItem['entry']) => (entry.files?.[0]?.filename || '').split('/').pop() || ''

const photoLabel = (entry: ReelItem['entry'], showFilenames: boolean) => {
  const name = fileName(entry)
  if (showFilenames) {
    return name
  }
  if (/^[0-9A-F-]{16,}/i.test(name) || /_cvt_t\d+/i.test(name) || /\.thm$/i.test(name)) {
    const date = localDate(entry.date)
    return date ? `${Number(date.month)}月${Number(date.day)}日` : ''
  }
  return name
}

export const Reel = forwardRef<ReelHandle, ReelProps>(({ mode, groups, onActiveGroup, top, empty, anchorGroup, onUserInteract }, ref) => {
  const location = useLocation()
  const navigate = useNavigate()
  const zoom = useUiStore(state => state.zoom[mode] ?? 5)
  const showFilenames = useUiStore(state => state.showFilenames)
  const selectedId = useUiStore(state => state.selectedId)
  const selectedKey = useUiStore(state => state.selectedKey)
  const selectItem = useUiStore(state => state.selectItem)
  const picked = useUiStore(state => state.picked)
  const togglePicked = useUiStore(state => state.togglePicked)
  const setPicked = useUiStore(state => state.setPicked)
  const clearPicked = useUiStore(state => state.clearPicked)
  const pickedSet = useMemo(() => new Set(picked), [picked])
  const favorites = useLibraryStore(state => state.favorites)
  const reelRef = useRef<HTMLDivElement>(null)
  const groupRefs = useRef(new Map<string, HTMLDivElement>())
  const [width, setWidth] = useState(800)
  const [viewport, setViewport] = useState(800)
  const [scrollTop, setScrollTop] = useState(0)
  const [heightTick, setHeightTick] = useState(0)
  const heightsRef = useRef(new Map<string, number>())
  const offsetsRef = useRef<number[]>([])
  const groupsRef = useRef(groups)
  groupsRef.current = groups
  const activeRef = useRef<string | null>(null)
  const memoryKey = `${location.pathname}${location.search}`
  const scrollToGroupRef = useRef<(id: string, smooth?: boolean) => void>(() => {})

  const flat = useMemo(() => groups.flatMap(group => group.items), [groups])
  const setViewList = useUiStore(state => state.setViewList)
  const setViewKeys = useUiStore(state => state.setViewKeys)
  const lastIndex = useRef(0)
  useEffect(() => {
    setViewList(flat.map(item => item.entry.id))
    setViewKeys(flat.map(item => item.key))
  }, [flat, setViewList, setViewKeys])
  const knownKeys = useRef(new Set<string>())
  useEffect(() => {
    if (!location.pathname.startsWith('/duplicates')) {
      return
    }
    const present = selectedKey && flat.some(item => item.key === selectedKey)
    if (selectedKey && !present && knownKeys.current.has(selectedKey) && flat.length) {
      const next = flat[Math.min(lastIndex.current, flat.length - 1)]
      selectItem(next.key, next.entry.id)
    }
    knownKeys.current = new Set(flat.map(item => item.key))
  }, [flat, selectedKey, selectItem, location.pathname])
  const favoriteSet = useMemo(() => new Set(favorites), [favorites])

  useLayoutEffect(() => {
    const node = reelRef.current
    if (!node) {
      return
    }
    setWidth(node.clientWidth)
    setViewport(node.clientHeight)
    const observer = new ResizeObserver(() => {
      setWidth(node.clientWidth)
      setViewport(node.clientHeight)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    heightsRef.current.clear()
    setHeightTick(tick => tick + 1)
  }, [width, zoom])

  const returnToken = (() => {
    const state = location.state as { id?: string, key?: string } | null
    return state?.id ? `${state.key || ''}|${state.id}` : ''
  })()
  const revealedToken = useRef('')
  useEffect(() => {
    const node = reelRef.current
    return () => {
      if (node) {
        scrollMemory.set(memoryKey, node.scrollTop)
      }
    }
  }, [memoryKey])
  useLayoutEffect(() => {
    if (returnToken || anchorGroup) {
      return
    }
    const node = reelRef.current
    const saved = scrollMemory.get(memoryKey)
    if (node && saved) {
      node.scrollTop = saved
      setScrollTop(saved)
    }
  }, [memoryKey, returnToken, anchorGroup])
  useLayoutEffect(() => {
    const node = reelRef.current
    if (!node) {
      return
    }
    const state = location.state as { id?: string, key?: string } | null
    if (returnToken && revealedToken.current !== returnToken) {
      const target = (state?.key && flat.find(item => item.key === state.key))
        || flat.find(item => item.entry.id === state?.id)
      const cell = target ? document.getElementById(`tf-cell-${target.key}`) : null
      if (target && !cell) {
        const groupIndex = groups.findIndex(group => group.items.some(item => item.key === target.key))
        const top = groupIndex >= 0 ? offsetsRef.current[groupIndex] : 0
        if (groupIndex >= 0 && Math.abs(node.scrollTop - top) > 2) {
          node.scrollTop = top
          setScrollTop(top)
        }
        return
      }
      if (!target || !cell) {
        return
      }
      revealedToken.current = returnToken
      const place = () => {
        const cellRect = cell.getBoundingClientRect()
        const nodeRect = node.getBoundingClientRect()
        node.scrollTop += cellRect.top - nodeRect.top - Math.max(0, (node.clientHeight - cellRect.height) / 2)
      }
      place()
      let frames = 0
      const settle = () => {
        place()
        if (++frames < 8) {
          requestAnimationFrame(settle)
        }
      }
      requestAnimationFrame(settle)
      if (selectedKey !== target.key) {
        selectItem(target.key, target.entry.id)
      }
    }
  }, [returnToken, flat, selectedKey, selectItem, location.state, groups, scrollTop, heightTick])

  const reportActive = useCallback(() => {
    const node = reelRef.current
    if (!node || !onActiveGroup || !groups.length) {
      return
    }
    const scrollTop = node.scrollTop + 2
    const offsets = offsetsRef.current
    let low = 0
    let high = groups.length - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if ((offsets[mid] || 0) <= scrollTop) {
        low = mid
      } else {
        high = mid - 1
      }
    }
    const id = groups[low].id
    if (id !== activeRef.current) {
      activeRef.current = id
      onActiveGroup(id)
    }
  }, [groups, onActiveGroup])

  useEffect(() => {
    activeRef.current = null
    reportActive()
  }, [reportActive])

  const ticking = useRef(false)
  const onScroll = () => {
    if (ticking.current) {
      return
    }
    ticking.current = true
    requestAnimationFrame(() => {
      ticking.current = false
      const node = reelRef.current
      if (node) {
        setScrollTop(node.scrollTop)
      }
      reportActive()
    })
  }

  const scrollToGroup = (id: string, smooth?: boolean) => {
    const node = reelRef.current
    const index = groupsRef.current.findIndex(group => group.id === id)
    if (!node || index < 0) {
      return
    }
    const topOf = () => {
      const group = groupRefs.current.get(id)
      if (group) {
        return group.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop
      }
      return offsetsRef.current[index] ?? 0
    }
    node.scrollTo({ top: topOf(), behavior: smooth ? 'smooth' : 'auto' })
    setScrollTop(topOf())
    if (smooth) {
      return
    }
    let frames = 0
    const settle = () => {
      const top = topOf()
      if (Math.abs(node.scrollTop - top) > 1) {
        node.scrollTop = top
      }
      if (++frames < 24) {
        requestAnimationFrame(settle)
      }
    }
    requestAnimationFrame(settle)
  }
  scrollToGroupRef.current = scrollToGroup

  useImperativeHandle(ref, () => ({
    scrollToGroup(id, smooth) {
      scrollToGroupRef.current(id, smooth)
    }
  }), [])

  useLayoutEffect(() => {
    if (!anchorGroup || returnToken) {
      return
    }
    if (!groups.some(group => group.id === anchorGroup)) {
      return
    }
    scrollToGroupRef.current(anchorGroup)
  }, [anchorGroup, groups, heightTick, returnToken])

  const openItem = (item: ReelItem) => {
    lastIndex.current = Math.max(0, flat.findIndex(candidate => candidate.key === item.key))
    selectItem(item.key, item.entry.id)
    if (item.onOpen) {
      item.onOpen()
      return
    }
    navigate(`/view/${item.entry.shortId}`, { state: { listLocation: { pathname: location.pathname, search: location.search, hash: location.hash } } })
  }

  const onKeyDown = (event: { key: string, target: EventTarget | null, metaKey: boolean, ctrlKey: boolean, altKey: boolean, preventDefault: () => void }) => {
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('input, textarea, [contenteditable="true"]')) {
      return
    }
    if (event.metaKey || event.ctrlKey || event.altKey || !flat.length) {
      return
    }
    const index = selectedKey ? flat.findIndex(item => item.key === selectedKey) : flat.findIndex(item => item.entry.id === selectedId)
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: zoom, ArrowUp: -zoom }[event.key]
    if (step) {
      event.preventDefault()
      const next = flat[Math.min(flat.length - 1, Math.max(0, index < 0 ? 0 : index + step))]
      lastIndex.current = flat.indexOf(next)
      selectItem(next.key, next.entry.id)
      const cellNode = document.getElementById(`tf-cell-${next.key}`)
      if (cellNode) {
        cellNode.scrollIntoView({ block: 'nearest' })
      } else {
        const groupIndex = groups.findIndex(group => group.items.some(item => item.key === next.key))
        const reel = reelRef.current
        if (reel && groupIndex >= 0) {
          reel.scrollTop = offsetsRef.current[groupIndex] || 0
          setScrollTop(reel.scrollTop)
        }
      }
    } else if ((event.key === 'Enter' || event.key === ' ') && flat.length) {
      event.preventDefault()
      openItem(flat[index >= 0 ? index : 0])
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && index >= 0 && flat[index].onDelete) {
      event.preventDefault()
      lastIndex.current = index
      flat[index].onDelete?.()
    }
  }

  useEffect(() => {
    if (!location.pathname.startsWith('/duplicates')) {
      return
    }
    const onKey = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const cell = (width * 0.98) / zoom
  const previewSize = cell * 0.9 * (window.devicePixelRatio || 1) > 320 ? 800 : 320
  const view = groupWindow(groups, heightsRef.current, width, zoom, scrollTop, viewport)
  offsetsRef.current = view.offsets
  useEffect(() => {
    const upcoming = groups.slice(view.end, view.end + 3).flatMap(group => group.items).slice(0, 48)
    upcoming.forEach(item => {
      const url = previewUrlForEntry(item.entry, 128)
      if (!url || url.startsWith('data:')) {
        return
      }
      const image = new Image()
      image.decoding = 'async'
      image.src = url
    })
  }, [groups, view.end])
  useLayoutEffect(() => {
    let changed = false
    groups.slice(view.start, view.end).forEach(group => {
      const node = groupRefs.current.get(group.id)
      if (!node) {
        return
      }
      const height = node.offsetHeight
      if (Math.abs((heightsRef.current.get(group.id) || 0) - height) > 1) {
        heightsRef.current.set(group.id, height)
        changed = true
      }
    })
    if (changed) {
      setHeightTick(tick => tick + 1)
    }
  }, [groups, view.start, view.end, width, zoom, heightTick])

  const markUser = () => {
    onUserInteract?.()
  }

  return (
    <>
      {top}
      <div
        ref={reelRef}
        className="tf-reel"
        tabIndex={1}
        onScroll={onScroll}
        onWheel={markUser}
        onTouchStart={markUser}
        onPointerDown={markUser}
        onKeyDown={event => {
          markUser()
          if (!location.pathname.startsWith('/duplicates')) {
            onKeyDown(event)
          }
        }}
      >
        {!groups.length && empty}
        {view.top > 0 && <div className="tf-reel-spacer" style={{ height: view.top }} />}
        {groups.slice(view.start, view.end).map(group => (
          <div key={group.id} className="tf-group" ref={node => { node ? groupRefs.current.set(group.id, node) : groupRefs.current.delete(group.id) }}>
            <div className="tf-group-header" data-toggle={group.onHeaderClick ? '' : undefined} data-collapsed={group.collapsed ? '' : undefined} onClick={group.onHeaderClick}>
              {group.onHeaderClick && <span className="tf-group-toggle" data-open={group.collapsed ? undefined : ''}><ChevronRightIcon /></span>}
              {group.lead && <div className="tf-lead">{group.lead}</div>}
              <div className="tf-header-middle">
                <h2>{group.title}</h2>
                {group.subtitle && <h4 className={group.onSubtitleClick ? 'tf-link' : ''} onClick={event => { if (group.onSubtitleClick) { event.stopPropagation(); group.onSubtitleClick() } }}>{group.subtitle}</h4>}
              </div>
              {group.count !== undefined && (
                <div className="tf-files-count-div">
                  <div className="tf-files-count">{group.count}</div>
                  <div className="tf-files-count-text">{group.countLabel ?? '张'}</div>
                </div>
              )}
              {group.extra && <div className="tf-group-extra" onClick={event => event.stopPropagation()}>{group.extra}</div>}
            </div>
            {!group.collapsed && !!group.items.length && (
              <div className="tf-photos">
                {group.items.map(item => {
                  const size = photoBox(item.entry, cell, !!item.face)
                  const selected = pickedSet.has(item.entry.id) || (selectedKey ? item.key === selectedKey : item.entry.id === selectedId)
                  return (
                    <div
                      key={item.key}
                      id={`tf-cell-${item.key}`}
                      className="tf-cell"
                      style={{ flexBasis: `${100 / zoom}%` }}
                      onMouseDown={event => {
                        const index = flat.indexOf(item)
                        lastIndex.current = index
                        selectItem(item.key, item.entry.id)
                        if (event.metaKey || event.ctrlKey) {
                          togglePicked(item.entry.id)
                          return
                        }
                        if (event.shiftKey) {
                          const anchor = Math.max(0, flat.findIndex(candidate => candidate.entry.id === selectedId || candidate.key === selectedKey))
                          const [start, end] = anchor < index ? [anchor, index] : [index, anchor]
                          setPicked([...new Set(flat.slice(start, end + 1).map(candidate => candidate.entry.id))])
                          return
                        }
                        if (picked.length) {
                          clearPicked()
                        }
                      }}
                      onClick={() => item.onActivate?.()}
                      onDoubleClick={() => openItem(item)}
                      onContextMenu={event => { lastIndex.current = flat.indexOf(item); selectItem(item.key, item.entry.id); showMenu(event, [...entryMenuItems(item.entry, () => openItem(item)).map(menuItem => menuItem !== 'separator' && menuItem.label === '找相似照片' ? { ...menuItem, onClick: () => { menuItem.onClick(); navigate('/events') } } : menuItem), ...(item.menu?.length ? ['separator' as const, ...item.menu] : [])]) }}
                    >
                      {item.face
                        ? <div className="tf-photo tf-photo-face" data-selected={selected ? '' : undefined} style={{ ...size, ...faceStyle(item.entry, item.face, cell * 0.9) }} />
                        : <Thumb entry={item.entry} src={item.src || previewUrlForEntry(item.entry, previewSize)} size={size} selected={selected} eager />}
                      {pickedSet.has(item.entry.id) && <span className="tf-pick-badge">✓</span>}
                      {item.badge && <span className="tf-keep-badge" title={item.badgeTitle}>{item.badge}</span>}
                      {item.entry.type === 'video' && <PlayIcon className="tf-video-badge" />}
                      {item.question && <QuestionSticker className="tf-question-sticker" />}
                      {item.onConfirm && <button type="button" title="确认" className="tf-confirm-button" onMouseDown={event => event.stopPropagation()} onClick={item.onConfirm}><OkSticker /></button>}
                      {item.onReject && <button type="button" title="不是" className="tf-reject-button" onMouseDown={event => event.stopPropagation()} onClick={item.onReject}><RejectSticker /></button>}
                      {item.onDelete && <button type="button" title="删除这张" className="tf-delete-button" onMouseDown={event => event.stopPropagation()} onClick={item.onDelete}><XCircleFillIcon /></button>}
                      {favoriteSet.has(item.entry.id) && <HeartFillIcon className="tf-fav-badge" />}
                      {!!item.entry.rating && <span className="tf-star-badge">{'★'.repeat(item.entry.rating)}</span>}
                      <small style={{ fontSize: smallFont[zoom] }}>{item.label ?? photoLabel(item.entry, showFilenames)}</small>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ))}
        {view.bottom > 0 && <div className="tf-reel-spacer" style={{ height: view.bottom }} />}
      </div>
    </>
  )
})

const RejectSticker = () => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60">
    <circle cx="30" cy="30.4" r="28.4" fill="#383838" stroke="#fff" strokeWidth={3} />
    <path d="M21 21.4l18 18M39 21.4l-18 18" stroke="#fff" strokeWidth={6} strokeLinecap="round" />
  </svg>
)
