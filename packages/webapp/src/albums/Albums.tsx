import { useEffect, useMemo } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useEntryStore } from '../store/entry-store'
import { newId, useLibraryStore } from '../library/library-store'
import { Reel, type ReelGroup } from '../tonfotos/Reel'
import { showMenu } from '../tonfotos/Menu'
import { DuplicateControls, useDuplicateGroups } from '../duplicates/Duplicates'
import { CameraIcon, ClockIcon, CopyIcon, CropIcon, HeartIcon, MapPinIcon, PlusCircleIcon, TagIcon, ThreeDotsVerticalIcon, TrashIcon, UserIcon, VideoIcon } from '../tonfotos/icons'
import { detectTrips, groupTripsByCity, shortTripRange, type Trip } from '../library/trips'
import { askName } from '../tonfotos/NameDialog'
import { isScreenshot } from '../library/screenshots'
import { unnamedFaceEntries } from '../library/person-entries'
import { playSlideshow } from '../library/slideshow'
import { purgeTrashItem, restoreTrashItem } from '../library/trash'
import { fillMissingPlacesFully } from '../library/fill-place'
import { cameraKey, cameraOf, decodeAlbumKey, hasDate, isRawOrHeic, tagKey } from '../library/file-kinds'
import { entriesMatchingQuery } from '../library/query-match'
import { enqueueQuality, isBlurry, isClosedEyes, useQualityStore } from '../library/quality-store'
import { unhidePhoto } from '../library/photo-actions'
import { coverOf, StoragePanel, TripBoard } from './album-panels'

const RECENT_LIMIT = 200

const cityKey = (city: string) => `place-${city}`

