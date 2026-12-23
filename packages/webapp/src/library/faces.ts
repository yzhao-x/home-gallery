import type { Entry } from '../store/entry'
import type { FaceMark, Person } from './library-store'

export type FaceRef = {
  entry: Entry
  faceIndex: number
  face: any
}

type Vec = Float32Array

export const cosine = (a: number[] = [], b: number[] = []) => {
  const length = Math.min(a.length, b.length)
  if (!length) {
    return 0
  }
  let dot = 0
  let left = 0
  let right = 0
  for (let i = 0; i < length; i++) {
    dot += a[i] * b[i]
    left += a[i] * a[i]
    right += b[i] * b[i]
  }
  return dot / ((Math.sqrt(left) * Math.sqrt(right)) || 1)
}

export const allFaces = (entries: Entry[]): FaceRef[] => {
  const faces: FaceRef[] = []
  entries.forEach(entry => {
    (entry.faces || []).forEach((face, faceIndex) => {
      if (face?.descriptor?.length) {
        faces.push({ entry, faceIndex, face })
      }
    })
  })
  return faces
}

export const markKey = (entryId: string, faceIndex: number) => `${entryId}|${faceIndex}`

export const indexMarks = (faces: FaceMark[]) => {
  const marks = new Map<string, FaceMark>()
  faces.forEach(face => marks.set(markKey(face.entryId, face.faceIndex), face))
  return marks
}

export const markOf = (faces: FaceMark[], entryId: string, faceIndex: number) => {
  return faces.find(face => face.entryId === entryId && face.faceIndex === faceIndex)
}

export const personOfFace = (people: Person[], faces: FaceMark[], entryId: string, faceIndex: number) => {
  const mark = markOf(faces, entryId, faceIndex)
  if (!mark || mark.status !== 'confirmed') {
    return null
  }
  return people.find(person => person.id === mark.personId) || null
}

const normalize = (values: number[] = []): Vec => {
  const out = new Float32Array(values.length)
  let norm = 0
  for (let i = 0; i < values.length; i++) {
    out[i] = values[i]
    norm += values[i] * values[i]
  }
  norm = Math.sqrt(norm) || 1
  for (let i = 0; i < out.length; i++) {
    out[i] /= norm
  }
  return out
}

const dot = (a: Vec, b: Vec) => {
  const length = Math.min(a.length, b.length)
  let sum = 0
  for (let i = 0; i < length; i++) {
    sum += a[i] * b[i]
  }
  return sum
}

export const SUGGEST_MIN = 0.55
export const AUTO_CONFIRM_MIN = 0.76
export const AUTO_CONFIRM_GAP = 0.06
export const BATCH_CONFIRM_MIN = 0.70

type PersonMatcher = {
  vectors: Vec[]
  center: Vec | null
}

const matcherCache = new Map<string, PersonMatcher>()
const queryCache = new WeakMap<number[], Vec>()

const facesKey = (refs: FaceRef[]) => refs.map(ref => `${ref.entry.id}:${ref.faceIndex}`).join(',')

const queryOf = (descriptor: number[] = []) => {
  const hit = queryCache.get(descriptor)
  if (hit) {
    return hit
  }
  const query = normalize(descriptor)
  queryCache.set(descriptor, query)
  return query
}

const matcherOf = (personFaces: FaceRef[]): PersonMatcher => {
  const key = facesKey(personFaces)
  const hit = matcherCache.get(key)
  if (hit) {
    return hit
  }
  const vectors = personFaces.map(ref => normalize(ref.face.descriptor))
  let center: Vec | null = null
  if (vectors.length) {
    const length = vectors[0].length
    const sum = new Float32Array(length)
    vectors.forEach(vector => {
      for (let i = 0; i < length; i++) {
        sum[i] += vector[i]
      }
    })
    for (let i = 0; i < length; i++) {
      sum[i] /= vectors.length
    }
    center = normalize(Array.from(sum))
  }
  const matcher = { vectors, center }
  matcherCache.set(key, matcher)
  if (matcherCache.size > 24) {
    const first = matcherCache.keys().next().value
    if (first) {
      matcherCache.delete(first)
    }
  }
  return matcher
}

const scoreMatcher = (matcher: PersonMatcher, query: Vec) => {
  if (!matcher.vectors.length || !query.length) {
    return 0
  }
  let nearest = 0
  for (let i = 0; i < matcher.vectors.length; i++) {
    const score = dot(query, matcher.vectors[i])
    if (score > nearest) {
      nearest = score
    }
  }
  const centerScore = matcher.center ? dot(query, matcher.center) : 0
  return nearest > centerScore ? nearest : centerScore
}

