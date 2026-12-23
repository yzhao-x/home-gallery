import { create } from 'zustand'
import { readAnalysisCache, writeAnalysisCache } from './analysis-cache'

export type VisionItem = {
  scenes?: string[]
  text?: string
}

type VisionStore = {
  items: Record<string, VisionItem>
  message: string
  cached: number
  load: () => Promise<void>
}

export const useVisionStore = create<VisionStore>((set, get) => ({
  items: {},
  message: '',
  cached: -1,
  async load() {
    const status = await fetch('/api/library/vision/status').then(response => response.ok ? response.json() : null).catch(() => null)
    const cached = Number(status?.cached)
    const active = Boolean(status?.active)
    const shouldFetch = get().cached < 0 || (Number.isFinite(cached) && cached !== get().cached) || active
    let next = get().items
    if (shouldFetch) {
      const version = Number.isFinite(cached) ? String(cached) : ''
      const cachedItems = !active && version ? await readAnalysisCache<Record<string, VisionItem>>('vision', version) : null
      const items = cachedItems || await fetch('/api/library/vision').then(response => response.ok ? response.json() : {}).catch(() => ({}))
      next = items && typeof items === 'object' ? items : {}
      if (!cachedItems && version && !active) {
        writeAnalysisCache('vision', version, next).catch(() => {})
      }
    }
    set({
      items: next,
      cached: Number.isFinite(cached) ? cached : Object.keys(next).length,
      message: active ? (status.message || '正在识别画面') : ''
    })
  }
}))
