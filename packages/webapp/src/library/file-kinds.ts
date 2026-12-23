import type { Entry } from '../store/entry'
import { localDate } from '../utils/local-date'

const RAW_HEIC = /\.(heic|heif|hif|dng|cr2|cr3|crw|nef|nrw|arw|orf|raf|rw2|raw|srw|pef)$/i

const known = (value: unknown) => {
  const text = value == null ? '' : String(value).trim()
  if (!text || /^unknown$/i.test(text) || text === '-1') {
    return ''
  }
  return text
}

export const fileNamesOf = (entry: Entry) => (entry.files || []).map(file => file.filename || '')

export const isRawOrHeic = (entry: Entry) => {
  if (entry.type === 'rawImage') {
    return true
  }
  return fileNamesOf(entry).some(name => RAW_HEIC.test(name.split('/').pop() || ''))
}

export const cameraOf = (entry: Entry) => {
  const make = known(entry['make'])
  const model = known(entry['model'])
  return [make, model].filter(Boolean).join(' ')
}

export const hasDate = (entry: Entry) => !!localDate(entry.date)

export const cameraKey = (name: string) => `camera:${encodeURIComponent(name)}`

export const tagKey = (name: string) => `tag:${encodeURIComponent(name)}`

export const decodeAlbumKey = (key: string, prefix: string) => {
  if (!key.startsWith(prefix)) {
    return ''
  }
  try {
    return decodeURIComponent(key.slice(prefix.length))
  } catch {
    return key.slice(prefix.length)
  }
}
