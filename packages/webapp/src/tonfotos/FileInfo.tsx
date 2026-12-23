import { lazy, Suspense, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSearchStore } from '../store/search-store'
import type { Entry } from '../store/entry'
import { useEntryStore } from '../store/entry-store'
import { fileFromKey, newId, useLibraryStore } from '../library/library-store'
import { addToAlbum } from '../albums/album-actions'
import { hidePhotos, toggleRating } from '../library/photo-actions'
import { assignFace } from '../people/face-actions'
import { markOf } from '../library/faces'
import { useUiStore } from './ui-store'
import { showMenu, type MenuItem } from './Menu'
import { faceStyle } from './face-style'
import { askName } from './NameDialog'
import { CameraIcon, QuestionSticker, XCircleIcon } from './icons'
import { metroOf } from '../library/places'
import { isQuarkEntry } from '../quark/quark-library'
import { revealEntry } from '../library/reveal'

const MiniMap = lazy(() => import('./MiniMap').then(module => ({ default: module.MiniMap })))

const known = (value: unknown) => {
  const text = value == null ? '' : String(value).trim()
  if (!text || /^unknown$/i.test(text) || text === '-1' || Number(text) < 0) {
    return ''
  }
  return text
}

const pad = (value: number) => String(value).padStart(2, '0')

const dateAndTime = (value?: string) => {
  const date = value ? new Date(value) : null
  if (!date || isNaN(date.getTime())) {
    return ['', '']
  }
  return [
    `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`,
    `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  ]
}

const dms = (value: number, positive: string, negative: string) => {
  const abs = Math.abs(value)
  const degrees = Math.floor(abs)
  const minutes = Math.floor((abs - degrees) * 60)
  const seconds = ((abs - degrees) * 60 - minutes) * 60
  return `${degrees}°${pad(minutes)}'${seconds.toFixed(1).padStart(4, '0')}"${value >= 0 ? positive : negative}`
}

const middleEllipsis = (text: string, max = 34) => {
  if (text.length <= max) {
    return text
  }
  const keep = Math.floor((max - 1) / 2)
  return `${text.slice(0, keep)}…${text.slice(text.length - keep)}`
}

export const sourceDirOf = (index: string, sources: { dir: string }[]) => {
  const match = sources.find(source => source.dir.split('/').filter(Boolean).pop() === index)
  return match?.dir || index
}

const fileSize = (value?: number) => {
  if (!value) {
    return ''
  }
  if (value < 1024) {
    return `${value} B`
  }
  if (value < 1024 * 1024) {
    return `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KB`
  }
  return `${(value / 1024 / 1024).toFixed(1)} MB`
}

const exposure = (value: unknown) => {
  const number = Number(value)
  if (!number || number < 0) {
    return ''
  }
  return number >= 1 ? `${number}s` : `1/${Math.round(1 / number)}s`
}

export const writeSidecar = async (entry: Entry) => {
  const { people, faces, captions, locations } = useLibraryStore.getState()
  const file = fileFromKey(entry, useUiStore.getState().selectedKey)
  if (!file) {
    return false
  }
  const names = (entry.faces || []).map((_, index) => {
    const mark = faces.find(item => item.entryId === entry.id && item.faceIndex === index && item.status === 'confirmed')
    return people.find(person => person.id === mark?.personId)?.name
  }).filter(Boolean)
  const location = locations[entry.id]
  const response = await fetch('api/library/metadata', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      index: file.index,
      filename: file.filename,
      caption: captions[entry.id] || '',
      latitude: location?.latitude ?? entry.latitude ?? '',
      longitude: location?.longitude ?? entry.longitude ?? '',
      people: names
    })
  })
  return response.ok
}

const faceMenu = (entry: Entry, faceIndex: number): MenuItem[] => {
  const { people, update } = useLibraryStore.getState()
  const items: MenuItem[] = people.map(person => ({ label: `这是 ${person.name}`, onClick: () => assignFace(entry.id, faceIndex, person.id) }))
  if (items.length) {
    items.push('separator')
  }
  items.push({
    label: '新的人物…',
    onClick: async () => {
      const name = await askName('这个人叫什么？', '', '命名')
      if (!name) {
        return
      }
      const person = { id: newId(), name, bio: '', relations: [] }
      update(data => ({ ...data, people: [...data.people, person] }))
      assignFace(entry.id, faceIndex, person.id)
    }
  })
  items.push({ label: '不是任何人', onClick: () => assignFace(entry.id, faceIndex, '') })
  return items
}

