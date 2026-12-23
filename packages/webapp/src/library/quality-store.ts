import { useSyncExternalStore } from 'react'
import { previewUrlForEntry } from '../utils/preview'
import type { Entry } from '../store/entry'
import { readAnalysisCache, writeAnalysisCache } from './analysis-cache'

export type QualityBits = {
  sharp?: number
  blink?: number
  contrast?: number
  luma?: number
  focus?: number
  topWarm?: number
  sky?: number
  topLuma?: number
}

type Snapshot = { revision: number, done: number, total: number, byId: Map<string, QualityBits> }

const MODEL = 'http://127.0.0.1:3001/models/face_landmarker.task'
let BLUR_MAX = 420
let BLINK_MIN = 0.28
let CONTRAST_MIN = 24
let LUMA_MIN = 48
let FOCUS_MIN = 360

let snapshot: Snapshot = { revision: 0, done: 0, total: 0, byId: new Map() }
const listeners = new Set<() => void>()
const queued = new Set<string>()
const dirty = new Set<string>()
const queue: Entry[] = []
const retryAt = new Map<string, number>()
let running = false
let loaded = false
let scanStarted = false
let scanWasActive = false
let qualityRevision = -1
let saveTimer: ReturnType<typeof setTimeout> | undefined
let pollTimer: ReturnType<typeof setTimeout> | undefined
let landmarkerPromise: Promise<{ detect: (image: CanvasImageSource) => { faceBlendshapes?: { categories?: { categoryName?: string, score?: number }[] }[] } } | null> | null = null

const useful = (bits?: QualityBits) => Boolean(bits && (bits.sharp != null || bits.blink != null || bits.contrast != null || bits.focus != null))

const publish = () => {
  snapshot = { ...snapshot, revision: snapshot.revision + 1, byId: new Map(snapshot.byId) }
  listeners.forEach(listener => listener())
}

const persistQuality = () => {
  if (saveTimer) {
    clearTimeout(saveTimer)
  }
  saveTimer = setTimeout(() => {
    const data: Record<string, QualityBits> = {}
    dirty.forEach(id => {
      const bits = snapshot.byId.get(id)
      if (useful(bits)) {
        data[id] = bits as QualityBits
      }
    })
    dirty.clear()
    if (!Object.keys(data).length) {
      return
    }
    fetch('/api/library/quality', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data)
    }).catch(() => {})
  }, 800)
}

const mergeQuality = (data: Record<string, QualityBits>) => {
  Object.entries(data || {}).forEach(([id, bits]) => {
    if (!useful(bits)) {
      return
    }
    snapshot.byId.set(id, { ...(snapshot.byId.get(id) || {}), ...bits })
  })
  snapshot.done = [...snapshot.byId.values()].filter(useful).length
  publish()
}

const loadQuality = async () => {
  if (loaded) {
    return
  }
  const status = await fetch('/api/library/quality/status').then(response => response.ok ? response.json() : null).catch(() => null)
  applyQualityStatus(status)
  const revision = Number(status?.revision)
  const version = String(status?.stamp || (Number.isFinite(revision) ? revision : '') || '')
  if (version) {
    const cached = await readAnalysisCache<Record<string, QualityBits>>('quality', version)
    if (cached && typeof cached === 'object' && !Array.isArray(cached)) {
      loaded = true
      qualityRevision = revision
      mergeQuality(cached)
      return
    }
  }
  const data = await fetch('/api/library/quality').then(response => response.ok ? response.json() : null).catch(() => null)
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.error) {
    return
  }
  loaded = true
  mergeQuality(data)
  if (version) {
    qualityRevision = revision
    writeAnalysisCache('quality', version, data).catch(() => {})
  }
}

const applyQualityStatus = (status: { blurMax?: number, blinkMin?: number, contrastMin?: number, lumaMin?: number, focusMin?: number, total?: number, done?: number, stamp?: string } | null) => {
  if (status?.blurMax) {
    BLUR_MAX = status.blurMax
  }
  if (status?.blinkMin) {
    BLINK_MIN = status.blinkMin
  }
  if (status?.contrastMin) {
    CONTRAST_MIN = status.contrastMin
  }
  if (status?.lumaMin) {
    LUMA_MIN = status.lumaMin
  }
  if (status?.focusMin) {
    FOCUS_MIN = status.focusMin
  }
  if (status?.total) {
    snapshot.total = Math.max(snapshot.total, status.total)
    snapshot.done = Math.max(snapshot.done, status.done || 0)
    publish()
  }
}

