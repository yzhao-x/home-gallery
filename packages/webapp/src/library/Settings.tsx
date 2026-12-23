import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUiStore } from '../tonfotos/ui-store'
import { useEntryStore } from '../store/entry-store'
import { useLibraryStore } from './library-store'
import { showShortcutHelp } from '../tonfotos/ShortcutHelp'
import { unnamedFaceEntries } from './person-entries'
import { isClosedEyes, useQualityStore } from './quality-store'
import { fillMissingPlacesFully } from './fill-place'

const formatBytes = (value: number) => {
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`
  return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export const Settings = () => {
  const navigate = useNavigate()
  const showFilenames = useUiStore(state => state.showFilenames)
  const setShowFilenames = useUiStore(state => state.setShowFilenames)
  const sources = useLibraryStore(state => state.status.sources)
  const refreshStatus = useLibraryStore(state => state.refreshStatus)
  const entries = useEntryStore(state => state.allEntries)
  const faces = useLibraryStore(state => state.faces)
  const quality = useQualityStore()
  const noPlace = entries.filter(entry => !entry.latitude && !entry.longitude && !entry['city']).length
  const unnamed = unnamedFaceEntries(entries, faces).length
  const closedEyes = quality.revision >= 0 ? entries.filter(entry => isClosedEyes(entry.id)).length : 0
  const [qualityScan, setQualityScan] = useState(true)
  const [cacheLimitGb, setCacheLimitGb] = useState(10)
  const [cache, setCache] = useState<{ files: number, bytes: number } | null>(null)
  const [nearLimit, setNearLimit] = useState(false)
  const [note, setNote] = useState('')

  const load = () => {
    fetch('/api/library/settings').then(response => response.ok ? response.json() : null).then(data => {
      if (!data) {
        return
      }
      setQualityScan(data.qualityScan !== false)
      setCacheLimitGb(Number(data.cacheLimitGb) || 10)
      setCache(data.cache || null)
      setNearLimit(!!data.cacheNearLimit)
    }).catch(() => {})
    refreshStatus()
  }

  useEffect(() => {
    load()
  }, [])

  const save = async (next: { qualityScan?: boolean, cacheLimitGb?: number }) => {
    const body = { qualityScan: next.qualityScan ?? qualityScan, cacheLimitGb: next.cacheLimitGb ?? cacheLimitGb }
    const response = await fetch('/api/library/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
    if (response.ok) {
      setNote('设置已保存')
      load()
    }
  }

  const addSource = async () => {
    const response = await fetch('/api/library/sources/pick', { method: 'POST' })
    const body = await response.json().catch(() => ({}))
    if (body.cancelled) {
      return
    }
    if (!response.ok) {
      setNote(body.error?.message || '没有加上这个目录')
      return
    }
    setNote('已加入图库来源，新照片会自动进来')
    refreshStatus()
  }

  const removeSource = async (dir: string) => {
    if (!window.confirm(`从图库去掉这个来源？\n${dir}\n磁盘上的照片不会删除。`)) {
      return
    }
    const response = await fetch('/api/library/sources', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dir })
    })
    setNote(response.ok ? '已去掉这个来源' : '没有去掉这个来源')
    refreshStatus()
  }

  return (
    <section className="tf-section">
      <div className="tf-settings-page">
        <h2>设置</h2>
        <label className="tf-settings-row">
          <span>后台检查模糊照片</span>
          <input type="checkbox" checked={qualityScan} onChange={event => { setQualityScan(event.target.checked); save({ qualityScan: event.target.checked }) }} />
        </label>
        <label className="tf-settings-row">
          <span>缩略图下显示文件名</span>
          <input type="checkbox" checked={showFilenames} onChange={event => setShowFilenames(event.target.checked)} />
        </label>
        <label className="tf-settings-row">
          <span>预览缓存上限</span>
          <select value={cacheLimitGb} onChange={event => { const value = Number(event.target.value); setCacheLimitGb(value); save({ cacheLimitGb: value }) }}>
            <option value={4}>4 GB</option>
            <option value={6}>6 GB</option>
            <option value={8}>8 GB</option>
            <option value={10}>10 GB</option>
            <option value={12}>12 GB</option>
          </select>
        </label>
        <p className="tf-settings-note">{cache ? `当前预览缓存 ${formatBytes(cache.bytes)}，${cache.files} 个文件` : '正在读取缓存占用'}</p>
        {nearLimit && <p className="tf-settings-note">预览缓存已经接近上限。接近上限时会先清理旧的大图预览，并保留 128 和 320 常用尺寸。</p>}
        {!nearLimit && cache && <p className="tf-settings-note">预览缓存接近上限时会先清理旧的大图预览，并保留常用尺寸。</p>}
        <div className="tf-settings-actions">
          <button type="button" className="tf-header-button" onClick={async () => {
            const response = await fetch('/api/library/cache/trim', { method: 'POST' })
            const body = await response.json().catch(() => ({}))
            setNote(response.ok ? `已清理 ${body.removed || 0} 个旧预览` : '没有清理缓存')
            load()
          }}>按上限清理缓存</button>
          <button type="button" className="tf-header-button" onClick={async () => {
            const response = await fetch('/api/library/backup', { method: 'POST' })
            const body = await response.json().catch(() => ({}))
            if (body.cancelled) {
              return
            }
            setNote(response.ok ? `已备份到 ${body.file}` : '没有备份图库资料')
          }}>备份图库资料</button>
          <button type="button" className="tf-header-button" onClick={() => showShortcutHelp()}>快捷键一览</button>
        </div>
        <h3 className="tf-settings-subtitle">图库整理</h3>
        <p className="tf-settings-note">没有地点 {noPlace} 张，未命名人物 {unnamed} 张，闭眼 {closedEyes} 张。</p>
        <div className="tf-settings-actions">
          <button type="button" className="tf-header-button" onClick={() => {
            const count = fillMissingPlacesFully(entries)
            setNote(count ? `已为 ${count} 张补上地点` : '没有找到可借用的地点')
          }}>补地点</button>
          <button type="button" className="tf-header-button" onClick={() => navigate('/albums/noplace')}>查看没有地点</button>
          <button type="button" className="tf-header-button" onClick={() => navigate('/people/pending')}>去确认人物</button>
          <button type="button" className="tf-header-button" onClick={() => navigate('/albums/eyes')}>查看闭眼</button>
        </div>
        <h3 className="tf-settings-subtitle">图库来源</h3>
        <div className="tf-settings-sources">
          {(sources || []).map(source => (
            <div key={source.dir} className="tf-settings-source">
              <span title={source.dir}>{source.dir}</span>
              <button type="button" className="tf-header-button" onClick={() => removeSource(source.dir)}>去掉</button>
            </div>
          ))}
          {!(sources || []).length && <p className="tf-settings-note">还没有本机文件夹。</p>}
        </div>
        <div className="tf-settings-actions">
          <button type="button" className="tf-header-button" onClick={addSource}>添加文件夹…</button>
        </div>
        {note && <p className="tf-settings-note">{note}</p>}
      </div>
    </section>
  )
}
