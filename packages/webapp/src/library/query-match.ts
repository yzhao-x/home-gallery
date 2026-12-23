import type { Entry } from '../store/entry'
import type { FaceMark, Person } from './library-store'
import { entriesForPerson } from './person-entries'
import { isNightHour, isNightQuery, sceneLabelsFor } from './scenes'
import { cameraOf, fileNamesOf } from './file-kinds'
import { localDate } from '../utils/local-date'

export const matchesScene = (entry: { scenes?: string[], ocr?: string, tags?: string[], description?: string, date?: string }, term: string) => {
  const labels = sceneLabelsFor(term)
  const hay = `${(entry.scenes || []).join(' ')} ${entry.ocr || ''} ${(entry.tags || []).join(' ')} ${entry.description || ''}`.toLowerCase()
  if (labels.some(label => hay.includes(label))) {
    return true
  }
  return isNightQuery(term) && isNightHour(entry.date)
}

export const queryTokens = (term: string) => term.trim().toLowerCase().split(/\s+/).filter(Boolean)

const matchesOne = (entry: Entry, value: string, people: Person[], faces: FaceMark[], personIds?: Set<string>) => {
  const hay = [
    ...fileNamesOf(entry),
    ...(entry.tags || []),
    ...(entry.scenes || []),
    entry.ocr,
    entry.description,
    entry['city'],
    entry['state'],
    entry['country'],
    cameraOf(entry),
    entry.date,
    localDate(entry.date)?.year
  ].filter(Boolean).join(' ').toLowerCase()
  if (hay.includes(value) || matchesScene(entry, value)) {
    return true
  }
  if (personIds) {
    return personIds.has(entry.id)
  }
  const named = people.filter(person => person.name.toLowerCase().includes(value))
  return named.some(person => entriesForPerson([entry], faces, person.id).length > 0)
}

export const matchesLibraryQuery = (entry: Entry, term: string, people: Person[] = [], faces: FaceMark[] = [], personIds?: Set<string>) => {
  const tokens = queryTokens(term)
  if (!tokens.length) {
    return true
  }
  return tokens.every(token => {
    const named = people.filter(person => person.name.toLowerCase().includes(token))
    const ids = personIds && tokens.length === 1
      ? personIds
      : new Set(named.flatMap(person => entriesForPerson([entry], faces, person.id).map(item => item.id)))
    return matchesOne(entry, token, people, faces, ids.size ? ids : undefined)
  })
}

export const entriesMatchingQuery = (entries: Entry[], term: string, people: Person[], faces: FaceMark[]) => {
  const tokens = queryTokens(term)
  if (!tokens.length) {
    return entries
  }
  return entries.filter(entry => matchesLibraryQuery(entry, term, people, faces))
}