const pollServerQuality = () => {
  if (pollTimer) {
    return
  }
  const tick = () => {
    fetch('/api/library/quality/status').then(response => response.ok ? response.json() : null).catch(() => null).then(status => {
      applyQualityStatus(status)
      const revision = Number(status?.revision)
      const finished = scanWasActive && !status?.active
      scanWasActive = Boolean(status?.active)
      const version = String(status?.stamp || (Number.isFinite(revision) ? revision : '') || '')
      const shouldFetch = !loaded || Boolean(status?.active) || finished || (Number.isFinite(revision) && revision !== qualityRevision)
      if (!shouldFetch) {
        if (Number.isFinite(revision)) {
          qualityRevision = revision
        }
        pollTimer = setTimeout(tick, 60000)
        return null
      }
      return (version && !status?.active
        ? readAnalysisCache<Record<string, QualityBits>>('quality', version).then(cached => cached || fetch('/api/library/quality').then(response => response.ok ? response.json() : {}))
        : fetch('/api/library/quality').then(response => response.ok ? response.json() : {})
      ).catch(() => ({})).then(data => {
        if (data && typeof data === 'object' && !Array.isArray(data) && !data.error) {
          mergeQuality(data)
          loaded = true
          if (version) {
            writeAnalysisCache('quality', version, data).catch(() => {})
          }
        }
        if (Number.isFinite(revision)) {
          qualityRevision = revision
        }
        pollTimer = setTimeout(tick, status?.active ? 4000 : 60000)
      })
    }).catch(() => {
      pollTimer = setTimeout(tick, 60000)
    })
  }
  tick()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useQualityStore = () => useSyncExternalStore(subscribe, () => snapshot, () => snapshot)

const landmarker = () => {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await import('@mediapipe/tasks-vision')
      const files = await vision.FilesetResolver.forVisionTasks('/models/mediapipe')
      return vision.FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 3,
        outputFaceBlendshapes: true
      })
    })().catch(error => {
      console.warn('闭眼模型没有加载', error)
      return null
    })
  }
  return landmarkerPromise
}

const sharpnessOf = (image: HTMLImageElement) => {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    return undefined
  }
  context.drawImage(image, 0, 0, size, size)
  const { data } = context.getImageData(0, 0, size, size)
  const gray = (index: number) => data[index * 4] * 0.299 + data[index * 4 + 1] * 0.587 + data[index * 4 + 2] * 0.114
  let total = 0
  let count = 0
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const center = y * size + x
      const lap = 4 * gray(center) - gray(center - 1) - gray(center + 1) - gray(center - size) - gray(center + size)
      total += lap * lap
      count += 1
    }
  }
  return count ? total / count : undefined
}

const toneOf = (image: HTMLImageElement) => {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    return undefined
  }
  context.drawImage(image, 0, 0, size, size)
  const { data } = context.getImageData(0, 0, size, size)
  const gray = new Float64Array(size * size)
  let sum = 0
  let sum2 = 0
  let topR = 0
  let topB = 0
  let topL = 0
  let botL = 0
  let topN = 0
  let botN = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const value = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114
      gray[y * size + x] = value
      sum += value
      sum2 += value * value
      if (y < size / 3) {
        topR += data[i]
        topB += data[i + 2]
        topL += value
        topN += 1
      }
      if (y >= (size * 2) / 3) {
        botL += value
        botN += 1
      }
    }
  }
  const count = size * size
  const luma = sum / count
  let focus = 0
  for (let by = 0; by < size; by += 8) {
    for (let bx = 0; bx < size; bx += 8) {
      let total = 0
      let block = 0
      for (let y = Math.max(1, by); y < Math.min(size - 1, by + 8); y++) {
        for (let x = Math.max(1, bx); x < Math.min(size - 1, bx + 8); x++) {
          const center = y * size + x
          const lap = 4 * gray[center] - gray[center - 1] - gray[center + 1] - gray[center - size] - gray[center + size]
          total += lap * lap
          block += 1
        }
      }
      if (block) {
        focus = Math.max(focus, total / block)
      }
    }
  }
  return {
    luma,
    contrast: Math.sqrt(Math.max(0, sum2 / count - luma * luma)),
    focus,
    topWarm: topN ? (topR - topB) / topN : 0,
    sky: topN && botN ? topL / topN - botL / botN : 0,
    topLuma: topN ? topL / topN : luma
  }
}

