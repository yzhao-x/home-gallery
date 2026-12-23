import { useEffect, useMemo, useState } from 'react'
import { collectHidden, entryIsHidden, useEntryStore } from '../store/entry-store'
import { fileKey, useLibraryStore } from '../library/library-store'
import type { Entry } from '../store/entry'
import type { ReelGroup } from '../tonfotos/Reel'
import { hamming, type Phash } from './phash'
import { kindOfGroup, rankKeep } from './keep-rank'
import { getQuarkAnalysis } from '../quark/quark-library'
import { moveEntryToTrash } from '../library/trash'
import { enqueueKeepScores, useKeepScores } from './keep-models'

export const removeLibraryFile = async (entry, file, options?: { confirmed?: boolean }) => {
  if (!file) {
    return false
  }
  return moveEntryToTrash(entry, options)
}

const folderOf = (file) => [file.index, ...file.filename.split('/').slice(0, -1)].join('/')

const sidecar = (filename: string) => /\.(xmp|aae|thm)$/i.test(filename)

const BURST_MS = 8 * 1000
const ANGLE_MS = 5 * 60 * 1000
const ANGLE_METERS = 80
const GROUP_LIMIT = 80

type VisualFeature = {
  id: string
  phash: Phash | null
  vector: Float32Array | null
  time: number
  latitude?: number
  longitude?: number
}

const decodeVector = (packed: string) => {
  const binary = atob(packed)
  const vector = new Float32Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    vector[i] = binary.charCodeAt(i) - 128
  }
  return vector
}

const featureOf = (entry: Entry): VisualFeature | null => {
  const visual = entry.visual
  if (!visual?.phash) {
    return null
  }
  return {
    id: entry.id,
    phash: { hi: visual.phash[0] >>> 0, lo: visual.phash[1] >>> 0 },
    vector: visual.vector ? decodeVector(visual.vector) : null,
    time: Date.parse(entry.date) || 0,
    latitude: Number.isFinite(entry.latitude) ? entry.latitude : undefined,
    longitude: Number.isFinite(entry.longitude) ? entry.longitude : undefined
  }
}

const storedNumber = (key: string, fallback: number) => {
  const raw = localStorage.getItem(key)
  if (raw == null || raw === '') {
    return fallback
  }
  const value = Number(raw)
  return Number.isFinite(value) ? value : fallback
}

const cosine = (a: Float32Array, b: Float32Array) => {
  const length = Math.min(a.length, b.length)
  let dot = 0
  let left = 0
  let right = 0
  for (let i = 0; i < length; i++) {
    dot += a[i] * b[i]
    left += a[i] * a[i]
    right += b[i] * b[i]
  }
  const scale = Math.sqrt(left) * Math.sqrt(right)
  return scale ? dot / scale : 0
}

const hasGps = (feature: VisualFeature) => Number.isFinite(feature.latitude) && Number.isFinite(feature.longitude)

