import { useEffect, useState } from 'react'
import type { Entry } from '../store/entry'
import { previewUrlForEntry } from '../utils/preview'

export const formatBytes = (value: number) => {
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`
  return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export const coverOf = (entries: Entry[]) => {
  const photos = entries.filter(entry => entry.type !== 'video')
  const pool = photos.length ? photos : entries
  const ready = pool.filter(entry => entry.id?.startsWith('quark:') || entry.previews?.length)
  return [...(ready.length ? ready : pool)].sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)))[0]
}

export const StoragePanel = () => {
  const [stats, setStats] = useState<{ local: { count: number, bytes: number }, photos: { count: number, bytes: number }, quark: { count: number, bytes: number } } | null>(null)
  useEffect(() => {
    fetch('/api/library/storage').then(response => response.ok ? response.json() : null).then(setStats).catch(() => setStats(null))
  }, [])
  const rows = [
    ['本机文件夹', stats?.local],
    ['「照片」图库', stats?.photos],
    ['夸克网盘', stats?.quark]
  ] as const
  return (
    <div className="tf-storage">
      <h2>存储一览</h2>
      <p>按来源统计照片数量和占用空间。夸克里的文件仍留在网盘。</p>
      {rows.map(([label, item]) => (
        <div key={label} className="tf-storage-row">
          <strong>{label}</strong>
          <span>{item ? `${item.count} 张` : '…'}</span>
          <em>{item ? formatBytes(item.bytes) : ''}</em>
        </div>
      ))}
    </div>
  )
}

export const TripBoard = ({ title, note, cards, onOpen }: {
  title: string
  note: string
  cards: { key: string, title: string, meta: string, cover?: Entry, onClick: () => void }[]
  onOpen?: () => void
}) => (
  <div className="tf-trip-board">
    <div className="tf-trip-board-head">
      <div>
        <h2>{title}</h2>
        <p>{note}</p>
      </div>
      {onOpen && <button type="button" className="tf-header-button" onClick={onOpen}>查看全部照片</button>}
    </div>
    <div className="tf-trip-grid">
      {cards.map(card => (
        <button type="button" key={card.key} className="tf-trip-card" onClick={card.onClick}>
          <span className="tf-trip-cover" style={card.cover ? { backgroundImage: `url('${previewUrlForEntry(card.cover, 128)}')` } : undefined} />
          <strong>{card.title}</strong>
          <em>{card.meta}</em>
        </button>
      ))}
    </div>
  </div>
)
