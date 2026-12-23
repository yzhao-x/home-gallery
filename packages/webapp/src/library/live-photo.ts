import type { Entry } from '../store/entry'

export type LiveMotion = {
  video?: string
  frames?: string[]
}

const UUID = /([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12})/
const LIVE_SECONDS = 4

type MediaEntry = Entry & { duration?: number, live?: LiveMotion }

const fileName = (entry: MediaEntry) => entry.files?.[0]?.filename || ''

export const photosAssetIdFromFilename = (filename: string) => {
  if (!filename.includes('Photos Library.photoslibrary/')) {
    return ''
  }
  const base = filename.split('/').pop() || ''
  const match = base.match(UUID)
  return match ? match[1].toUpperCase() : ''
}

export const photosAssetId = (entry: MediaEntry) => photosAssetIdFromFilename(fileName(entry))

const stillScore = (name: string) => {
  if (/\.thm$/i.test(name) || /_cvt_t\d+/i.test(name)) {
    return -1
  }
  if (/\.heic$/i.test(name)) {
    return 100
  }
  if (/^[0-9A-Fa-f-]{36}\.(jpe?g|png)$/i.test(name)) {
    return 90
  }
  if (/_1_102_/i.test(name)) {
    return 80
  }
  if (/_1_201_/i.test(name)) {
    return 75
  }
  if (/_1_105_/i.test(name)) {
    return 60
  }
  if (/_4_5005_/i.test(name)) {
    return 40
  }
  if (/\.(jpe?g|png)$/i.test(name)) {
    return 50
  }
  return -1
}

const previewOf = (entry: MediaEntry, size: number) => {
  const found = (entry.previews || []).find(preview => preview.includes(`image-preview-${size}.`))
  return found ? `/files/${found}` : ''
}

const videoOf = (entry: MediaEntry) => {
  const found = (entry.previews || []).find(preview => preview.includes('video-preview'))
  return found ? `/files/${found}` : ''
}

const bundleLive = (entry: MediaEntry): MediaEntry => {
  const files = entry.files || []
  const still = files.some(file => file.type === 'image' || file.type === 'rawImage')
  const video = files.some(file => file.type === 'video')
  const motion = videoOf(entry)
  if (!still || !video || !motion || Number(entry.duration || 0) > LIVE_SECONDS) {
    return entry
  }
  const type = files.some(file => file.type === 'rawImage') ? 'rawImage' : 'image'
  return { ...entry, type, live: { video: motion } }
}

const baseName = (entry: MediaEntry) => fileName(entry).split('/').pop() || ''

const isLiveMovie = (entry: MediaEntry) => /_3\.mov$/i.test(baseName(entry))

const isVideoSidecar = (entry: MediaEntry) => /\.thm$/i.test(baseName(entry)) || /_cvt_t\d+/i.test(baseName(entry))

const hasFullerPreview = (list: MediaEntry[]) => list.some(entry => /_cvt_t\d+|_1_102_/i.test(baseName(entry)))

const pickPhotosAsset = (list: MediaEntry[], photosIds: Set<string> | null): MediaEntry | null => {
  const videos = list.filter(entry => entry.type === 'video')
  const realVideos = videos.filter(entry => !isLiveMovie(entry))
  if (realVideos.length) {
    realVideos.sort((a, b) => Number(b.duration || 0) - Number(a.duration || 0))
    return realVideos[0]
  }

  const assetId = photosAssetId(list[0])
  const thumbOnly = list.some(entry => /\.thm$/i.test(baseName(entry))) && !hasFullerPreview(list)
  const knownVideo = !thumbOnly || (!!photosIds && !!assetId && photosIds.has(assetId))
  const videoAsset = knownVideo && list.some(isVideoSidecar) && !videos.some(isLiveMovie)
  let best: MediaEntry | null = null
  let bestScore = -1
  list.forEach(entry => {
    const name = baseName(entry)
    let score = stillScore(name)
    if (videoAsset && /_cvt_t\d+/i.test(name)) {
      score = 45
    }
    const area = (entry.width || 0) * (entry.height || 0)
    const bestArea = ((best?.width || 0) * (best?.height || 0))
    if (score > bestScore || (score === bestScore && score >= 0 && area > bestArea)) {
      bestScore = score
      best = entry
    }
  })

  if (!best) {
    return videos[0] || null
  }
  if (videoAsset) {
    return { ...best, type: 'video' }
  }
  const bestName = baseName(best)
  if (!videos.length && /_4_5005_c\.jpe?g$/i.test(bestName)) {
    return null
  }
  const motion = videos.map(videoOf).find(Boolean)
  return motion ? { ...best, live: { video: motion } } : best
}

