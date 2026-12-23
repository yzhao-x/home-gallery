import type { Entry } from '../store/entry'
import { isQuarkEntry } from '../quark/quark-library'

type DesktopBridge = {
  pickFolder?: () => Promise<string | null>
}

const pickDir = async () => {
  const bridge = (window as Window & { homeGallery?: DesktopBridge }).homeGallery
  if (bridge?.pickFolder) {
    return bridge.pickFolder()
  }
  const response = await fetch('api/library/folders/pick', { method: 'POST' })
  const body = await response.json().catch(() => ({}))
  return body.dir || null
}

export const exportEntries = async (entries: Entry[]) => {
  const local = entries.filter(entry => !isQuarkEntry(entry))
  const skipped = entries.length - local.length
  if (!local.length) {
    window.alert(skipped ? '选中的都是夸克网盘里的文件，这次先不导出。' : '没有可导出的照片')
    return
  }
  const dir = await pickDir()
  if (!dir) {
    return
  }
  const files = local.flatMap(entry => {
    const file = (entry.files || []).find(item => !/\.(xmp|aae|thm)$/i.test(item.filename || ''))
    return file ? [{ index: file.index, filename: file.filename }] : []
  })
  const response = await fetch('api/library/files/export', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ dir, files })
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    window.alert(body.error?.message || '没有导出这些照片')
    return
  }
  const extra = skipped ? `，另有 ${skipped} 张夸克照片未导出` : ''
  window.alert(`已导出 ${body.copied || 0} 张到 ${dir}${extra}`)
}
