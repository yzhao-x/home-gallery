import type { Entry } from '../store/entry'
import type { FaceMark, Person } from './library-store'
import { indexMarks, markKey } from './faces'

export const entryIdsForPerson = (faces: FaceMark[], personId: string) => {
  const ids = new Set<string>()
  faces.forEach(face => {
    if (face.status === 'confirmed' && face.personId === personId) {
      ids.add(face.entryId)
    }
  })
  return ids
}

export const entriesForPerson = (entries: Entry[], faces: FaceMark[], personId: string) => {
  const ids = entryIdsForPerson(faces, personId)
  return entries.filter(entry => ids.has(entry.id) || (entry.hiddenIds || []).some(id => ids.has(id)))
}

export const unnamedFaceEntries = (entries: Entry[], faces: FaceMark[]) => {
  const marks = indexMarks(faces)
  return entries.filter(entry => (entry.faces || []).some((face, faceIndex) => face?.descriptor?.length && !marks.has(markKey(entry.id, faceIndex))))
}

export const personMatchingName = (people: Person[], term: string) => {
  const value = term.trim().toLowerCase()
  if (!value) {
    return null
  }
  const exact = people.find(person => person.name.toLowerCase() === value)
  if (exact) {
    return exact
  }
  const partial = people.filter(person => person.name.toLowerCase().includes(value))
  return partial.length === 1 ? partial[0] : null
}