export const faceScore = (personFaces: FaceRef[], descriptor: number[] = []) => {
  if (!personFaces.length || !descriptor.length) {
    return 0
  }
  return scoreMatcher(matcherOf(personFaces), queryOf(descriptor))
}

export const suggestionsFor = (personFaces: FaceRef[], unknown: FaceRef[], threshold = SUGGEST_MIN) => {
  if (!personFaces.length) {
    return []
  }
  const matcher = matcherOf(personFaces)
  return unknown
    .map(ref => ({ ref, score: scoreMatcher(matcher, queryOf(ref.face.descriptor)) }))
    .filter(item => item.score >= threshold)
    .sort((a, b) => b.score - a.score)
}

export const suggestionsByPerson = (peopleFaces: { personId: string, faces: FaceRef[] }[], unknown: FaceRef[], threshold = SUGGEST_MIN) => {
  const matchers = peopleFaces.map(item => ({
    personId: item.personId,
    matcher: matcherOf(item.faces),
    hits: [] as { ref: FaceRef, score: number }[]
  }))
  unknown.forEach(ref => {
    const query = queryOf(ref.face.descriptor)
    matchers.forEach(item => {
      if (!item.matcher.vectors.length) {
        return
      }
      const score = scoreMatcher(item.matcher, query)
      if (score >= threshold) {
        item.hits.push({ ref, score })
      }
    })
  })
  const result = new Map<string, { ref: FaceRef, score: number }[]>()
  matchers.forEach(item => {
    item.hits.sort((a, b) => b.score - a.score)
    result.set(item.personId, item.hits)
  })
  return result
}

export const rankedPersonScores = (peopleFaces: { personId: string, faces: FaceRef[] }[], descriptor: number[] = []) => {
  return peopleFaces
    .map(item => ({ personId: item.personId, score: faceScore(item.faces, descriptor) }))
    .sort((a, b) => b.score - a.score)
}

type VpNode = {
  index: number
  threshold: number
  left?: VpNode
  right?: VpNode
}

const dist = (a: Vec, b: Vec) => 1 - dot(a, b)

const buildVp = (points: Vec[], indices: number[]): VpNode | undefined => {
  if (!indices.length) {
    return undefined
  }
  const vantage = indices[indices.length - 1]
  const rest = indices.slice(0, -1)
  if (!rest.length) {
    return { index: vantage, threshold: 0 }
  }
  const ranked = rest
    .map(index => ({ index, distance: dist(points[vantage], points[index]) }))
    .sort((a, b) => a.distance - b.distance)
  const mid = Math.floor(ranked.length / 2)
  return {
    index: vantage,
    threshold: ranked[mid].distance,
    left: buildVp(points, ranked.slice(0, mid).map(item => item.index)),
    right: buildVp(points, ranked.slice(mid).map(item => item.index))
  }
}

const searchVp = (points: Vec[], node: VpNode | undefined, query: Vec, best: { index: number, distance: number }) => {
  if (!node) {
    return best
  }
  const distance = dist(points[node.index], query)
  if (distance < best.distance) {
    best.index = node.index
    best.distance = distance
  }
  if (distance < node.threshold) {
    searchVp(points, node.left, query, best)
    if (distance + best.distance >= node.threshold) {
      searchVp(points, node.right, query, best)
    }
  } else {
    searchVp(points, node.right, query, best)
    if (distance - best.distance <= node.threshold) {
      searchVp(points, node.left, query, best)
    }
  }
  return best
}

const nearestSeed = (points: Vec[], root: VpNode | undefined, built: number, query: Vec) => {
  let best = { index: -1, distance: Number.POSITIVE_INFINITY }
  if (root) {
    best = searchVp(points, root, query, best)
  }
  for (let index = built; index < points.length; index++) {
    const distance = dist(points[index], query)
    if (distance < best.distance) {
      best = { index, distance }
    }
  }
  return best
}

