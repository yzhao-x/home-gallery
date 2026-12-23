import { useMemo, useRef, useState } from 'react'
import { useEntryStore } from '../store/entry-store'
import { useLibraryStore } from '../library/library-store'
import { Reel, type ReelGroup, type ReelHandle } from '../tonfotos/Reel'
import { ClockIcon, UserIcon } from '../tonfotos/icons'
import { localDate, todayLocal } from '../utils/local-date'
import { withoutScreenshots } from '../library/screenshots'
import { entriesForPerson } from '../library/person-entries'

export const Memories = () => {
  const allEntries = useEntryStore(state => state.allEntries)
  const people = useLibraryStore(state => state.people)
  const faces = useLibraryStore(state => state.faces)
  const [personId, setPersonId] = useState('')
  const reelRef = useRef<ReelHandle>(null)
  const today = todayLocal()
  const label = `${Number(today.month)}月${Number(today.day)}日`
  const entries = useMemo(() => {
    const visible = withoutScreenshots(allEntries)
    return personId ? entriesForPerson(visible, faces, personId) : visible
  }, [allEntries, faces, personId])

  const groups: ReelGroup[] = useMemo(() => {
    const matched = entries.filter(entry => {
      const date = localDate(entry.date)
      return date && date.monthDay === today.monthDay && date.year !== today.year
    })
    const byYear = new Map<string, typeof matched>()
    matched.forEach(entry => {
      const year = localDate(entry.date)!.year
      const list = byYear.get(year) || []
      list.push(entry)
      byYear.set(year, list)
    })
    return [...byYear.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([year, photos]) => ({
        id: year,
        title: `${year}年${label}`,
        count: photos.length,
        items: photos.sort((a, b) => a.date < b.date ? -1 : 1).map(entry => ({ key: entry.id, entry }))
      }))
  }, [entries, label, today.monthDay, today.year])

  const person = people.find(item => item.id === personId)
  const total = groups.reduce((sum, group) => sum + (group.count || 0), 0)

  return (
    <>
      <nav className="tf-nav" tabIndex={0}>
        <div className="tf-nav-header"><h3>那年今日</h3></div>
        <label className="tf-nav-item" data-selected={!personId ? '' : undefined} onMouseDown={() => setPersonId('')}>
          <ClockIcon className="tf-nav-icon" />
          <span>全部</span>
          <em className="tf-nav-count">{total}</em>
        </label>
        <div className="tf-nav-section">人物</div>
        {people.map(item => {
          const count = entriesForPerson(withoutScreenshots(allEntries), faces, item.id).filter(entry => {
            const date = localDate(entry.date)
            return date && date.monthDay === today.monthDay && date.year !== today.year
          }).length
          return (
            <label key={item.id} className="tf-nav-item" data-selected={personId === item.id ? '' : undefined} onMouseDown={() => setPersonId(item.id)}>
              <UserIcon className="tf-nav-icon" />
              <span>{item.name}</span>
              <em className="tf-nav-count">{count}</em>
            </label>
          )
        })}
        {!!groups.length && (
          <>
            <div className="tf-nav-section">年份</div>
            <div className="tf-nav-years">
              {groups.map(group => (
                <button type="button" key={group.id} className="tf-nav-year" onClick={() => reelRef.current?.scrollToGroup(group.id)}>{group.id}</button>
              ))}
            </div>
          </>
        )}
      </nav>
      <section className="tf-section">
        <Reel
          ref={reelRef}
          mode="memories"
          groups={groups}
          top={groups.length ? <div className="tf-page-note">{label} · {total} 张</div> : undefined}
          empty={(
            <div className="tf-banner">
              <ClockIcon size={80} />
              <h1>往年的今天还没有照片</h1>
              <h4>{person ? `${label} 没有「${person.name}」的照片` : `${label} 在过去的年份里没有拍过照片`}</h4>
            </div>
          )}
        />
      </section>
    </>
  )
}
