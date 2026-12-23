import { useSyncExternalStore } from 'react'
import { previewUrlForEntry } from '../utils/preview'
import type { ModelBits } from './keep-rank'

type PreviewEntry = { id: string, hash?: string, previews?: string[] }

type Snapshot = { revision: number, byId: Map<string, ModelBits> }

const MODEL = 'http://127.0.0.1:3001/models/face_landmarker.task'
const QUALITY = 'http://127.0.0.1:3001/quality'

let snapshot: Snapshot = { revision: 0, byId: new Map() }
const listeners = new Set<() => void>()
const queued = new Set<string>()
const queue: PreviewEntry[] = []
let running = false
let landmarkerPromise: Promise<{ detect: (image: CanvasImageSource) => { faceBlendshapes?: { categories?: { categoryName?: string, score?: number }[] }[] } } | null> | null = null

const publish = (id: string, bits: ModelBits) => {
  const byId = new Map(snapshot.byId)
  byId.set(id, bits)
  snapshot = { revision: snapshot.revision + 1, byId }
  listeners.forEach(listener => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useKeepScores = () => useSyncExternalStore(subscribe, () => snapshot, () => snapshot)

const sharpnessOf = (image: CanvasImageSource) => {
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

const scoreOne = async (entry: PreviewEntry) => {
  const url = previewUrlForEntry(entry, 320)
  if (!url || url.startsWith('data:')) {
    publish(entry.id, {})
    return
  }
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    publish(entry.id, {})
    return
  }
  const bits: ModelBits = {}
  const sharp = sharpnessOf(image)
  if (sharp != null) {
    bits.sharp = sharp
  }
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
  try {
    const response = await fetch(url)
    const blob = await response.blob()
    const rated = await fetch(QUALITY, {
      method: 'POST',
      headers: { 'content-type': blob.type || 'image/jpeg' },
      body: blob
    })
    if (rated.ok) {
      const body = await rated.json()
      if (typeof body.technical === 'number') {
        bits.technical = body.technical
      }
      if (typeof body.aesthetic === 'number') {
        bits.aesthetic = body.aesthetic
      }
    }
  } catch {
    // 画质服务没起来时，仍用清晰度和分辨率。
  }
  publish(entry.id, bits)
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
  scoreOne(entry).finally(() => {
    queued.delete(entry.id)
    running = false
    setTimeout(pump, 0)
  })
}

export const enqueueKeepScores = (entries: PreviewEntry[]) => {
  entries.forEach(entry => {
    if (!entry?.id || snapshot.byId.has(entry.id) || queued.has(entry.id)) {
      return
    }
    queued.add(entry.id)
    queue.push(entry)
  })
  pump()
}
