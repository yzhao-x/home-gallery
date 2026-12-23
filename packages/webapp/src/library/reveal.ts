import type { Entry } from '../store/entry'
import { isQuarkEntry } from '../quark/quark-library'

type DesktopBridge = {
  revealFile?: (filePath: string) => Promise<boolean>
}

export const revealEntry = async (entry: Entry) => {
  if (isQuarkEntry(entry)) {
    window.alert('夸克网盘里的文件不能在访达中显示')
    return false
  }
  const file = (entry.files || []).find(item => !/\.(xmp|aae|thm)$/i.test(item.filename || '')) || entry.files?.[0]
  if (!file?.index || !file.filename) {
    window.alert('没有找到这张照片的本地路径')
    return false
  }
  const response = await fetch('api/library/files/reveal', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ index: file.index, filename: file.filename })
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    window.alert(body.error?.message || '没有在访达中打开这个文件')
    return false
  }
  const bridge = (window as Window & { homeGallery?: DesktopBridge }).homeGallery
  if (bridge?.revealFile && body.path) {
    await bridge.revealFile(body.path).catch(() => false)
  }
  return true
}