export const clusterDescriptors = (descriptors: number[][], threshold = 0.58) => {
  const clusters: number[][] = []
  const seeds: Vec[] = []
  let root: VpNode | undefined
  let built = 0
  descriptors.forEach((descriptor, faceIndex) => {
    const query = normalize(descriptor)
    if (seeds.length >= 48 && built < seeds.length - 64) {
      root = buildVp(seeds, seeds.map((_, index) => index))
      built = seeds.length
    }
    const nearest = nearestSeed(seeds, root, built, query)
    const score = nearest.index >= 0 ? 1 - nearest.distance : -1
    if (nearest.index >= 0 && score >= threshold) {
      clusters[nearest.index].push(faceIndex)
    } else {
      clusters.push([faceIndex])
      seeds.push(query)
    }
  })
  return clusters.sort((a, b) => b.length - a.length)
}

export const unnamedClusters = (unknown: FaceRef[], threshold = 0.58) => {
  return clusterDescriptors(unknown.map(ref => ref.face.descriptor), threshold)
    .map(group => group.map(index => unknown[index]))
}

const clusterCache = new Map<string, string[][]>()

const hashKey = (value: string) => {
  let hash = 0
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0
  }
  return `${hash}:${value.length}`
}

const persistId = (key: string) => `hg-face-clusters:${hashKey(key)}`
const LATEST_ID = 'hg-face-clusters:latest'

const faceCacheId = (ref: FaceRef) => `${ref.entry.id}:${ref.faceIndex}`

const readStore = (id: string) => {
  try {
    return sessionStorage.getItem(id) || localStorage.getItem(id)
  } catch {
    return null
  }
}

const writeStore = (id: string, value: string) => {
  try {
    sessionStorage.setItem(id, value)
  } catch {
    // sessionStorage may be full; memory cache still works.
  }
  try {
    localStorage.setItem(id, value)
  } catch {
    // localStorage may be full or blocked.
  }
}

export const clusterCacheKey = (unknown: FaceRef[], threshold = 0.58) => {
  return `${threshold}|${unknown.length}|${unknown.map(faceCacheId).sort().join(',')}`
}

const asKeyGroups = (parsed: unknown, unknown: FaceRef[]): string[][] | undefined => {
  if (!Array.isArray(parsed)) {
    return undefined
  }
  if (!parsed.length) {
    return []
  }
  if (parsed.every(group => Array.isArray(group) && group.every(item => typeof item === 'string'))) {
    return parsed as string[][]
  }
  if (parsed.every(group => Array.isArray(group) && group.every(item => typeof item === 'number'))) {
    return (parsed as number[][]).map(group => group.map(index => unknown[index]).filter(Boolean).map(faceCacheId))
  }
  return undefined
}

export const readClusterCache = (key: string, unknown: FaceRef[] = []) => {
  const hit = clusterCache.get(key)
  if (hit) {
    return hit
  }
  try {
    const raw = readStore(persistId(key))
    if (!raw) {
      return undefined
    }
    const parsed = asKeyGroups(JSON.parse(raw), unknown)
    if (parsed) {
      clusterCache.set(key, parsed)
      return parsed
    }
  } catch {
    return undefined
  }
  return undefined
}

export const readLatestClusterCache = (unknown: FaceRef[] = []) => {
  try {
    const raw = readStore(LATEST_ID)
    if (!raw) {
      return undefined
    }
    const parsed = JSON.parse(raw)
    const groups = asKeyGroups(parsed?.groups || parsed, unknown)
    if (!groups) {
      return undefined
    }
    return refsFromKeys(unknown, groups)
  } catch {
    return undefined
  }
}

export const writeClusterCache = (key: string, groups: string[][]) => {
  clusterCache.set(key, groups)
  if (clusterCache.size > 4) {
    const first = clusterCache.keys().next().value
    if (first) {
      clusterCache.delete(first)
    }
  }
  const payload = JSON.stringify(groups)
  writeStore(persistId(key), payload)
  writeStore(LATEST_ID, JSON.stringify({ key, groups }))
}

const refsFromKeys = (unknown: FaceRef[], groups: string[][]) => {
  const byId = new Map(unknown.map(ref => [faceCacheId(ref), ref]))
  return groups.map(group => group.map(id => byId.get(id)).filter(Boolean) as FaceRef[])
}

export const cachedUnnamedClusters = (unknown: FaceRef[], threshold = 0.58) => {
  const key = clusterCacheKey(unknown, threshold)
  const hit = readClusterCache(key, unknown)
  if (hit) {
    return refsFromKeys(unknown, hit)
  }
  const groups = clusterDescriptors(unknown.map(ref => ref.face.descriptor), threshold)
  writeClusterCache(key, groups.map(group => group.map(index => faceCacheId(unknown[index]))))
  return groups.map(group => group.map(index => unknown[index]))
}
