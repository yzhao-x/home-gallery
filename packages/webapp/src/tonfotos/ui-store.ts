import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type ReelMode = 'folders' | 'events' | 'albums' | 'people' | 'memories' | 'calendar' | 'videos'

type UiStore = {
  zoom: Record<ReelMode, number>
  infoOpen: boolean
  showFaces: boolean
  showFilenames: boolean
  selectedId: string | null
  selectedKey: string | null
  viewList: string[]
  viewKeys: string[]
  picked: string[]
  compareIds: string[]
  setZoom: (mode: ReelMode, zoom: number) => void
  setInfoOpen: (open: boolean) => void
  setShowFaces: (show: boolean) => void
  setShowFilenames: (show: boolean) => void
  select: (id: string | null) => void
  selectItem: (key: string | null, id: string | null) => void
  setViewList: (ids: string[]) => void
  setViewKeys: (keys: string[]) => void
  setPicked: (ids: string[]) => void
  togglePicked: (id: string) => void
  clearPicked: () => void
  setCompareIds: (ids: string[]) => void
}

export const MIN_ZOOM = 5
export const MAX_ZOOM = 12

export const useUiStore = create<UiStore>()(persist((set) => ({
  zoom: { folders: 5, events: 5, albums: 5, people: 5, memories: 5, calendar: 5, videos: 5 },
  infoOpen: true,
  showFaces: true,
  showFilenames: false,
  selectedId: null,
  selectedKey: null,
  viewList: [],
  viewKeys: [],
  picked: [],
  compareIds: [],
  setZoom: (mode, zoom) => set(state => ({ zoom: { ...state.zoom, [mode]: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)) } })),
  setInfoOpen: infoOpen => set({ infoOpen }),
  setShowFaces: showFaces => set({ showFaces }),
  setShowFilenames: showFilenames => set({ showFilenames }),
  select: selectedId => set({ selectedId, selectedKey: null }),
  selectItem: (selectedKey, selectedId) => set({ selectedKey, selectedId }),
  setViewList: viewList => set({ viewList }),
  setViewKeys: viewKeys => set({ viewKeys }),
  setPicked: picked => set({ picked }),
  togglePicked: id => set(state => ({ picked: state.picked.includes(id) ? state.picked.filter(item => item !== id) : [...state.picked, id] })),
  clearPicked: () => set({ picked: [] }),
  setCompareIds: compareIds => set({ compareIds })
}), {
  name: 'tonfotos-ui',
  partialize: state => ({ zoom: state.zoom, infoOpen: state.infoOpen, showFaces: state.showFaces, showFilenames: state.showFilenames })
}))

export const modeOfPath = (pathname: string): ReelMode | 'locations' | 'view' | 'settings' | null => {
  if (pathname.startsWith('/settings')) return 'settings'
  if (pathname.startsWith('/view') || pathname.startsWith('/quark/view')) return 'view'
  if (pathname.startsWith('/folders')) return 'folders'
  if (pathname.startsWith('/events') || pathname === '/') return 'events'
  if (pathname.startsWith('/albums') || pathname.startsWith('/duplicates')) return 'albums'
  if (pathname.startsWith('/people')) return 'people'
  if (pathname.startsWith('/map')) return 'locations'
  if (pathname.startsWith('/memories')) return 'memories'
  if (pathname.startsWith('/calendar')) return 'calendar'
  if (pathname.startsWith('/videos')) return 'videos'
  return null
}
