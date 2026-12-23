import type { Entry } from '../store/entry'
import { cosine, vectorOf } from './visual'

const BURST_MS = 8 * 1000
const MIN_SCORE = 0.75

export type BurstStack = {
  cover: Entry
  entries: Entry[]
}

export const stackBursts = (entries: Entry[]): BurstStack[] => {
  const sorted = [...entries].sort((a, b) => (a.date || '') < (b.date || '') ? -1 : 1)
  const stacks: BurstStack[] = []
  sorted.forEach(entry => {
    const current = stacks[stacks.length - 1]
    const previous = current?.entries[current.entries.length - 1]
    const closeInTime = previous && Math.abs(Date.parse(entry.date) - Date.parse(previous.date)) <= BURST_MS
    const left = previous ? vectorOf(previous) : null
    const right = vectorOf(entry)
    const similar = left && right ? cosine(left, right) >= MIN_SCORE : false
    if (current && closeInTime && similar && entry.type !== 'video' && previous?.type !== 'video') {
      current.entries.push(entry)
      return
    }
    stacks.push({ cover: entry, entries: [entry] })
  })
  return stacks
}
