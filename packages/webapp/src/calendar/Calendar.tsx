import { useEffect, useMemo, useState } from 'react'
import { useEntryStore } from '../store/entry-store'
import { Reel, type ReelGroup } from '../tonfotos/Reel'
import { previewUrlForEntry } from '../utils/preview'
import { ChevronLeftIcon, ChevronRightIcon } from '../tonfotos/icons'
import type { Entry } from '../store/entry'
import { localDate } from '../utils/local-date'
import { withoutScreenshots } from '../library/screenshots'

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

const dayKey = (year: number, month: number, day: number) => {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

const latestMonth = (entries: Entry[]) => {
  const latest = [...entries].filter(entry => entry.date).sort((a, b) => a.date < b.date ? 1 : -1)[0]
  const date = localDate(latest?.date) || localDate(new Date().toISOString())!
  return { year: Number(date.year), month: Number(date.month) }
}

export const Calendar = () => {
  const allEntries = useEntryStore(state => state.allEntries)
  const entries = useMemo(() => withoutScreenshots(allEntries), [allEntries])
  const initial = useMemo(() => latestMonth(entries), [entries])
  const [year, setYear] = useState(initial.year)
  const [month, setMonth] = useState(initial.month)
  const [selected, setSelected] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!ready && entries.length) {
      setYear(initial.year)
      setMonth(initial.month)
      setReady(true)
    }
  }, [entries.length, initial.month, initial.year, ready])

  const byDay = useMemo(() => {
    const grouped = new Map<string, Entry[]>()
    entries.forEach(entry => {
      const date = localDate(entry.date)
      if (!date) {
        return
      }
      const list = grouped.get(date.key) || []
      list.push(entry)
      grouped.set(date.key, list)
    })
    return grouped
  }, [entries])

  const years = useMemo(() => {
    return [...new Set(entries.map(entry => Number(localDate(entry.date)?.year)).filter(Boolean))].sort((a, b) => b - a)
  }, [entries])

  const monthCounts = useMemo(() => {
    return Array.from({ length: 12 }, (_, index) => {
      const monthKey = `${year}-${String(index + 1).padStart(2, '0')}`
      let count = 0
      byDay.forEach((photos, key) => {
        if (key.startsWith(monthKey)) {
          count += photos.length
        }
      })
      return count
    })
  }, [byDay, year])

  const firstWeekday = (new Date(year, month - 1, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, month, 0).getDate()
  const cells = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)]

  const selectedEntries = selected ? (byDay.get(selected) || []) : []
  const groups: ReelGroup[] = selectedEntries.length ? [{
    id: selected,
    title: selected.replace(/^(\d{4})-(\d{2})-(\d{2})$/, (_, y, m, d) => `${y}年${Number(m)}月${Number(d)}日`),
    count: selectedEntries.length,
    items: selectedEntries.map(entry => ({ key: entry.id, entry }))
  }] : []

  const shift = (delta: number) => {
    const date = new Date(year, month - 1 + delta, 1)
    setYear(date.getFullYear())
    setMonth(date.getMonth() + 1)
    setSelected('')
  }

  return (
    <>
      <nav className="tf-nav" tabIndex={0}>
        <div className="tf-nav-header"><h3>日历</h3></div>
        <div className="tf-nav-section">年份</div>
        <div className="tf-nav-years">
          {years.map(item => (
            <button type="button" key={item} className="tf-nav-year" data-selected={year === item ? '' : undefined} onClick={() => { setYear(item); setSelected('') }}>{item}</button>
          ))}
        </div>
        <div className="tf-nav-section">月份</div>
        <div className="tf-nav-years">
          {monthCounts.map((count, index) => (
            <button type="button" key={index} className="tf-nav-year" data-selected={month === index + 1 ? '' : undefined} data-empty={count ? undefined : ''} onClick={() => { setMonth(index + 1); setSelected('') }}>{index + 1}月</button>
          ))}
        </div>
      </nav>
      <section className="tf-section tf-calendar" data-day={selected ? '' : undefined}>
        <div className="tf-calendar-main">
          <div className="tf-calendar-head">
            <button type="button" className="tf-calendar-nav" onClick={() => shift(-1)}><ChevronLeftIcon /></button>
            <strong>{year}年{month}月</strong>
            <button type="button" className="tf-calendar-nav" onClick={() => shift(1)}><ChevronRightIcon /></button>
          </div>
          <div className="tf-calendar-week">
            {WEEKDAYS.map(day => <span key={day}>{day}</span>)}
          </div>
          <div className="tf-calendar-grid">
            {cells.map((day, index) => {
              if (!day) {
                return <div key={`empty-${index}`} className="tf-calendar-cell" data-empty="" />
              }
              const key = dayKey(year, month, day)
              const photos = byDay.get(key) || []
              const cover = photos[0]
              return (
                <button type="button" key={key} className="tf-calendar-cell" data-selected={selected === key ? '' : undefined} data-has={photos.length ? '' : undefined} onClick={() => setSelected(key)}>
                  {cover && <span className="tf-calendar-cover" style={{ backgroundImage: `url('${previewUrlForEntry(cover, 128)}')` }} />}
                  <em>{day}</em>
                  {!!photos.length && <small>{photos.length}</small>}
                </button>
              )
            })}
          </div>
        </div>
        {selected && (
          <Reel
            mode="calendar"
            groups={groups}
            empty={<div className="tf-banner"><h1>这一天没有照片</h1></div>}
          />
        )}
      </section>
    </>
  )
}