const metersBetween = (a: VisualFeature, b: VisualFeature) => {
  const toRad = (value: number) => value * Math.PI / 180
  const lat1 = toRad(a.latitude || 0)
  const lat2 = toRad(b.latitude || 0)
  const dLat = lat2 - lat1
  const dLon = toRad((b.longitude || 0) - (a.longitude || 0))
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

const visibleFile = (entry: Entry, removed: Set<string>) => (entry.files || []).find(file => !sidecar(file.filename) && !removed.has(fileKey(entry.id, file.index, file.filename)))

const photoItems = (group: VisualFeature[], byId: Map<string, Entry>, hidden: { files: Set<string>, assets: Set<string> }) => group.flatMap(feature => {
  const entry = byId.get(feature.id)
  if (!entry || entryIsHidden(entry, hidden)) {
    return []
  }
  const file = visibleFile(entry, hidden.files)
  if (!file) {
    return []
  }
  return [{
    key: `vis-${feature.id}`,
    entry,
    file,
    label: folderOf(file),
    onDelete: () => removeLibraryFile(entry, file)
  }]
})

const clusterHamming = (items: VisualFeature[], maxDistance: number) => {
  const groups: { distance: number, items: VisualFeature[] }[] = []
  items.filter(item => item.phash).forEach(item => {
    let best: { distance: number, items: VisualFeature[] } | null = null
    let bestDistance = maxDistance
    for (const group of groups) {
      const distance = hamming(group.items[0].phash!, item.phash!)
      if (distance <= bestDistance) {
        best = group
        bestDistance = distance
      }
    }
    if (best) {
      best.distance = Math.max(best.distance, bestDistance)
      best.items.push(item)
    } else {
      groups.push({ distance: 0, items: [item] })
    }
  })
  return groups.filter(group => group.items.length > 1).sort((a, b) => a.distance - b.distance).slice(0, GROUP_LIMIT)
}

const clusterContent = (items: VisualFeature[], minScore: number, mode: 'burst' | 'angle') => {
  const windowMs = mode === 'burst' ? BURST_MS : ANGLE_MS
  const sorted = items.filter(item => item.vector && item.time).sort((a, b) => a.time - b.time)
  const finished: { score: number, items: VisualFeature[] }[] = []
  let open: { score: number, items: VisualFeature[] }[] = []
  sorted.forEach(item => {
    const still: typeof open = []
    open.forEach(group => {
      const last = group.items[group.items.length - 1]
      if (item.time - last.time <= windowMs) {
        still.push(group)
      } else if (group.items.length > 1) {
        finished.push(group)
      }
    })
    open = still
    let best: { score: number, items: VisualFeature[] } | null = null
    let bestScore = minScore
    for (const group of open) {
      const seed = group.items[0]
      const fromSeed = item.time - seed.time
      if (mode === 'angle' && (fromSeed > ANGLE_MS || fromSeed <= BURST_MS)) {
        continue
      }
      if (mode === 'angle' && hasGps(seed) && hasGps(item) && metersBetween(seed, item) > ANGLE_METERS) {
        continue
      }
      const score = cosine(seed.vector!, item.vector!)
      if (score >= bestScore) {
        best = group
        bestScore = score
      }
    }
    if (best) {
      best.score = Math.min(best.score, bestScore)
      best.items.push(item)
    } else {
      open.push({ score: 1, items: [item] })
    }
  })
  open.forEach(group => {
    if (group.items.length > 1) {
      finished.push(group)
    }
  })
  return finished.sort((a, b) => b.score - a.score).slice(0, GROUP_LIMIT)
}

export const useDuplicateGroups = (active: boolean) => {
  const entries = useEntryStore(state => state.allEntries)
  const removedFiles = useLibraryStore(state => state.removedFiles)
  const [hammingMax, setHammingMax] = useState(() => storedNumber('dup-hamming', 8))
  const [cosinePercent, setCosinePercent] = useState(() => storedNumber('dup-cosine', 75))

  const indexed = useMemo(() => {
    if (!active) {
      return { list: [] as VisualFeature[], progress: { done: 0, total: 0, note: '' } }
    }
    const list: VisualFeature[] = []
    let images = 0
    entries.forEach(entry => {
      if (entry.type !== 'image' && entry.type !== 'rawImage') {
        return
      }
      images += 1
      const feature = featureOf(entry)
      if (feature) {
        list.push(feature)
      }
    })
    const quark = getQuarkAnalysis()
    const quarkNote = quark.total && quark.done < quark.total ? `正在识别网盘照片 ${quark.done} / ${quark.total}` : ''
    const note = !images
      ? quarkNote
      : list.length >= images
        ? (quarkNote || '相似特征已在导入时写好')
        : [`相似特征 ${list.length} / ${images}，其余会在导入时补上`, quarkNote].filter(Boolean).join(' · ')
    return {
      list,
      progress: { done: list.length, total: images, note }
    }
  }, [active, entries])

  const exactGroups = useMemo(() => {
    const hidden = collectHidden(removedFiles || [])
    const byId = new Map(entries.map(entry => [entry.id, entry]))
    const exact: ReelGroup[] = entries
      .filter(entry => !entryIsHidden(entry, hidden))
      .map(entry => ({ entry, files: (entry.files || []).filter(file => !sidecar(file.filename) && !hidden.files.has(fileKey(entry.id, file.index, file.filename))) }))
      .filter(item => item.files.length > 1)
      .map(({ entry, files }) => ({
        id: `dup-${entry.id}`,
        title: files[0].filename.split('/').pop(),
        subtitle: `完全相同 · ${files.length} 份`,
        count: files.length,
        countLabel: '份',
        items: files.map(file => ({
          key: fileKey(entry.id, file.index, file.filename),
          entry,
          file,
          label: folderOf(file),
          onDelete: () => removeLibraryFile(entry, file)
        }))
      }))

    const visuals = indexed.list.filter(feature => {
      const entry = byId.get(feature.id)
      return !!entry && !entryIsHidden(entry, hidden)
    })
    const samePicture: ReelGroup[] = clusterHamming(visuals, hammingMax).flatMap(group => {
      const items = photoItems(group.items, byId, hidden)
      if (items.length < 2) {
        return []
      }
      return [{
        id: `ph-${group.items.map(item => item.id).slice(0, 3).join('-')}`,
        title: items[0].entry.files?.[0]?.filename.split('/').pop() || '同一张图',
        subtitle: `同一张图 · 差 ${group.distance} 位 · ${items.length} 张`,
        count: items.length,
        items
      }]
    })
    return { exact, samePicture }
  }, [entries, removedFiles, hammingMax, indexed])

  const contentGroups = useMemo(() => {
    const hidden = collectHidden(removedFiles || [])
    const byId = new Map(entries.map(entry => [entry.id, entry]))
    const visuals = indexed.list.filter(feature => {
      const entry = byId.get(feature.id)
      return !!feature.vector && !!entry && !entryIsHidden(entry, hidden)
    })
    const toGroup = (prefix: string, label: string, group: { score: number, items: VisualFeature[] }): ReelGroup[] => {
      const items = photoItems(group.items, byId, hidden)
      if (items.length < 2) {
        return []
      }
      return [{
        id: `${prefix}-${group.items.map(item => item.id).slice(0, 3).join('-')}`,
        title: items[0].entry.files?.[0]?.filename.split('/').pop() || label,
        subtitle: `${label} · 相似度 ${Math.round(group.score * 100)}% · ${items.length} 张`,
        count: items.length,
        items
      }]
    }
    return [
      ...clusterContent(visuals, cosinePercent / 100, 'burst').flatMap(group => toGroup('burst', '连拍', group)),
      ...clusterContent(visuals, cosinePercent / 100, 'angle').flatMap(group => toGroup('angle', '换角度', group))
    ]
  }, [entries, removedFiles, cosinePercent, indexed])

  const baseGroups = useMemo(() => {
    return [...exactGroups.exact, ...exactGroups.samePicture, ...contentGroups]
  }, [exactGroups, contentGroups])
  const scores = useKeepScores()
  const groups = useMemo(() => baseGroups.map(group => decorateGroup(group, scores.byId)), [baseGroups, scores])

  useEffect(() => {
    if (!active) {
      return
    }
    const seen = new Set<string>()
    const pending: { id: string, previews?: string[] }[] = []
    baseGroups.forEach(group => {
      if (group.id.startsWith('dup-')) {
        return
      }
      group.items.forEach(item => {
        if (seen.has(item.entry.id)) {
          return
        }
        seen.add(item.entry.id)
        pending.push(item.entry)
      })
    })
    enqueueKeepScores(pending)
  }, [active, baseGroups])

  const changeHamming = (value: number) => {
    localStorage.setItem('dup-hamming', String(value))
    setHammingMax(value)
  }
  const changeCosine = (value: number) => {
    localStorage.setItem('dup-cosine', String(value))
    setCosinePercent(value)
  }

  return { groups, hammingMax, cosinePercent, changeHamming, changeCosine, progress: indexed.progress }
}

const decorateGroup = (group: ReelGroup, models: { get(id: string): { sharp?: number, technical?: number, aesthetic?: number, blink?: number } | undefined }): ReelGroup => {
  const ranked = rankKeep(group.items.map(item => ({
    key: item.key,
    entryId: item.entry.id,
    width: item.entry.width,
    height: item.entry.height,
    file: item.file
  })), kindOfGroup(group.id), models)
  if (!ranked) {
    return group
  }
  return {
    ...group,
    items: group.items.map(item => item.key === ranked.bestKey ? { ...item, badge: '建议保留', badgeTitle: ranked.reason } : item),
    extra: group.items.length > 1 ? <KeepBar items={group.items} bestKey={ranked.bestKey} reason={ranked.reason} /> : group.extra
  }
}

const KeepBar = ({ items, bestKey, reason }: { items: ReelGroup['items'], bestKey: string, reason: string }) => {
  const [busy, setBusy] = useState(false)
  const keep = async () => {
    const rest = items.filter(item => item.key !== bestKey && item.file)
    if (!rest.length) {
      return
    }
    const names = rest.map(item => item.file!.filename.split('/').pop()).join('\n')
    if (!window.confirm(`留下建议的这一张（${reason}），删除其余 ${rest.length} 张？\n${names}`)) {
      return
    }
    setBusy(true)
    for (const item of rest) {
      const ok = await removeLibraryFile(item.entry, item.file, { confirmed: true })
      if (!ok) {
        break
      }
    }
    setBusy(false)
  }
  return (
    <div className="tf-keep-bar">
      <span className="tf-keep-reason">建议保留：{reason}</span>
      <button type="button" className="tf-keep-button" disabled={busy} onClick={keep}>{busy ? '正在删除其余…' : '留下这张，删除其余'}</button>
    </div>
  )
}

export const DuplicateControls = ({
  hammingMax,
  cosinePercent,
  onHamming,
  onCosine,
  note
}: {
  hammingMax: number
  cosinePercent: number
  onHamming: (value: number) => void
  onCosine: (value: number) => void
  note: string
}) => (
  <div className="tf-dup-controls">
    <label>同一张图的差别
      <input type="range" min={0} max={16} step={1} value={hammingMax} onChange={event => onHamming(Number(event.target.value))} />
      <span>{hammingMax} 位</span>
    </label>
    <label>连拍 / 换角度
      <input type="range" min={50} max={95} step={1} value={cosinePercent} onChange={event => onCosine(Number(event.target.value))} />
      <span>{cosinePercent}%</span>
    </label>
    <span className="tf-dup-note">{note}</span>
  </div>
)
