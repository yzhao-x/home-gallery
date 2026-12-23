import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useEntryStore } from '../store/entry-store'
import { useSearchStore } from '../store/search-store'
import type { Entry } from '../store/entry'
import { Reel, type ReelGroup, type ReelHandle } from '../tonfotos/Reel'
import { Timeline, type TimelineEvent } from '../tonfotos/Timeline'
import { SearchIcon, XCircleFillIcon } from '../tonfotos/icons'
import { withoutScreenshots } from '../library/screenshots'
import { isQuarkEntry } from '../quark/quark-library'
import { stackBursts } from '../library/bursts'
import { useVisionStore } from '../library/vision-store'
import { newId, useLibraryStore } from '../library/library-store'
import { askName } from '../tonfotos/NameDialog'

const GAP_MS = 6 * 60 * 60 * 1000

const distanceKm = (a: Entry, b: Entry) => {
  if (!a.latitude || !a.longitude || !b.latitude || !b.longitude) {
    return 0
  }
  const rad = (value: number) => value * Math.PI / 180
  const dLat = rad(b.latitude - a.latitude)
  const dLon = rad(b.longitude - a.longitude)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

const folderName = (entry: Entry) => {
  const filename = entry.files?.[0]?.filename || ''
  if (filename.includes('Photos Library.photoslibrary/')) {
    return '照片'
  }
  const parts = filename.split('/').filter(Boolean)
  parts.pop()
  return parts.filter(part => !/^\d{4}$/.test(part)).at(-1) || entry.files?.[0]?.index || '照片'
}

const mainFolder = (group: Entry[]) => {
  const counts = new Map<string, number>()
  group.forEach(entry => {
    const name = folderName(entry)
    counts.set(name, (counts.get(name) || 0) + 1)
  })
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '照片'
}

const formatDate = (value: string) => {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) {
    return value || ''
  }
  return `${match[1]}年${Number(match[2])}月${Number(match[3])}日`
}

const placeOf = (group: Entry[]) => {
  const entry = group.find(item => item['city']) || group.find(item => item['state'])
  return entry?.['city'] || entry?.['state'] || ''
}

export const groupEvents = (entries: Entry[]) => {
  const sorted = [...entries].filter(entry => entry.date).sort((a, b) => a.date < b.date ? -1 : 1)
  const groups: Entry[][] = []
  sorted.forEach(entry => {
    const current = groups[groups.length - 1]
    const previous = current?.[current.length - 1]
    const farInTime = previous && Math.abs(new Date(entry.date).getTime() - new Date(previous.date).getTime()) > GAP_MS
    const farInPlace = previous && distanceKm(previous, entry) > 2
    if (!current || farInTime || farInPlace) {
      groups.push([entry])
    } else {
      current.push(entry)
    }
  })
  return groups.reverse()
}

const eventTitle = (group: Entry[]) => formatDate(group[group.length - 1].date)

const eventSubtitle = (group: Entry[]) => {
  const place = placeOf(group)
  return [mainFolder(group), place].filter(Boolean).join(' · ')
}

