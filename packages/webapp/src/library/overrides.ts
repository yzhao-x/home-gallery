import type { Entry } from '../store/entry'
import type { LibraryData } from './library-store'
import { sceneTextOf } from './scenes'
import type { VisionItem } from './vision-store'

export type LibraryOverrides = Pick<LibraryData, 'dates' | 'locations' | 'tags' | 'rotations' | 'captions'> & { ratings?: Record<string, number> }

export const applyOverrides = (entry: Entry, overrides: LibraryOverrides, vision: Record<string, VisionItem> = {}) => {
  const date = overrides.dates?.[entry.id]
  const location = overrides.locations?.[entry.id]
  const extraTags = overrides.tags?.[entry.id] || []
  const rotation = overrides.rotations?.[entry.id] || 0
  const caption = overrides.captions?.[entry.id]
  const rating = overrides.ratings?.[entry.id]
  const seen = vision[entry.id]
  const scenes = seen?.scenes || []
  const ocr = seen?.text || ''
  const tags = Array.from(new Set([...(entry.tags || []), ...extraTags]))
  const description = [entry.description, caption, ocr, sceneTextOf(scenes)].filter(Boolean).join(' ')
  const next: Entry = {
    ...entry,
    tags,
    description,
    scenes,
    ocr,
    rotation,
    rating: rating != null ? rating : entry.rating
  }
  if (date) {
    next.date = date
    next.year = new Date(date).getFullYear()
  }
  if (location?.latitude && location?.longitude) {
    next.latitude = location.latitude
    next.longitude = location.longitude
    if (location.name && !next['city']) {
      next['city'] = location.name
    }
  }
  if (rotation === 90 || rotation === 270) {
    const width = next.width
    next.width = next.height
    next.height = width
  }
  return next
}