export const Albums = () => {
  const { id } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const duplicatesMode = location.pathname.startsWith('/duplicates')
  const albums = useLibraryStore(state => state.albums)
  const smartAlbums = useLibraryStore(state => state.smartAlbums)
  const favorites = useLibraryStore(state => state.favorites)
  const faces = useLibraryStore(state => state.faces)
  const people = useLibraryStore(state => state.people)
  const trash = useLibraryStore(state => state.trash)
  const hiddenPhotos = useLibraryStore(state => state.hiddenPhotos)
  const sourceEntries = useEntryStore(state => state.sourceEntries)
  const quality = useQualityStore()
  const update = useLibraryStore(state => state.update)
  const entries = useEntryStore(state => state.allEntries)
  const id2Entries = useEntryStore(state => state.id2Entries)
  const duplicates = useDuplicateGroups(duplicatesMode)
  const selected = duplicatesMode ? 'duplicates' : id || 'recent'
  const showCityPhotos = new URLSearchParams(location.search).get('photos') === '1'
  const trips = useMemo(() => detectTrips(entries), [entries])
  const cities = useMemo(() => groupTripsByCity(trips), [trips])
  const selectedTrip = trips.find(trip => trip.id === selected)
  const viewingCity = selected.startsWith('place-')
  const selectedCity = viewingCity ? selected.slice(6) : (selectedTrip?.city || '')
  const cityTrips = selectedCity ? (cities.find(item => item.city === selectedCity)?.trips || []) : []

  useEffect(() => {
    if (selected === 'blur' || selected === 'eyes') {
      enqueueQuality(entries, selected === 'eyes')
    }
  }, [selected, entries])

  const createAlbum = async () => {
    const name = await askName('新相册名称', '', '创建')
    if (!name) {
      return
    }
    const album = { id: newId(), name, entryIds: [] }
    update(data => ({ ...data, albums: [...data.albums, album] }))
    navigate(`/albums/${album.id}`)
  }

  const createSmartAlbum = async () => {
    const name = await askName('智能相册名称', '', '下一步')
    if (!name) {
      return
    }
    const query = await askName('符合这些条件的照片会自动进来', '', '创建')
    if (!query) {
      return
    }
    const album = { id: newId(), name, query }
    update(data => ({ ...data, smartAlbums: [...(data.smartAlbums || []), album] }))
    navigate(`/albums/smart-${album.id}`)
  }

  const renameAlbum = async (albumId: string, current: string) => {
    const name = await askName('相册名称', current, '保存')
    if (name) {
      update(data => ({ ...data, albums: data.albums.map(album => album.id === albumId ? { ...album, name } : album) }))
    }
  }

  const deleteAlbum = (albumId: string, name: string) => {
    if (window.confirm(`删除相册「${name}」？\n照片本身不会被删除。`)) {
      update(data => ({ ...data, albums: data.albums.filter(album => album.id !== albumId) }))
    }
  }

  const removeFromAlbum = (albumId: string, entryId: string) => {
    update(data => ({ ...data, albums: data.albums.map(album => album.id === albumId ? { ...album, entryIds: album.entryIds.filter(item => item !== entryId) } : album) }))
  }

  const addFavoritesTo = (albumId: string) => {
    update(data => ({ ...data, albums: data.albums.map(album => album.id === albumId ? { ...album, entryIds: Array.from(new Set([...album.entryIds, ...data.favorites])) } : album) }))
  }

  const saveTrip = (tripId: string) => {
    const trip = trips.find(item => item.id === tripId)
    if (!trip) {
      return
    }
    const album = { id: newId(), name: trip.name, entryIds: trip.entries.map(entry => entry.id) }
    update(data => ({ ...data, albums: [...data.albums, album] }))
    navigate(`/albums/${album.id}`)
  }

  const tripGroup = (trip: Trip): ReelGroup => ({
    id: trip.id,
    title: trip.city,
    subtitle: shortTripRange(trip.start, trip.end),
    count: trip.entries.length,
    extra: <button type="button" className="tf-header-button" onClick={() => saveTrip(trip.id)}>保存为相册</button>,
    items: trip.entries.map(entry => ({ key: `${trip.id}-${entry.id}`, entry }))
  })

  const groups: ReelGroup[] = useMemo(() => {
    const recent = [...entries]
      .filter(entry => entry.date && !isScreenshot(entry))
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .slice(0, RECENT_LIMIT)
    const favoriteEntries = favorites.map(item => id2Entries[item]).filter(Boolean)
    const screenshots = entries.filter(isScreenshot)
    const videos = entries.filter(entry => entry.type === 'video')
    const noPlace = entries.filter(entry => !entry.latitude && !entry.longitude && !entry['city'])
    const noDate = entries.filter(entry => !hasDate(entry))
    const raw = entries.filter(isRawOrHeic)
    const unnamed = unnamedFaceEntries(entries, faces)
    const selectedTag = decodeAlbumKey(selected, 'tag:')
    const selectedCamera = decodeAlbumKey(selected, 'camera:')
    const selectedSmart = selected.startsWith('smart-') ? (smartAlbums || []).find(album => album.id === selected.slice(6)) : undefined
    const blurry = entries.filter(entry => entry.type !== 'video' && isBlurry(entry.id))
    const closed = entries.filter(entry => isClosedEyes(entry.id))
    const smart = (id: string, title: string, photos: typeof entries) => ({
      id,
      title,
      count: photos.length,
      extra: <button type="button" className="tf-header-button" onClick={() => playSlideshow(navigate, location.pathname, location.search, photos)}>幻灯片</button>,
      items: photos.map(entry => ({ key: `${id}-${entry.id}`, entry }))
    })
    return [
      { id: 'recent', title: '最近', count: recent.length, extra: <button type="button" className="tf-header-button" onClick={() => playSlideshow(navigate, location.pathname, location.search, recent)}>幻灯片</button>, items: recent.map(entry => ({ key: `recent-${entry.id}`, entry })) },
      { id: 'favorites', title: '收藏', count: favoriteEntries.length, extra: <button type="button" className="tf-header-button" onClick={() => playSlideshow(navigate, location.pathname, location.search, favoriteEntries)}>幻灯片</button>, items: favoriteEntries.map(entry => ({ key: `fav-${entry.id}`, entry })) },
      smart('stars', '五星', entries.filter(entry => (entry.rating || 0) >= 5)),
      { id: 'hidden', title: '已隐藏', count: (hiddenPhotos || []).length, items: (hiddenPhotos || []).map(id => sourceEntries[id]).filter(Boolean).map(entry => ({ key: `hidden-${entry.id}`, entry, menu: [{ label: '取消隐藏', onClick: () => unhidePhoto(entry.id) }] })) },
      { id: 'screenshots', title: '截图', count: screenshots.length, extra: <button type="button" className="tf-header-button" onClick={() => playSlideshow(navigate, location.pathname, location.search, screenshots)}>幻灯片</button>, items: screenshots.map(entry => ({ key: `screenshots-${entry.id}`, entry, label: entry.ocr || undefined })) },
      smart('videos', '视频', videos),
      { id: 'noplace', title: '没有地点', count: noPlace.length, extra: <><button type="button" className="tf-header-button" onClick={() => { const count = fillMissingPlacesFully(entries); window.alert(count ? `已为 ${count} 张补上地点` : '没有找到可借用的地点') }}>补地点</button><button type="button" className="tf-header-button" onClick={() => playSlideshow(navigate, location.pathname, location.search, noPlace)}>幻灯片</button></>, items: noPlace.map(entry => ({ key: `noplace-${entry.id}`, entry })) },
      smart('unnamed', '未命名人物', unnamed),
      smart('nodate', '没有日期', noDate),
      smart('raw', 'RAW / HEIC', raw),
      { id: 'blur', title: '模糊', subtitle: quality.done < quality.total ? `正在检查 ${quality.done} / ${quality.total}` : undefined, count: blurry.length, extra: <button type="button" className="tf-header-button" onClick={() => playSlideshow(navigate, location.pathname, location.search, blurry)}>幻灯片</button>, items: blurry.map(entry => ({ key: `blur-${entry.id}`, entry })) },
      { id: 'eyes', title: '闭眼', subtitle: quality.done < quality.total ? `正在检查 ${quality.done} / ${quality.total}` : undefined, count: closed.length, extra: <button type="button" className="tf-header-button" onClick={() => playSlideshow(navigate, location.pathname, location.search, closed)}>幻灯片</button>, items: closed.map(entry => ({ key: `eyes-${entry.id}`, entry })) },
      ...(selectedTag ? [smart(`tag:${encodeURIComponent(selectedTag)}`, selectedTag, entries.filter(entry => (entry.tags || []).includes(selectedTag)))] : []),
      ...(selectedCamera ? [smart(`camera:${encodeURIComponent(selectedCamera)}`, selectedCamera, entries.filter(entry => cameraOf(entry) === selectedCamera))] : []),
      ...(selectedSmart ? [{
        ...smart(`smart-${selectedSmart.id}`, selectedSmart.name, entriesMatchingQuery(entries, selectedSmart.query, people, faces)),
        extra: <>
          <button type="button" className="tf-header-button" onClick={() => playSlideshow(navigate, location.pathname, location.search, entriesMatchingQuery(entries, selectedSmart.query, people, faces))}>幻灯片</button>
          <button type="button" className="tf-header-button" onClick={() => {
            if (window.confirm(`删除智能相册「${selectedSmart.name}」？`)) {
              update(data => ({ ...data, smartAlbums: (data.smartAlbums || []).filter(album => album.id !== selectedSmart.id) }))
              navigate('/albums')
            }
          }}>删除</button>
        </>
      }] : []),
      ...trips.map(tripGroup),
      ...albums.map(album => {
        const photos = album.entryIds.map(item => id2Entries[item]).filter(Boolean)
        return {
          id: album.id,
          title: album.name,
          lead: (
            <button type="button" className="tf-group-menu" onClick={event => showMenu(event, [
              { label: '重命名…', onClick: () => renameAlbum(album.id, album.name) },
              { label: '把收藏加入此相册', onClick: () => addFavoritesTo(album.id) },
              'separator',
              { label: '删除相册', onClick: () => deleteAlbum(album.id, album.name) }
            ])}><ThreeDotsVerticalIcon /></button>
          ),
          count: photos.length,
          extra: <button type="button" className="tf-header-button" onClick={() => playSlideshow(navigate, location.pathname, location.search, photos, photos.map(entry => `${album.id}-${entry.id}`))}>幻灯片</button>,
          items: photos.map(entry => ({
            key: `${album.id}-${entry.id}`,
            entry,
            menu: [{ label: `从「${album.name}」移出`, onClick: () => removeFromAlbum(album.id, entry.id) }]
          }))
        }
      })
    ]
  }, [entries, favorites, albums, smartAlbums, id2Entries, trips, faces, people, selected, quality.revision, navigate, location.pathname, location.search, hiddenPhotos, sourceEntries, update])

  const pick = (key: string) => navigate(key === 'duplicates' ? '/duplicates' : `/albums/${key}`)
  const sameAlbum = (left: string, right: string) => {
    try {
      return decodeURIComponent(left) === decodeURIComponent(right)
    } catch {
      return left === right
    }
  }

  const shown = groups.filter(group => sameAlbum(group.id, selected))
  const tripPhotos = selected === 'trips'
    ? trips.flatMap(trip => trip.entries)
    : cityTrips.flatMap(trip => trip.entries)

  const item = (key: string, icon: React.ReactNode, label: string, count?: number) => {
    const active = sameAlbum(selected, key) || (key.startsWith('place-') && selectedCity === key.slice(6) && selected !== 'trips')
    return (
      <label key={key} className="tf-nav-item" data-selected={active ? '' : undefined} onMouseDown={() => pick(key)}>
        {icon}<span>{label}</span>
        {count != null && <em className="tf-nav-count">{count}</em>}
      </label>
    )
  }

  const counts = useMemo(() => ({
    recent: Math.min(RECENT_LIMIT, entries.filter(entry => entry.date && !isScreenshot(entry)).length),
    favorites: favorites.length,
    screenshots: entries.filter(isScreenshot).length,
    videos: entries.filter(entry => entry.type === 'video').length,
    noplace: entries.filter(entry => !entry.latitude && !entry.longitude && !entry['city']).length,
    unnamed: unnamedFaceEntries(entries, faces).length,
    nodate: entries.filter(entry => !hasDate(entry)).length,
    raw: entries.filter(isRawOrHeic).length,
    blur: entries.filter(entry => entry.type !== 'video' && isBlurry(entry.id)).length,
    eyes: entries.filter(entry => isClosedEyes(entry.id)).length,
    trash: (trash || []).length,
    stars: entries.filter(entry => (entry.rating || 0) >= 5).length,
    hidden: (hiddenPhotos || []).length
  }), [entries, favorites, faces, trash, quality.revision, hiddenPhotos])

  return (
    <>
      <nav className="tf-nav" tabIndex={0}>
        <div className="tf-nav-header">
          <h3>相册</h3>
          <button type="button" className="tf-nav-option" data-always title="新建相册" onClick={createAlbum}><PlusCircleIcon /></button>
        </div>
        {item('recent', <ClockIcon className="tf-nav-icon" />, '最近', counts.recent)}
        {item('favorites', <HeartIcon className="tf-nav-icon" />, '收藏', counts.favorites)}
        {item('stars', <HeartIcon className="tf-nav-icon" />, '五星', counts.stars)}
        {item('hidden', <CropIcon className="tf-nav-icon" />, '已隐藏', counts.hidden)}
        {item('duplicates', <CopyIcon className="tf-nav-icon" />, '重复')}
        <div className="tf-nav-section">分类</div>
        {item('screenshots', <CropIcon className="tf-nav-icon" />, '截图', counts.screenshots)}
        {item('videos', <VideoIcon className="tf-nav-icon" />, '视频', counts.videos)}
        {item('noplace', <MapPinIcon className="tf-nav-icon" />, '没有地点', counts.noplace)}
        {item('nodate', <ClockIcon className="tf-nav-icon" />, '没有日期', counts.nodate)}
        {item('unnamed', <UserIcon className="tf-nav-icon" />, '未命名人物', counts.unnamed)}
        {item('raw', <CopyIcon className="tf-nav-icon" />, 'RAW / HEIC', counts.raw)}
        {item('blur', <CropIcon className="tf-nav-icon" />, '模糊', counts.blur)}
        {item('eyes', <UserIcon className="tf-nav-icon" />, '闭眼', counts.eyes)}
        {item('tags', <TagIcon className="tf-nav-icon" />, '标签')}
        {item('cameras', <CameraIcon className="tf-nav-icon" />, '相机')}
        {item('trash', <TrashIcon className="tf-nav-icon" />, '回收站', counts.trash)}
        {item('storage', <CopyIcon className="tf-nav-icon" />, '存储')}
        {!!cities.length && !duplicatesMode && (
          <>
            <div className="tf-nav-section">旅行</div>
            {item('trips', <MapPinIcon className="tf-nav-icon" />, '全部旅行', trips.length)}
          </>
        )}
        {!duplicatesMode && (
          <>
            <div className="tf-nav-header">
              <h3>智能相册</h3>
              <button type="button" className="tf-nav-option" data-always title="新建智能相册" onClick={createSmartAlbum}><PlusCircleIcon /></button>
            </div>
            {(smartAlbums || []).length
              ? (smartAlbums || []).map(album => item(`smart-${album.id}`, <TagIcon className="tf-nav-icon" />, album.name, entriesMatchingQuery(entries, album.query, people, faces).length))
              : <div className="tf-nav-empty">按搜索条件自动收照片</div>}
          </>
        )}
        {!duplicatesMode && <div className="tf-nav-section">我的相册</div>}
        {!duplicatesMode && (albums.length
          ? albums.map(album => item(album.id, <TagIcon className="tf-nav-icon" />, album.name, album.entryIds.length))
          : <div className="tf-nav-empty">还没有相册</div>)}
      </nav>
      <section className="tf-section">
        {duplicatesMode && (
          <DuplicateControls
            hammingMax={duplicates.hammingMax}
            cosinePercent={duplicates.cosinePercent}
            onHamming={duplicates.changeHamming}
            onCosine={duplicates.changeCosine}
            note={duplicates.progress.note}
          />
        )}
        {selected === 'trash' ? (
          <div className="tf-trash">
            <div className="tf-dup-note" style={{ padding: '8px 16px' }}>{(trash || []).length ? `${trash.length} 件在回收站` : '回收站是空的'}</div>
            {(trash || []).map(item => (
              <div key={item.id} className="tf-trash-row">
                <div>
                  <strong>{item.name}</strong>
                  <small>{item.kind === 'photos' ? '已交给「照片」最近删除' : item.kind === 'quark' ? '清空后才会从夸克删除' : '本地文件，可以恢复'}</small>
                </div>
                <button type="button" className="tf-header-button" onClick={() => restoreTrashItem(item)}>恢复</button>
                <button type="button" className="tf-header-button" onClick={() => { if (window.confirm(`彻底删除「${item.name}」？`)) purgeTrashItem(item) }}>彻底删除</button>
              </div>
            ))}
          </div>
        ) : selected === 'storage' ? (
          <StoragePanel />
        ) : selected === 'tags' ? (
          <TripBoard
            title="标签"
            note="点一个标签，查看带这个标签的照片"
            cards={Array.from(new Set(entries.flatMap(entry => (entry.tags || []).filter(tag => tag && !tag.startsWith('_'))))).sort((a, b) => a.localeCompare(b, 'zh')).map(tag => {
              const photos = entries.filter(entry => (entry.tags || []).includes(tag))
              return { key: tag, title: tag, meta: `${photos.length} 张`, cover: coverOf(photos), onClick: () => pick(tagKey(tag)) }
            })}
          />
        ) : selected === 'cameras' ? (
          <TripBoard
            title="相机"
            note="按拍摄设备查看照片"
            cards={Array.from(new Set(entries.map(cameraOf).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'zh')).map(name => {
              const photos = entries.filter(entry => cameraOf(entry) === name)
              return { key: name, title: name, meta: `${photos.length} 张`, cover: coverOf(photos), onClick: () => pick(cameraKey(name)) }
            })}
          />
        ) : selected === 'trips' ? (
          <TripBoard
            title="旅行"
            note={`${cities.length} 座城市，${trips.length} 段行程`}
            cards={cities.map(city => ({
              key: city.city,
              title: city.city,
              meta: `${city.trips.length} 段 · ${city.photos} 张`,
              cover: coverOf(city.latest.entries),
              onClick: () => pick(cityKey(city.city))
            }))}
          />
        ) : viewingCity && !showCityPhotos ? (
          <TripBoard
            title={selectedCity}
            note={`${cityTrips.length} 段行程，${tripPhotos.length} 张`}
            cards={cityTrips.map(trip => ({
              key: trip.id,
              title: shortTripRange(trip.start, trip.end),
              meta: `${trip.start.slice(0, 4)}年 · ${trip.entries.length} 张`,
              cover: coverOf(trip.entries),
              onClick: () => pick(trip.id)
            }))}
            onOpen={() => navigate(`/albums/${cityKey(selectedCity)}?photos=1`)}
          />
        ) : duplicatesMode
          ? <Reel key="duplicates" mode="albums" groups={duplicates.groups} empty={<div className="tf-banner"><CopyIcon size={80} /><h1>{duplicates.progress.done < duplicates.progress.total ? '正在找出相似的照片' : '没有重复的照片'}</h1><h4>{duplicates.progress.done < duplicates.progress.total ? duplicates.progress.note : '没有发现完全相同、同一张图、连拍或换角度的照片'}</h4></div>} />
          : viewingCity && showCityPhotos
            ? <Reel key={`${selected}-photos`} mode="albums" groups={cityTrips.map(tripGroup)} />
            : <Reel key={selected} mode="albums" groups={shown.length ? shown : groups.slice(0, 1)} />}
      </section>
    </>
  )
}

export { addToAlbum, toggleFavorite } from './album-actions'