const blinkOf = (result: { faceBlendshapes?: { categories?: { categoryName?: string, score?: number }[] }[] }) => {
  let blink = 0
  let found = false
  ;(result.faceBlendshapes || []).forEach(face => {
    const categories = face.categories || []
    const left = categories.find(item => item.categoryName === 'eyeBlinkLeft')?.score
    const right = categories.find(item => item.categoryName === 'eyeBlinkRight')?.score
    if (left == null && right == null) {
      return
    }
    found = true
    blink = Math.max(blink, left || 0, right || 0)
  })
  return found ? blink : undefined
}

const withTimeout = async <T,>(task: Promise<T>, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      task,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms)
      })
    ])
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
}

const scoreOne = async (entry: Entry) => {
  const current = snapshot.byId.get(entry.id)
  if (current?.blink != null && current?.sharp != null && current?.contrast != null && current?.focus != null) {
    return
  }
  const url = previewUrlForEntry(entry, entry.faces?.length ? 800 : 320)
  if (!url || url.startsWith('data:')) {
    retryAt.set(entry.id, Date.now() + 60000)
    return
  }
  let objectUrl = ''
  const image = new Image()
  try {
    if (entry.id.startsWith('quark:')) {
      const response = await withTimeout(fetch(url), 8000)
      const type = response.headers.get('content-type') || ''
      if (!response.ok || response.headers.get('X-Thumb-Placeholder') || type.includes('svg')) {
        retryAt.set(entry.id, Date.now() + 60000)
        return
      }
      objectUrl = URL.createObjectURL(await response.blob())
      image.src = objectUrl
    } else {
      image.src = url
    }
    await withTimeout(image.decode(), 6000)
  } catch {
    retryAt.set(entry.id, Date.now() + 60000)
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl)
    }
    return
  }
  const bits: QualityBits = { ...(current || {}) }
  if (entry.id.startsWith('quark:') && bits.sharp == null) {
    const sharp = sharpnessOf(image)
    if (sharp != null) {
      bits.sharp = sharp
    }
  }
  if (bits.contrast == null || bits.focus == null) {
    const tone = toneOf(image)
    if (tone) {
      bits.contrast = tone.contrast
      bits.luma = tone.luma
      bits.focus = tone.focus
      bits.topWarm = tone.topWarm
      bits.sky = tone.sky
      bits.topLuma = tone.topLuma
    }
  }
  if (entry.faces?.length && bits.blink == null) {
    const marker = await landmarker()
    if (marker) {
      try {
        const blink = blinkOf(marker.detect(image))
        if (blink != null) {
          bits.blink = blink
        }
      } catch (error) {
        console.warn(error)
      }
    }
  }
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl)
  }
  if (useful(bits)) {
    snapshot.byId.set(entry.id, bits)
    snapshot.done = [...snapshot.byId.values()].filter(useful).length
    dirty.add(entry.id)
    publish()
    persistQuality()
  } else {
    retryAt.set(entry.id, Date.now() + 60000)
  }
}

const pump = () => {
  if (running || !queue.length) {
    return
  }
  const entry = queue.shift()
  if (!entry) {
    return
  }
  running = true
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback
  const run = () => {
    withTimeout(scoreOne(entry), 10000).catch(() => {
      retryAt.set(entry.id, Date.now() + 60000)
    }).finally(() => {
      queued.delete(entry.id)
      running = false
      setTimeout(pump, 40)
    })
  }
  if (idle) {
    idle(run, { timeout: 1200 })
  } else {
    run()
  }
}

