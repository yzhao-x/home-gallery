import { allFaces, indexMarks, markKey, type FaceRef } from './faces'
import type { FaceMark, Person } from './library-store'
import type { Entry } from '../store/entry'

export type FaceSuggestion = { ref: FaceRef, score: number }

const MATCH_CACHE = 'hg-face-match:latest'

const hashKey = (value: string) => {
  let hash = 0
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0
  }
  return `${hash}:${value.length}`
}

export const isWeakFace = (ref: FaceRef) => {
  const width = Number(ref.face?.width) || 0
  const height = Number(ref.face?.height) || 0
  return width * height < 0.003 || width < 0.04 || height < 0.04
}

export const matchCacheKey = (entries: Entry[], people: Person[], faces: FaceMark[]) => {
  const detected = allFaces(entries)
  const marks = indexMarks(faces)
  const unknown = detected.filter(ref => !marks.has(markKey(ref.entry.id, ref.faceIndex)))
  const confirmed = faces.filter(face => face.status === 'confirmed').length
  return hashKey(`${people.map(person => person.id).sort().join(',')}|${confirmed}|${unknown.length}|${unknown.map(ref => markKey(ref.entry.id, ref.faceIndex)).sort().join(',')}`)
}

export const readMatchCache = (key: string, unknown: FaceRef[]) => {
  try {
    const raw = localStorage.getItem(MATCH_CACHE) || sessionStorage.getItem(MATCH_CACHE)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw)
    if (parsed?.key !== key || !parsed.suggestions || typeof parsed.suggestions !== 'object') {
      return null
    }
    const byKey = new Map(unknown.map(ref => [markKey(ref.entry.id, ref.faceIndex), ref]))
    const suggestions = new Map<string, FaceSuggestion[]>()
    Object.entries(parsed.suggestions as Record<string, [string, number][]>).forEach(([personId, hits]) => {
      suggestions.set(personId, (hits || []).map(([faceKey, score]) => {
        const ref = byKey.get(faceKey)
        return ref ? { ref, score } : null
      }).filter(Boolean) as FaceSuggestion[])
    })
    return suggestions
  } catch {
    return null
  }
}

export const writeMatchCache = (key: string, suggestions: Map<string, FaceSuggestion[]>) => {
  const payload = {
    key,
    suggestions: Object.fromEntries([...suggestions.entries()].map(([personId, hits]) => [
      personId,
      hits.map(item => [markKey(item.ref.entry.id, item.ref.faceIndex), item.score])
    ]))
  }
  const raw = JSON.stringify(payload)
  try {
    sessionStorage.setItem(MATCH_CACHE, raw)
  } catch {
    // sessionStorage may be full; matching can still run.
  }
  try {
    localStorage.setItem(MATCH_CACHE, raw)
  } catch {
    // localStorage may be full or blocked.
  }
}

type MatchResult = {
  suggestions: Map<string, FaceSuggestion[]>
  autoConfirm: { ref: FaceRef, personId: string }[]
}

const compactRef = (ref: FaceRef): FaceRef => ({
  entry: { id: ref.entry.id, date: ref.entry.date } as FaceRef['entry'],
  faceIndex: ref.faceIndex,
  face: { descriptor: ref.face.descriptor }
})

export const matchFacesInBackground = (entries: Entry[], people: Person[], faces: FaceMark[]) => {
  const detected = allFaces(entries)
  const marks = indexMarks(faces)
  const unknown = detected.filter(ref => !marks.has(markKey(ref.entry.id, ref.faceIndex)))
  const peopleFaces = people.map(person => ({
    personId: person.id,
    faces: detected.filter(ref => {
      const mark = marks.get(markKey(ref.entry.id, ref.faceIndex))
      return mark?.status === 'confirmed' && mark.personId === person.id
    }).map(compactRef)
  }))
  const rejected = faces
    .filter(face => face.status === 'rejected')
    .map(face => `${face.entryId}|${face.faceIndex}|${face.personId}`)

  return new Promise<MatchResult>((resolve, reject) => {
    let worker: Worker | null = null
    const finish = (result: MatchResult) => {
      worker?.terminate()
      resolve(result)
    }
    try {
      worker = new Worker(new URL('./faces-match.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (event: MessageEvent<{
        suggestions: { personId: string, hits: { key: string, score: number }[] }[]
        autoConfirm: { key: string, personId: string }[]
      }>) => {
        const byKey = new Map(unknown.map(ref => [markKey(ref.entry.id, ref.faceIndex), ref]))
        const suggestions = new Map<string, FaceSuggestion[]>()
        ;(event.data.suggestions || []).forEach(item => {
          suggestions.set(item.personId, item.hits.map(hit => {
            const ref = byKey.get(hit.key)
            return ref ? { ref, score: hit.score } : null
          }).filter(Boolean) as FaceSuggestion[])
        })
        const autoConfirm = (event.data.autoConfirm || []).map(item => {
          const ref = byKey.get(item.key)
          return ref ? { ref, personId: item.personId } : null
        }).filter(Boolean) as { ref: FaceRef, personId: string }[]
        finish({ suggestions, autoConfirm })
      }
      worker.onerror = () => {
        worker?.terminate()
        reject(new Error('face match worker failed'))
      }
      worker.postMessage({
        people: peopleFaces,
        unknown: unknown.map(compactRef),
        rejected
      })
    } catch (error) {
      worker?.terminate()
      reject(error)
    }
  })
}