const albumMenu = (entry: Entry): MenuItem[] => {
  const { albums, update } = useLibraryStore.getState()
  const items: MenuItem[] = albums
    .filter(album => !album.entryIds.includes(entry.id))
    .map(album => ({ label: album.name, onClick: () => addToAlbum(album.id, entry.id) }))
  if (items.length) {
    items.push('separator')
  }
  items.push({
    label: '新建相册…',
    onClick: async () => {
      const name = await askName('新相册名称', '', '创建')
      if (!name) {
        return
      }
      update(data => ({ ...data, albums: [...data.albums, { id: newId(), name, entryIds: [entry.id] }] }))
    }
  })
  return items
}

export const FileInfo = ({ entryId }: { entryId?: string | null }) => {
  const navigate = useNavigate()
  const search = useSearchStore(state => state.search)
  const setInfoOpen = useUiStore(state => state.setInfoOpen)
  const selectedId = useUiStore(state => state.selectedId)
  const selectedKey = useUiStore(state => state.selectedKey)
  const id = entryId ?? selectedId
  const entry = useEntryStore(state => id ? state.id2Entries[id] : undefined)
  const people = useLibraryStore(state => state.people)
  const faces = useLibraryStore(state => state.faces)
  const albums = useLibraryStore(state => state.albums)
  const captions = useLibraryStore(state => state.captions)
  const locations = useLibraryStore(state => state.locations)
  const userTags = useLibraryStore(state => state.tags)
  const rotations = useLibraryStore(state => state.rotations)
  const sources = useLibraryStore(state => state.status.sources)
  const update = useLibraryStore(state => state.update)
  const [editing, setEditing] = useState<'caption' | 'location' | 'date' | null>(null)
  const [draft, setDraft] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    setEditing(null)
    setMessage('')
  }, [id])

  const title = (
    <div className="tf-info-title">
      <span>文件信息</span>
      <button type="button" title="关闭" onClick={() => setInfoOpen(false)}><XCircleIcon size={13} /></button>
    </div>
  )

  if (!entry) {
    return (
      <aside className="tf-info">
        {title}
        <div className="tf-no-border"><p>未选择文件。</p></div>
      </aside>
    )
  }

  const file = fileFromKey(entry, selectedKey)
  const filename = file?.filename || ''
  const name = filename.split('/').pop() || ''
  const dir = filename.split('/').slice(0, -1).join('/')
  const fullDir = isQuarkEntry(entry) ? `夸克网盘/${dir ? `${dir}/` : ''}` : `${sourceDirOf(file?.index || '', sources)}/${dir ? `${dir}/` : ''}`
  const [takenDate, takenTime] = dateAndTime(entry.date)
  const [updatedDate, updatedTime] = dateAndTime(entry.updated)
  const caption = captions[entry.id] || ''
  const saved = locations[entry.id]
  const latitude = saved?.latitude ?? entry.latitude
  const longitude = saved?.longitude ?? entry.longitude
  const hasGeo = !!latitude && !!longitude
  const place = [metroOf(entry), entry['city'], entry['state'], entry['country']].filter(Boolean).filter((item, index, list) => list.indexOf(item) === index)
  const camera = [known(entry['make']), known(entry['model'])].filter(Boolean).join(' ')
  const lens = known(entry['lens'])
  const settings = [
    known(entry['iso']) && `ISO ${known(entry['iso'])}`,
    known(entry['focalLength']) && `${Number(entry['focalLength']).toFixed(2).replace(/\.?0+$/, '')} mm`,
    entry['exposureValue'] != null && known(entry['exposureValue']) !== '' && `${entry['exposureValue']} ev`,
    known(entry['aperture']) && `f/${known(entry['aperture'])}`,
    exposure(entry['exposureTime'])
  ].filter(Boolean) as string[]
  const entryAlbums = albums.filter(album => album.entryIds.includes(entry.id))
  const tags: string[] = Array.from(new Set([...(entry.tags || []), ...((userTags || {})[entry.id] || [])])).filter((tag: string) => !tag.startsWith('_'))
  const orientationLabel = (value: unknown) => {
    const labels: Record<number, string> = {
      1: '正常',
      2: '左右翻转',
      3: '旋转 180°',
      4: '上下翻转',
      5: '左转后翻转',
      6: '右转 90°',
      7: '右转后翻转',
      8: '左转 90°'
    }
    return labels[Number(value)] || known(value)
  }
  const typeLabel = entry.type === 'video' ? '视频' : '照片'
  const metadata = [
    ['宽度', entry.width],
    ['高度', entry.height],
    ['品牌', known(entry['make'])],
    ['型号', known(entry['model'])],
    ['方向', orientationLabel(entry['orientation'])],
    ['拍摄时间', takenDate ? `${takenDate} ${takenTime}` : ''],
    ['时长', entry['duration'] ? `${Math.round(entry['duration'])} 秒` : ''],
    ['类型', typeLabel]
  ].filter(([, value]) => value !== undefined && value !== null && value !== '')

  const saveCaption = () => {
    update(data => ({ ...data, captions: { ...data.captions, [entry.id]: draft.trim() } }))
    setEditing(null)
  }

  const saveLocation = () => {
    const [lat, lng] = draft.split(/[,，\s]+/).map(Number)
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      update(data => ({ ...data, locations: { ...data.locations, [entry.id]: { latitude: lat, longitude: lng } } }))
    }
    setEditing(null)
  }

  return (
    <aside className="tf-info">
      {title}
      <div>
        <div className="tf-filename" title={name}>{middleEllipsis(name, 30)}</div>
        <div className="tf-dates">
          <span>拍摄：</span>
          {editing === 'date'
            ? <input autoFocus className="tf-edit" type="datetime-local" value={draft} onChange={event => setDraft(event.target.value)} onBlur={() => {
              const next = new Date(draft)
              if (!Number.isNaN(next.getTime())) {
                update(data => ({ ...data, dates: { ...data.dates, [entry.id]: next.toISOString() } }))
              }
              setEditing(null)
            }} />
            : <><span className="tf-text-right" title="双击修改拍摄时间" onDoubleClick={() => {
              const date = entry.date ? new Date(entry.date) : new Date()
              const pad = (value: number) => String(value).padStart(2, '0')
              setDraft(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`)
              setEditing('date')
            }}>{takenDate}</span><span className="tf-text-right">{takenTime}</span></>}
          {updatedDate && <><span>修改：</span><span className="tf-text-right">{updatedDate}</span><span className="tf-text-right">{updatedTime}</span></>}
        </div>
      </div>
      <div><p title={fullDir}>{middleEllipsis(fullDir, 36)}</p></div>
      <div className="tf-stars">
        {[1, 2, 3, 4, 5].map(value => (
          <button type="button" key={value} className="tf-star" data-on={(entry.rating || 0) >= value ? '' : undefined} onClick={() => toggleRating(entry.id, value)}>★</button>
        ))}
        <button type="button" className="tf-link-btn" onClick={() => hidePhotos([entry.id])}>隐藏这张</button>
      </div>
      <div className="tf-tags">
        {entryAlbums.map(album => <span key={album.id} className="tf-tag tf-tag-album" onClick={() => navigate(`/albums/${album.id}`)}>{album.name}</span>)}
        {tags.map(tag => <span key={tag} className="tf-tag tf-tag-xmp" onClick={() => navigate(`/search/${encodeURIComponent(tag)}`)} onContextMenu={event => {
          event.preventDefault()
          if (!(userTags[entry.id] || []).includes(tag)) {
            return
          }
          showMenu(event, [{ label: `去掉标签「${tag}」`, onClick: () => update(data => ({ ...data, tags: { ...data.tags, [entry.id]: (data.tags[entry.id] || []).filter(item => item !== tag) } })) }])
        }}>{tag}</span>)}
        <span className="tf-tag tf-tag-add" onClick={event => showMenu(event, albumMenu(entry))}>+ 相册</span>
        <span className="tf-tag tf-tag-add" onClick={async () => {
          const name = await askName('标签', '', '添加')
          if (!name) {
            return
          }
          update(data => ({ ...data, tags: { ...data.tags, [entry.id]: Array.from(new Set([...(data.tags[entry.id] || []), name])) } }))
        }}>+ 标签</span>
      </div>
      {!!entry.ocr && (
        <div>
          <p className="tf-caption" title={entry.ocr}>{entry.ocr}</p>
        </div>
      )}
      <div>
        <p>
          <button type="button" className="tf-link-btn" onClick={() => { search({ type: 'similar', value: entry.id }); navigate('/events') }}>找相似照片</button>
          {!isQuarkEntry(entry) && <>{' · '}<button type="button" className="tf-link-btn" onClick={() => revealEntry(entry)}>在访达中显示</button></>}
          {' · '}
          <button type="button" className="tf-link-btn" onClick={() => update(data => ({ ...data, rotations: { ...data.rotations, [entry.id]: ((rotations[entry.id] || 0) + 270) % 360 } }))}>左转</button>
          {' · '}
          <button type="button" className="tf-link-btn" onClick={() => update(data => ({ ...data, rotations: { ...data.rotations, [entry.id]: ((rotations[entry.id] || 0) + 90) % 360 } }))}>右转</button>
        </p>
      </div>
      <div>
        {editing === 'caption'
          ? <input autoFocus className="tf-edit" value={draft} placeholder="标题" onChange={event => setDraft(event.target.value)} onBlur={saveCaption} onKeyDown={event => { if (event.key === 'Enter') saveCaption(); if (event.key === 'Escape') setEditing(null) }} />
          : <p className="tf-caption" onDoubleClick={() => { setDraft(caption); setEditing('caption') }} title="双击编辑标题">{caption || <span style={{ opacity: .35, fontWeight: 400 }}>双击添加标题</span>}</p>}
      </div>
      {!!entry.faces?.length && (
        <div className="tf-faces">
          {entry.faces.map((face, index) => {
            const mark = markOf(faces, entry.id, index)
            const person = mark?.status === 'confirmed' ? people.find(item => item.id === mark.personId) : null
            return (
              <div key={index} className="tf-face" title={person?.name || '未知的人'} style={faceStyle(entry, face, 64)} onClick={event => showMenu(event, faceMenu(entry, index))} onContextMenu={event => showMenu(event, faceMenu(entry, index))}>
                {!person && <QuestionSticker className="tf-face-q" />}
              </div>
            )
          })}
        </div>
      )}
      <div>
        {hasGeo && (
          <>
            <p className="tf-location">{place.length ? place.join(', ') : '位置'}</p>
            <p className="tf-sparse"><span>{dms(latitude!, 'N', 'S')}, {dms(longitude!, 'E', 'W')}</span><span>{entry['altitude'] ? `${Math.round(entry['altitude'])}m` : ''}</span></p>
            <div className="tf-minimap">
              <Suspense fallback={<div className="tf-minimap-map" />}>
                <MiniMap id={entry.id} latitude={latitude!} longitude={longitude!} />
              </Suspense>
            </div>
          </>
        )}
        {editing === 'location'
          ? <input autoFocus className="tf-edit" value={draft} placeholder="纬度, 经度" onChange={event => setDraft(event.target.value)} onBlur={saveLocation} onKeyDown={event => { if (event.key === 'Enter') saveLocation(); if (event.key === 'Escape') setEditing(null) }} />
          : <p><button type="button" className="tf-link-btn" onClick={() => { setDraft(hasGeo ? `${latitude}, ${longitude}` : ''); setEditing('location') }}>{hasGeo ? '修改位置' : '设置位置'}</button></p>}
      </div>
      <div>
        <p className="tf-sparse">
          <span>{entry.width && entry.height ? `${entry.width}x${entry.height}` : ''}</span>
          <span>{fileSize(file?.size)}</span>
        </p>
        {(camera || lens || settings.length > 0) && (
          <div className="tf-camera">
            {camera && <div><CameraIcon size={12} /><span>{camera}</span></div>}
            {lens && <div><span>◎</span><span>{lens}</span></div>}
            {settings.length > 0 && <p className="tf-settings">{settings.map(item => <span key={item}>{item}</span>)}</p>}
          </div>
        )}
      </div>
      <div>
        <div className="tf-meta-title">附加元数据</div>
        <div className="tf-meta">
          {metadata.flatMap(([label, value]) => [<span key={`${label}-k`}>{label}</span>, <span key={`${label}-v`}>{String(value)}</span>])}
        </div>
      </div>
      {!isQuarkEntry(entry) && (
        <div className="tf-no-border">
          <p>
            <button type="button" className="tf-link-btn" onClick={async () => setMessage(await writeSidecar(entry) ? '已写入 XMP 旁注文件' : '写入失败')}>把标题、人物和位置写入 XMP</button>
          </p>
          {message && <p>{message}</p>}
        </div>
      )}
    </aside>
  )
}
