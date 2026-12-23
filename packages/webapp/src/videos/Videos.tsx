import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useEntryStore } from '../store/entry-store'
import { Reel, type ReelGroup, type ReelHandle } from '../tonfotos/Reel'
import { Timeline, type TimelineEvent } from '../tonfotos/Timeline'
import { PlayCircleIcon } from '../tonfotos/icons'
import { localDate } from '../utils/local-date'

const dayTitle = (value?: string) => {
  const date = localDate(value)
  if (!date) {
    return '未注明日期'
  }
  return `${date.year}年${Number(date.month)}月${Number(date.day)}日`
}

const dayKeyOf = (value?: string) => localDate(value)?.key || 'unknown'

export const Videos = () => {
  const entries = useEntryStore(state => state.allEntries)
  const location = useLocation()
  const videos = useMemo(() => entries.filter(entry => entry.type === 'video').sort((a, b) => a.date < b.date ? 1 : -1), [entries])
  const reelRef = useRef<ReelHandle>(null)
  const primed = useRef(false)
  const pendingScroll = useRef<string | null>(null)
  const [current, setCurrent] = useState(0)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  const days = useMemo(() => {
    const grouped = new Map<string, typeof videos>()
    videos.forEach(entry => {
      const key = dayKeyOf(entry.date)
      const list = grouped.get(key) || []
      list.push(entry)
      grouped.set(key, list)
    })
    return [...grouped.entries()]
  }, [videos])

  useEffect(() => {
    if (!days.length || primed.current) {
      return
    }
    primed.current = true
    setExpanded(new Set([days[0][0]]))
  }, [days])

  const expand = useCallback((key: string) => {
    setExpanded(current => current.has(key) ? current : new Set(current).add(key))
  }, [])

  const toggleExpanded = (key: string) => {
    setExpanded(current => {
      const next = new Set(current)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  useEffect(() => {
    const id = (location.state as { id?: string } | null)?.id
    if (!id) {
      return
    }
    const entry = videos.find(video => video.id === id)
    if (entry) {
      expand(dayKeyOf(entry.date))
    }
  }, [location.state, videos, expand])

  const groups: ReelGroup[] = useMemo(() => days.map(([key, items]) => {
    const open = expanded.has(key)
    return {
      id: key,
      title: dayTitle(items[0]?.date),
      collapsed: !open,
      onHeaderClick: () => toggleExpanded(key),
      count: items.length,
      countLabel: '支',
      items: items.map(entry => ({ key: entry.id, entry }))
    }
  }), [days, expanded])

  const timeline: TimelineEvent[] = useMemo(() => days.map(([, items]) => {
    const latest = items[0]
    const time = latest?.date ? new Date(latest.date).getTime() : 0
    return { count: items.length, year: time ? new Date(time).getFullYear() : 0, time }
  }), [days])

  const indexById = useMemo(() => new Map(groups.map((group, index) => [group.id, index])), [groups])
  const onActiveGroup = useCallback((id: string) => setCurrent(indexById.get(id) ?? 0), [indexById])

  const pickDay = (index: number) => {
    const group = days[index]
    if (!group) {
      return
    }
    const key = group[0]
    setCurrent(index)
    expand(key)
    pendingScroll.current = key
    reelRef.current?.scrollToGroup(key)
  }

  useLayoutEffect(() => {
    const key = pendingScroll.current
    if (!key) {
      return
    }
    pendingScroll.current = null
    reelRef.current?.scrollToGroup(key)
  }, [expanded])

  return (
    <>
      <nav className="tf-nav tf-nav-events">
        <Timeline events={timeline} current={current} onPick={pickDay} />
      </nav>
      <section className="tf-section">
        <Reel
          ref={reelRef}
          mode="videos"
          groups={groups}
          onActiveGroup={onActiveGroup}
          top={videos.length ? <div className="tf-page-note">{videos.length} 支视频</div> : undefined}
          empty={(
            <div className="tf-banner">
              <PlayCircleIcon size={80} />
              <h1>还没有视频</h1>
              <h4>图库里暂时没有可播放的视频</h4>
            </div>
          )}
        />
      </section>
    </>
  )
}
