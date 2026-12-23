import type { TDatabaseEntry } from '@home-gallery/types'

export type Entry = TDatabaseEntry & {
  id: string
  hash: string
  shortId: string
  type: string
  date: string
  year: number
  width: number
  height: number
  latitude: number
  longitude: number
  tags: string[]
  appliedEventIds?: string[],
  textCache?: string | false
  similarityHash: string
  faces?: any[],
  visual?: { phash: [number, number], vector?: string }
  live?: { video?: string, frames?: string[] }
  hiddenIds?: string[]
  scenes?: string[]
  ocr?: string
  rotation?: number
  description?: string
  rating?: number
}