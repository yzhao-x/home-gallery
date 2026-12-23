import { useLibraryStore } from '../library/library-store'
import { allFaces, AUTO_CONFIRM_GAP, AUTO_CONFIRM_MIN, indexMarks, markKey, type FaceRef } from '../library/faces'
import { matchFacesInBackground } from '../library/face-match'
import type { Entry } from '../store/entry'

export const confirmFaces = (refs: FaceRef[], personId: string) => {
  useLibraryStore.getState().update(data => {
    const faces = data.faces.filter(face => !refs.some(ref => ref.entry.id === face.entryId && ref.faceIndex === face.faceIndex))
    refs.forEach(ref => faces.push({ entryId: ref.entry.id, faceIndex: ref.faceIndex, personId, status: 'confirmed' }))
    return { ...data, faces }
  })
}

export const ignoreFaces = (refs: FaceRef[]) => {
  useLibraryStore.getState().update(data => {
    const next = data.faces.filter(face => !refs.some(ref => ref.entry.id === face.entryId && ref.faceIndex === face.faceIndex))
    refs.forEach(ref => next.push({ entryId: ref.entry.id, faceIndex: ref.faceIndex, personId: '', status: 'ignored' }))
    return { ...data, faces: next }
  })
}

export const rejectFace = (ref: FaceRef, personId: string) => {
  rejectFaces([ref], personId)
}

export const rejectFaces = (refs: FaceRef[], personId: string) => {
  useLibraryStore.getState().update(data => {
    const next = data.faces.filter(face => !refs.some(ref => ref.entry.id === face.entryId && ref.faceIndex === face.faceIndex))
    refs.forEach(ref => next.push({ entryId: ref.entry.id, faceIndex: ref.faceIndex, personId, status: 'rejected' }))
    return { ...data, faces: next }
  })
}

const normalizeDescriptor = (values: number[] = []) => {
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

const dotDescriptor = (left: Float32Array, right: Float32Array) => {
  const length = Math.min(left.length, right.length)
  let sum = 0
  for (let i = 0; i < length; i++) {
    sum += left[i] * right[i]
  }
  return sum
}

const centroidOf = (faces: Float32Array[]) => {
  const length = faces[0]?.length || 0
  const sum = new Float32Array(length)
  faces.forEach(face => {
    for (let i = 0; i < length; i++) {
      sum[i] += face[i]
    }
  })
  for (let i = 0; i < length; i++) {
    sum[i] /= faces.length || 1
  }
  return normalizeDescriptor(Array.from(sum))
}

export const autoConfirmHighFaces = (entries: Entry[]) => {
  const { people, faces } = useLibraryStore.getState()
  if (!people.length || !entries.length) {
    return 0
  }
  const marks = indexMarks(faces)
  const detected = allFaces(entries)
  const confirmedByPerson = people.map(person => {
    const refs = detected.filter(ref => {
      const mark = marks.get(markKey(ref.entry.id, ref.faceIndex))
      return mark?.status === 'confirmed' && mark.personId === person.id
    })
    const vectors = refs.map(ref => normalizeDescriptor(ref.face.descriptor))
    return { personId: person.id, vectors, center: vectors.length ? centroidOf(vectors) : null }
  }).filter(item => item.vectors.length && item.center)
  if (!confirmedByPerson.length) {
    return 0
  }
  const pending: { ref: FaceRef, personId: string }[] = []
  detected.forEach(ref => {
    const key = markKey(ref.entry.id, ref.faceIndex)
    if (marks.has(key)) {
      return
    }
    const query = normalizeDescriptor(ref.face.descriptor)
    const ranked = confirmedByPerson.map(item => {
      let nearest = 0
      item.vectors.forEach(vector => {
        nearest = Math.max(nearest, dotDescriptor(query, vector))
      })
      return { personId: item.personId, score: Math.max(nearest, dotDescriptor(query, item.center!)) }
    }).sort((a, b) => b.score - a.score)
    const best = ranked[0]
    const second = ranked[1]?.score || 0
    if (!best || best.score < AUTO_CONFIRM_MIN || best.score - second < AUTO_CONFIRM_GAP) {
      return
    }
    const rejected = faces.some(face => face.entryId === ref.entry.id && face.faceIndex === ref.faceIndex && face.personId === best.personId && face.status === 'rejected')
    if (rejected) {
      return
    }
    pending.push({ ref, personId: best.personId })
  })
  if (!pending.length) {
    return 0
  }
  return applyAutoConfirm(pending)
}

const applyAutoConfirm = (pending: { ref: FaceRef, personId: string }[]) => {
  if (!pending.length) {
    return 0
  }
  useLibraryStore.getState().update(data => {
    const next = data.faces.filter(face => !pending.some(item => item.ref.entry.id === face.entryId && item.ref.faceIndex === face.faceIndex))
    pending.forEach(item => next.push({ entryId: item.ref.entry.id, faceIndex: item.ref.faceIndex, personId: item.personId, status: 'confirmed' }))
    return { ...data, faces: next }
  })
  return pending.length
}

export const autoConfirmHighFacesInBackground = async (entries: Entry[]) => {
  const { people, faces } = useLibraryStore.getState()
  if (!people.length || !entries.length) {
    return 0
  }
  try {
    const matched = await matchFacesInBackground(entries, people, faces)
    return applyAutoConfirm(matched.autoConfirm)
  } catch {
    return autoConfirmHighFaces(entries)
  }
}

export const assignFace = (entryId: string, faceIndex: number, personId: string) => {
  useLibraryStore.getState().update(data => ({
    ...data,
    faces: [
      ...data.faces.filter(face => !(face.entryId === entryId && face.faceIndex === faceIndex)),
      ...(personId ? [{ entryId, faceIndex, personId, status: 'confirmed' as const }] : [])
    ]
  }))
}
