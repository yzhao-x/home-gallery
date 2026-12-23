/// <reference lib="webworker" />
import { AUTO_CONFIRM_GAP, AUTO_CONFIRM_MIN, SUGGEST_MIN, suggestionsByPerson } from './faces'
import type { FaceRef } from './faces'

const worker = self as unknown as DedicatedWorkerGlobalScope

type PersonPayload = {
  personId: string
  faces: FaceRef[]
}

worker.onmessage = (event: MessageEvent<{
  people: PersonPayload[]
  unknown: FaceRef[]
  rejected?: string[]
  threshold?: number
}>) => {
  const people = event.data.people || []
  const unknown = event.data.unknown || []
  const rejected = new Set(event.data.rejected || [])
  const suggested = suggestionsByPerson(people, unknown, event.data.threshold ?? SUGGEST_MIN)
  const suggestions = people.map(person => ({
    personId: person.personId,
    hits: (suggested.get(person.personId) || []).map(item => ({
      key: `${item.ref.entry.id}|${item.ref.faceIndex}`,
      score: item.score
    }))
  }))

  const autoConfirm: { key: string, personId: string }[] = []
  unknown.forEach(ref => {
    const key = `${ref.entry.id}|${ref.faceIndex}`
    const ranked = people
      .map(person => {
        const hit = (suggested.get(person.personId) || []).find(item => item.ref.entry.id === ref.entry.id && item.ref.faceIndex === ref.faceIndex)
        return { personId: person.personId, score: hit?.score || 0 }
      })
      .sort((a, b) => b.score - a.score)
    const best = ranked[0]
    const second = ranked[1]?.score || 0
    if (!best || best.score < AUTO_CONFIRM_MIN || best.score - second < AUTO_CONFIRM_GAP) {
      return
    }
    if (rejected.has(`${key}|${best.personId}`)) {
      return
    }
    autoConfirm.push({ key, personId: best.personId })
  })

  worker.postMessage({ suggestions, autoConfirm })
}