const hamming = (a: [number, number], b: [number, number]) => {
  let count = 0
  let hi = (a[0] ^ b[0]) >>> 0
  let lo = (a[1] ^ b[1]) >>> 0
  while (hi) { count += hi & 1; hi >>>= 1 }
  while (lo) { count += lo & 1; lo >>>= 1 }
  return count
}

const momentOf = (entry: MediaEntry) => {
  const time = Date.parse(entry.date || '')
  return Number.isNaN(time) ? 0 : time
}

const mergeMoment = (list: MediaEntry[]): MediaEntry => {
  if (list.length < 2) {
    return list[0]
  }
  const best = [...list].sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)))[0]
  const video = list.map(entry => entry.live?.video).find(Boolean)
  const frames = [...new Set(list.flatMap(entry => entry.live?.frames?.length ? entry.live.frames : [previewOf(entry, 800) || previewOf(entry, 320)]).filter(Boolean))]
  const fullPhoto = list.some(entry => Math.max(entry.width || 0, entry.height || 0) >= 1500)
  const live: LiveMotion = { ...(best.live || {}) }
  if (video) {
    live.video = video
  } else if (fullPhoto && frames.length > 1) {
    live.frames = frames
  }
  return {
    ...best,
    live: live.video || live.frames ? live : best.live,
    hiddenIds: list.filter(entry => entry.id !== best.id).map(entry => entry.id)
  }
}

const clusterMoments = (entries: MediaEntry[]): MediaEntry[] => {
  const photos: MediaEntry[] = []
  const rest: MediaEntry[] = []
  entries.forEach(entry => {
    if (entry.type !== 'video' && photosAssetId(entry) && entry.visual?.phash && entry.date) {
      photos.push(entry)
    } else {
      rest.push(entry)
    }
  })
  photos.sort((a, b) => momentOf(a) - momentOf(b))
  const used = new Set<number>()
  const merged: MediaEntry[] = []
  photos.forEach((entry, index) => {
    if (used.has(index)) {
      return
    }
    const cluster = [entry]
    used.add(index)
    const start = momentOf(entry)
    for (let next = index + 1; next < photos.length; next += 1) {
      if (used.has(next)) {
        continue
      }
      const gap = momentOf(photos[next]) - start
      if (gap > 2000) {
        break
      }
      const sameInstant = gap === 0 && !entry.date.endsWith('.000Z') && !photos[next].date.endsWith('.000Z')
      const other = photos[next].visual?.phash
      if (sameInstant || (other && hamming(entry.visual!.phash, other) <= 20)) {
        cluster.push(photos[next])
        used.add(next)
      }
    }
    merged.push(mergeMoment(cluster))
  })
  return rest.concat(merged)
}

export const collapseLibrary = (entries: Entry[], photosIds: Set<string> | null = null): Entry[] => {
  const groups = new Map<string, MediaEntry[]>()
  const rest: MediaEntry[] = []
  entries.forEach(entry => {
    const media = entry as MediaEntry
    const id = photosAssetId(media)
    if (!id) {
      rest.push(bundleLive(media))
      return
    }
    const list = groups.get(id)
    if (list) {
      list.push(media)
    } else {
      groups.set(id, [media])
    }
  })
  const photos: MediaEntry[] = []
  groups.forEach(list => {
    const picked = pickPhotosAsset(list, photosIds)
    if (picked) {
      photos.push(picked)
    }
  })
  return clusterMoments(rest.concat(photos))
}
