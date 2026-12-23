import type { NavigateFunction } from 'react-router-dom'
import type { Entry } from '../store/entry'
import { useUiStore } from '../tonfotos/ui-store'

export const playSlideshow = (navigate: NavigateFunction, pathname: string, search: string, entries: Entry[], keys?: string[]) => {
  const start = entries[0]
  if (!start) {
    return
  }
  const state = useUiStore.getState()
  state.setViewList(entries.map(entry => entry.id))
  state.setViewKeys(keys && keys.length === entries.length ? keys : entries.map(entry => entry.id))
  state.selectItem(keys?.[0] || start.id, start.id)
  navigate(`/view/${start.shortId}`, { state: { slideshow: true, listLocation: { pathname, search, hash: '' } } })
}
