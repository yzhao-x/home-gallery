import { useEffect } from 'react'
import { create } from 'zustand'

export type MenuItem = { label: string, onClick: () => void } | 'separator'

type MenuStore = {
  menu: { x: number, y: number, items: MenuItem[] } | null
  show: (x: number, y: number, items: MenuItem[]) => void
  hide: () => void
}

const useMenuStore = create<MenuStore>(set => ({
  menu: null,
  show: (x, y, items) => set({ menu: { x, y, items } }),
  hide: () => set({ menu: null })
}))

export const showMenu = (event: { clientX: number, clientY: number, preventDefault?: () => void, stopPropagation?: () => void }, items: MenuItem[]) => {
  event.preventDefault?.()
  event.stopPropagation?.()
  useMenuStore.getState().show(event.clientX, event.clientY, items.filter(Boolean))
}

export const MenuHost = () => {
  const menu = useMenuStore(state => state.menu)
  const hide = useMenuStore(state => state.hide)

  useEffect(() => {
    if (!menu) {
      return
    }
    const close = () => hide()
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && hide()
    window.addEventListener('mousedown', close)
    window.addEventListener('blur', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('blur', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu, hide])

  if (!menu) {
    return null
  }
  const left = Math.min(menu.x, window.innerWidth - 200)
  const top = Math.min(menu.y, window.innerHeight - 30 * menu.items.length - 12)
  return (
    <div className="tf-menu" style={{ left, top }} onMouseDown={event => event.stopPropagation()}>
      {menu.items.map((item, index) => item === 'separator'
        ? <hr key={index} />
        : <button key={index} type="button" onClick={() => { hide(); item.onClick() }}>{item.label}</button>)}
    </div>
  )
}
