import { getEntryMetaByKey } from './utils.js'

export const visualMapper = {
  name: 'visualMapper',
  mapEntry(entry, media) {
    const visual = getEntryMetaByKey(entry, 'visual')
    if (!visual?.phash) {
      return
    }
    media.visual = {
      phash: visual.phash,
      vector: visual.vector || ''
    }
  }
}