export const Events = () => {
  const allEntries = useEntryStore(state => state.allEntries)
  const filtered = useEntryStore(state => state.entries)
  const query = useSearchStore(state => state.query)
  const search = useSearchStore(state => state.search)
  const searching = query.type !== 'none'
  const source = useMemo(() => withoutScreenshots(searching ? filtered : allEntries), [searching, filtered, allEntries])
  const events = useMemo(() => groupEvents(source), [source])
  const reelRef = useRef<ReelHandle>(null)
  const primed = useRef(false)
  const userTouched = useRef(false)
  const pendingScroll = useRef<string | null>(null)
  const [current, setCurrent] = useState(0)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [openBursts, setOpenBursts] = useState<Set<string>>(new Set())
  const visionNote = useVisionStore(state => state.message)
  const [quarkSettled, setQuarkSettled] = useState(false)
  const [localReady, setLocalReady] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const quarkEntries = useMemo(() => allEntries.filter(entry => isQuarkEntry(entry)), [allEntries])
  const localEntries = useMemo(() => allEntries.filter(entry => !isQuarkEntry(entry)), [allEntries])

  useEffect(() => {
    let cancelled = false
    fetch('/api/library/quark/status').then(response => response.ok ? response.json() : null).then(status => {
      if (!cancelled && !status?.loggedIn) {
        setQuarkSettled(true)
      }
    }).catch(() => {
      if (!cancelled) {
        setQuarkSettled(true)
      }
    })
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        setQuarkSettled(true)
        setLocalReady(true)
      }
    }, 8000)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    if (quarkEntries.length) {
      setQuarkSettled(true)
    }
  }, [quarkEntries.length])

  useEffect(() => {
    if (localEntries.length) {
      setLocalReady(true)
    }
  }, [localEntries.length])

  useEffect(() => {
    if (!events.length || !quarkSettled || !localReady) {
      return
    }
    const firstId = events[0][0].id
    const ids = new Set(events.map(group => group[0].id))
    if (!primed.current) {
      primed.current = true
      setExpanded(new Set([firstId]))
      return
    }
    if (userTouched.current) {
      return
    }
    setExpanded(current => [...current].some(id => ids.has(id)) ? current : new Set([firstId]))
  }, [events, quarkSettled, localReady])

  const expand = useCallback((id: string) => {
    setExpanded(current => current.has(id) ? current : new Set(current).add(id))
  }, [])

  const toggleExpanded = (id: string) => {
    userTouched.current = true
    setExpanded(current => {
      const next = new Set(current)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  useEffect(() => {
    const id = (location.state as { id?: string } | null)?.id
    if (!id) {
      return
    }
    const group = events.find(items => items.some(entry => entry.id === id))
    if (group) {
      expand(group[0].id)
    }
  }, [location.state, events, expand])

  const groups: ReelGroup[] = useMemo(() => events.map(group => {
    const id = group[0].id
    const open = expanded.has(id)
    const stacks = searching ? group.map(entry => ({ cover: entry, entries: [entry] })) : stackBursts(group)
    const items = stacks.flatMap(stack => {
      const stackId = `${id}-${stack.cover.id}`
      if (stack.entries.length < 2 || openBursts.has(stackId)) {
        return stack.entries.map(entry => ({
          key: entry.id,
          entry,
          badge: stack.entries.length > 1 && entry.id === stack.cover.id ? `连拍 ${stack.entries.length}` : undefined,
          onActivate: stack.entries.length > 1 ? () => setOpenBursts(current => {
            const next = new Set(current)
            next.has(stackId) ? next.delete(stackId) : next.add(stackId)
            return next
          }) : undefined
        }))
      }
      return [{
        key: stack.cover.id,
        entry: stack.cover,
        badge: `连拍 ${stack.entries.length}`,
        badgeTitle: '点一下展开这组连拍',
        onActivate: () => setOpenBursts(current => new Set(current).add(stackId))
      }]
    })
    return {
      id,
      title: eventTitle(group),
      subtitle: eventSubtitle(group),
      collapsed: !open,
      onHeaderClick: () => toggleExpanded(id),
      count: group.length,
      items
    }
  }), [events, expanded, openBursts, searching])

  const timeline: TimelineEvent[] = useMemo(() => events.map(group => {
    const latest = group[group.length - 1]
    const time = new Date(latest.date).getTime()
    return { count: group.length, year: new Date(time).getFullYear(), time }
  }), [events])

  const indexById = useMemo(() => new Map(groups.map((group, index) => [group.id, index])), [groups])
  const onActiveGroup = useCallback((id: string) => setCurrent(indexById.get(id) ?? 0), [indexById])

  const pickEvent = (index: number) => {
    const group = events[index]
    if (!group) {
      return
    }
    const id = group[0].id
    setCurrent(index)
    expand(id)
    pendingScroll.current = id
    reelRef.current?.scrollToGroup(id)
  }

  useLayoutEffect(() => {
    const id = pendingScroll.current
    if (!id) {
      return
    }
    pendingScroll.current = null
    reelRef.current?.scrollToGroup(id)
  }, [expanded])

  const filterPanel = searching && (
    <div className="tf-filter-panel">
      <div className="tf-filter-header-1"><SearchIcon size={20} style={{ opacity: .5 }} />筛选结果</div>
      <div>
        <span className="tf-filter-plank">
          {query.type === 'query' ? `包含“${query.value}”` : query.type === 'year' ? `${query.value} 年` : query.type === 'similar' ? '相似照片' : '筛选条件'}
          <button type="button" className="tf-filter-close" title="清除" onClick={() => search({ type: 'none' })}><XCircleFillIcon size={17} /></button>
        </span>
        {query.type === 'query' && query.value && (
          <button type="button" className="tf-header-button" onClick={async () => {
            const name = await askName('智能相册名称', String(query.value), '保存')
            if (!name) {
              return
            }
            const album = { id: newId(), name, query: String(query.value) }
            useLibraryStore.getState().update(data => ({ ...data, smartAlbums: [...(data.smartAlbums || []), album] }))
            navigate(`/albums/smart-${album.id}`)
          }}>保存为智能相册</button>
        )}
      </div>
    </div>
  )

  return (
    <>
      <nav className="tf-nav tf-nav-events">
        <Timeline events={timeline} current={current} onPick={pickEvent} />
      </nav>
      <section className="tf-section">
        <Reel
          ref={reelRef}
          mode="events"
          groups={groups}
          onActiveGroup={onActiveGroup}
          top={filterPanel || (source.length ? <div className="tf-page-note">{[`${source.length} 张照片`, visionNote].filter(Boolean).join(' · ')}</div> : undefined)}
          empty={(
            <div className="tf-banner">
              <SearchIcon size={80} />
              <h1>{searching ? '没有找到结果' : '还没有照片'}</h1>
              <h4>{searching ? '没有符合筛选条件的照片' : '在「文件夹」里添加照片文件夹'}</h4>
            </div>
          )}
        />
      </section>
    </>
  )
}