export const enqueueQuality = (entries: Entry[], facesOnly = false) => {
  loadQuality().then(() => {
    enqueueQualityNow(entries, facesOnly)
  }).catch(() => {
    enqueueQualityNow(entries, facesOnly)
  })
}

export const startQualityScan = (entries: Entry[]) => {
  if (!scanStarted) {
    scanStarted = true
    fetch('/api/library/quality/scan', { method: 'POST' }).catch(() => {})
    pollServerQuality()
  }
  enqueueQuality(entries.filter(entry => entry.id.startsWith('quark:') || entry.faces?.length), false)
}

const enqueueQualityNow = (entries: Entry[], facesOnly = false) => {
  const now = Date.now()
  const photos = entries.filter(entry => entry.type !== 'video' && (!facesOnly || entry.faces?.length))
  snapshot.total = Math.max(snapshot.total, photos.length)
  photos.forEach(entry => {
    const bits = snapshot.byId.get(entry.id)
    const needsBlink = Boolean(entry.faces?.length && bits?.blink == null)
    const needsQuark = entry.id.startsWith('quark:') && (bits?.sharp == null || bits?.contrast == null || bits?.focus == null)
    const needsContrast = (bits?.contrast == null || bits?.focus == null) && (entry.id.startsWith('quark:') || bits?.sharp != null)
    if (!entry?.id || queued.has(entry.id) || (!needsBlink && !needsQuark && !needsContrast)) {
      return
    }
    if ((retryAt.get(entry.id) || 0) > now) {
      return
    }
    queued.add(entry.id)
    queue.push(entry)
  })
  publish()
  pump()
}

export const isBlurry = (id: string) => {
  const bits = snapshot.byId.get(id)
  const sharp = bits?.sharp
  if (sharp == null || sharp <= 0 || sharp >= BLUR_MAX) {
    return false
  }
  if (bits?.contrast == null || bits?.focus == null) {
    return false
  }
  if (bits.contrast < CONTRAST_MIN) {
    return false
  }
  if (bits?.luma != null && bits.luma < LUMA_MIN) {
    return false
  }
  const sunset = bits?.topWarm != null && bits.topWarm > 22 && (bits.sky || 0) > 8
  const landscape = (bits?.sky || 0) > 25 && (bits?.topWarm == null || bits.topWarm < 22)
  const night = bits?.topLuma != null && bits.topLuma < 60 && (bits.luma || 0) < 95
  const softCloseup = (bits.topLuma || 0) > 195 && (bits.luma || 0) > 148 && sharp < 80 && bits.focus < 700
  if (!softCloseup && (sunset || landscape || night) && bits.focus >= FOCUS_MIN) {
    return false
  }
  const openSky = (bits.topWarm != null && bits.topWarm < -10) || (bits.topLuma || 0) > 180 || ((bits.luma || 0) > 175 && bits.contrast < 42)
  if (!softCloseup && openSky && bits.focus >= 350 && sharp >= 90) {
    return false
  }
  if (!softCloseup && bits.focus >= 700 && sharp >= 220) {
    return false
  }
  if (!softCloseup && bits.focus >= 2000 && sharp >= 170 && bits.contrast < 40) {
    return false
  }
  const fabricCloseup = bits.contrast >= 52 && (bits.topWarm || 0) > 10 && (bits.luma || 0) > 155
  if (!fabricCloseup && sharp < 90 && (bits.topWarm || 0) < -30) {
    return false
  }
  if (!fabricCloseup && sharp < 90 && (bits.sky || 0) > 70) {
    return false
  }
  if (sharp < 80 && bits.contrast < 40 && (bits.sky || 0) < -20 && (bits.topWarm || 0) < 0) {
    return false
  }
  if (sharp >= 180 && bits.focus >= 1800) {
    return false
  }
  return true
}

export const isClosedEyes = (id: string) => {
  const blink = snapshot.byId.get(id)?.blink
  return blink != null && blink >= BLINK_MIN
}

export const qualityReady = (id: string) => useful(snapshot.byId.get(id))
