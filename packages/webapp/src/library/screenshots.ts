import type { Entry } from '../store/entry'

const fileText = (entry: Entry) => (entry.files || []).map(file => file.filename || '').join(' ').toLowerCase()

export const isScreenshot = (entry: Entry) => {
  const text = fileText(entry)
  if (!text) {
    return false
  }
  if (/(^|\/)screenshots?\//.test(text) || /screenshot|screen[ _-]?shot|截屏|截图|screencapture|wp_ss_/.test(text)) {
    return true
  }
  const png = (entry.files || []).some(file => /\.png$/i.test(file.filename || ''))
  const make = String(entry.make || '').toLowerCase()
  const wechat = /weixin|wechat|mmexport/.test(text)
  return png && !wechat && (!make || make === 'unknown') && entry.type !== 'video'
}

export const withoutScreenshots = (entries: Entry[]) => entries.filter(entry => !isScreenshot(entry))
