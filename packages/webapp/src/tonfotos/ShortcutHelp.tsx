import { useEffect, useState } from 'react'

const ROWS = [
  ['搜索', 'Ctrl+F'],
  ['显示 / 隐藏文件信息', 'Ctrl+P'],
  ['收藏 / 取消收藏', 'Ctrl+L'],
  ['撤销上一步', 'Ctrl+Z'],
  ['快捷键一览', '? 或 Ctrl+/'],
  ['上一张 / 下一张', '← → 或 J K'],
  ['幻灯片暂停 / 继续', '空格'],
  ['关闭大图', 'Esc'],
  ['缩略图移动', '方向键']
]

let openHelp: () => void = () => {}

export const showShortcutHelp = () => openHelp()

export const ShortcutHelp = () => {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    openHelp = () => setOpen(true)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"]')) {
        return
      }
      if (event.key === '?' || ((event.ctrlKey || event.metaKey) && event.key === '/')) {
        event.preventDefault()
        setOpen(value => !value)
      }
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!open) {
    return null
  }

  return (
    <div className="tf-help" onMouseDown={() => setOpen(false)}>
      <div className="tf-help-card" onMouseDown={event => event.stopPropagation()}>
        <div className="tf-help-head">
          <strong>快捷键</strong>
          <button type="button" className="tf-header-button" onClick={() => setOpen(false)}>关闭</button>
        </div>
        <dl>
          {ROWS.map(([label, keys]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{keys}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}
