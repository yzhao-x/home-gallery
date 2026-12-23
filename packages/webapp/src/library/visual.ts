import type { Entry } from '../store/entry'

export const decodeVector = (packed: string) => {
  const binary = atob(packed)
  const vector = new Float32Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    vector[i] = binary.charCodeAt(i) - 128
  }
  return vector
}

export const cosine = (a: Float32Array, b: Float32Array) => {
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

export const vectorOf = (entry: Entry) => entry.visual?.vector ? decodeVector(entry.visual.vector) : null

export const similarEntries = (seed: Entry, entries: Entry[], limit = 80) => {
  const seedVector = vectorOf(seed)
  if (!seedVector) {
    return []
  }
  return entries
    .filter(entry => entry.id !== seed.id && (entry.type === 'image' || entry.type === 'rawImage'))
    .map(entry => {
      const vector = vectorOf(entry)
      return vector ? { entry, score: cosine(seedVector, vector) } : null
    })
    .filter((item): item is { entry: Entry, score: number } => !!item && item.score >= 0.62)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(item => item.entry)
}
