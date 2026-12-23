import * as React from "react"
import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { MapContainer, Marker, TileLayer, ZoomControl, useMap } from 'react-leaflet'

import { useEntryStore } from "../store/entry-store";
import type { Entry } from '../store/entry'
import { previewUrlForEntry } from '../utils/preview'
import { useUiStore } from '../tonfotos/ui-store'
import { countryLabel, metroOf, placeCountryOf } from '../library/places'
import { localDate } from '../utils/local-date'
import { withoutScreenshots } from '../library/screenshots'
import { fillMissingPlacesFully } from '../library/fill-place'

const CELL = 112
const CITY_ZOOM = 9

type Cluster = { entries: Entry[], lat: number, lng: number, label?: string }

type Place = {
  id: string
  country: string
  city: string
  entries: Entry[]
}

const placeIdOf = (entry: Entry) => {
  const city = metroOf(entry)
  const country = placeCountryOf(entry)
  if (!country && !city) {
    return 'unknown'
  }
  return `${countryLabel(country) || country || '其他'}|${city || country}`
}

const placeLabel = (place: Place) => {
  if (place.id === 'unknown') {
    return '未标注地点'
  }
  return place.city || countryLabel(place.country)
}

const coverOf = (entries: Entry[]) => {
  return [...entries].sort((a, b) => (a.date < b.date ? 1 : -1))[0]
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

const focusEntries = (entries: Entry[]) => {
  if (entries.length < 8) {
    return entries
  }
  const lat0 = median(entries.map(entry => entry.latitude))
  const lng0 = median(entries.map(entry => entry.longitude))
  const focused = entries.filter(entry => Math.abs(entry.latitude - lat0) < 12 && Math.abs(entry.longitude - lng0) < 18)
  return focused.length >= entries.length * 0.5 ? focused : entries
}

const MapReady = () => {
  const map = useMap()
  useEffect(() => {
    const ready = () => map.invalidateSize()
    map.whenReady(ready)
    const timer = window.setTimeout(ready, 250)
    window.addEventListener('resize', ready)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', ready)
    }
  }, [map])
  return null
}

const PhotoMarkers = ({ entries }: { entries: Entry[] }) => {
  const map = useMap()
  const navigate = useNavigate()
  const location = useLocation()
  const select = useUiStore(state => state.select)
  const [view, setView] = useState(0)

  useEffect(() => {
    const refresh = () => setView(value => value + 1)
    map.on('zoomend moveend resize', refresh)
    map.whenReady(refresh)
    return () => { map.off('zoomend moveend resize', refresh) }
  }, [map])

  useEffect(() => {
    if (!entries.length) {
      return
    }
    map.invalidateSize()
    const focused = focusEntries(entries)
    const points = focused.length > 240
      ? [...new globalThis.Map(focused.map(entry => {
        const label = metroOf(entry) || countryLabel(placeCountryOf(entry)) || `${entry.latitude.toFixed(1)},${entry.longitude.toFixed(1)}`
        return [label, [entry.latitude, entry.longitude] as [number, number]]
      })).values()]
      : focused.map(entry => [entry.latitude, entry.longitude] as [number, number])
    map.fitBounds(L.latLngBounds(points), { paddingTopLeft: [250, 48], paddingBottomRight: [56, 48], maxZoom: 13 })
  }, [entries, map])

  const clusters = useMemo(() => {
    const zoom = (map as any)._loaded ? map.getZoom() : undefined
    if (zoom === undefined) {
      return []
    }
    const cells = new globalThis.Map<string, Cluster>()
    const byCity = zoom < CITY_ZOOM
    entries.forEach(entry => {
      const city = metroOf(entry) || countryLabel(placeCountryOf(entry)) || ''
      const point = map.project([entry.latitude, entry.longitude], zoom)
      const key = byCity && city ? `city:${city}` : `${Math.floor(point.x / CELL)}:${Math.floor(point.y / CELL)}`
      const cluster = cells.get(key)
      if (cluster) {
        cluster.entries.push(entry)
      } else {
        cells.set(key, { entries: [entry], lat: entry.latitude, lng: entry.longitude, label: byCity ? city : undefined })
      }
    })
    const grouped = [...cells.values()].map(cluster => {
      if (cluster.entries.length < 2) {
        return cluster
      }
      const lat = median(cluster.entries.map(entry => entry.latitude))
      const lng = median(cluster.entries.map(entry => entry.longitude))
      return { ...cluster, lat, lng }
    })
    if (!byCity) {
      return grouped
    }
    const merged = new globalThis.Map<string, Cluster>()
    grouped.forEach(cluster => {
      const point = map.project([cluster.lat, cluster.lng], zoom)
      const key = `${Math.floor(point.x / CELL)}:${Math.floor(point.y / CELL)}`
      const current = merged.get(key)
      if (current) {
        const keepLabel = current.entries.length >= cluster.entries.length ? current.label : cluster.label
        current.entries.push(...cluster.entries)
        current.label = keepLabel || current.label || cluster.label
      } else {
        merged.set(key, { ...cluster, entries: [...cluster.entries] })
      }
    })
    return [...merged.values()].map(cluster => {
      const lat = median(cluster.entries.map(entry => entry.latitude))
      const lng = median(cluster.entries.map(entry => entry.longitude))
      return { ...cluster, lat, lng }
    })
  }, [entries, view, map])

  return (
    <>
      {clusters.map(cluster => {
        const cover = coverOf(cluster.entries)
        const count = cluster.entries.length
        const place = cluster.label || metroOf(cover) || (placeCountryOf(cover) ? countryLabel(placeCountryOf(cover)) : '')
        const title = [place, `${count} 张`].filter(Boolean).join(' · ')
        const cityPin = Boolean(cluster.label && count > 1)
        const icon = L.divIcon({
          className: 'tf-map-marker',
          html: `<div class="tf-pin${cityPin ? ' tf-pin-city' : ''}" title="${title.replace(/"/g, '')}"><div class="tf-pin-photo" style="background-image:url('${previewUrlForEntry(cover, 128)}')"></div>${count > 1 ? `<span class="tf-pin-count">${count}</span>` : ''}${cityPin ? `<span class="tf-pin-label">${place.replace(/"/g, '')}</span>` : ''}</div>`,
          iconSize: cityPin ? [72, 78] : [60, 60],
          iconAnchor: cityPin ? [36, 30] : [30, 30]
        })
        const onClick = () => {
          if (cluster.entries.length === 1 || map.getZoom() >= map.getMaxZoom()) {
            select(cover.id)
            useUiStore.getState().setViewList(cluster.entries.map(entry => entry.id))
            navigate(`/view/${cover.shortId}`, { state: { listLocation: { pathname: location.pathname, search: location.search, hash: location.hash } } })
            return
          }
          const bounds = L.latLngBounds(cluster.entries.map(entry => [entry.latitude, entry.longitude] as [number, number]))
          if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
            map.setView(bounds.getCenter(), map.getMaxZoom())
          } else {
            map.fitBounds(bounds, { paddingTopLeft: [250, 48], paddingBottomRight: [56, 48] })
          }
        }
        return <Marker key={`${cover.id}-${count}`} position={[cluster.lat, cluster.lng]} icon={icon} eventHandlers={{ click: onClick }} />
      })}
    </>
  )
}

export const Map = () => {
  const allEntries = useEntryStore(state => state.allEntries)
  const entries = useMemo(() => withoutScreenshots(allEntries), [allEntries])
  const geoEntries = useMemo(() => entries.filter(e => e.latitude && e.longitude), [entries])
  const missingPlace = useMemo(() => entries.filter(e => !e.latitude || !e.longitude), [entries])
  const [selected, setSelected] = useState('all')
  const [year, setYear] = useState('all')
  const [fillNote, setFillNote] = useState('')

  useEffect(() => {
    let cancel = false
    const tick = async () => {
      const status = await fetch('/api/library/places/status').then(response => response.ok ? response.json() : null).catch(() => null)
      const cachedPlaces = Number(status?.cached) || Object.keys(useEntryStore.getState().places).length
      if (!cancel && status?.active && !cachedPlaces) {
        setFillNote(status.message || '正在补全地点')
      } else if (!cancel) {
        setFillNote('')
      }
      if (status?.active || !Object.keys(useEntryStore.getState().places).length) {
        const places = await fetch('/api/library/places').then(response => response.ok ? response.json() : null).catch(() => null)
        if (!cancel && places) {
          useEntryStore.getState().setPlaces(places)
        }
      }
    }
    fetch('/api/library/places/fill', { method: 'POST' }).catch(() => {})
    tick()
    const timer = window.setInterval(tick, 15000)
    return () => {
      cancel = true
      window.clearInterval(timer)
    }
  }, [])

  const years = useMemo(() => {
    return [...new Set(geoEntries.map(entry => localDate(entry.date)?.year).filter(Boolean) as string[])].sort((a, b) => b.localeCompare(a))
  }, [geoEntries])

  const yearEntries = useMemo(() => {
    return year === 'all' ? geoEntries : geoEntries.filter(entry => localDate(entry.date)?.year === year)
  }, [geoEntries, year])

  const places = useMemo(() => {
    const grouped = new globalThis.Map<string, Place>()
    yearEntries.forEach(entry => {
      const id = placeIdOf(entry)
      const current = grouped.get(id)
      if (current) {
        current.entries.push(entry)
      } else {
        grouped.set(id, { id, country: placeCountryOf(entry), city: metroOf(entry), entries: [entry] })
      }
    })
    return [...grouped.values()].sort((a, b) => b.entries.length - a.entries.length)
  }, [yearEntries])

  const countries = useMemo(() => {
    const grouped = new globalThis.Map<string, Place[]>()
    places.filter(place => place.id !== 'unknown').forEach(place => {
      const key = countryLabel(place.country) || place.country || '其他'
      const list = grouped.get(key) || []
      list.push(place)
      grouped.set(key, list)
    })
    return [...grouped.entries()].sort((a, b) => {
      const left = a[1].reduce((sum, place) => sum + place.entries.length, 0)
      const right = b[1].reduce((sum, place) => sum + place.entries.length, 0)
      return right - left
    })
  }, [places])

  const shown = selected === 'all' ? yearEntries : selected === 'unknown' ? missingPlace : (places.find(place => place.id === selected)?.entries || yearEntries)
  const [morePlaces, setMorePlaces] = useState(false)
  const PLACE_LIMIT = 10

  return (
    <section className="tf-section tf-map" data-full="" style={{ position: 'relative' }}>
      <aside className="tf-map-places">
        <div className="tf-map-places-head">
          <strong>地点</strong>
          <span>{yearEntries.length} 张</span>
        </div>
        {fillNote && <div className="tf-map-fill">{fillNote}</div>}
        <div className="tf-map-years">
          <button type="button" className="tf-map-year" data-selected={year === 'all' ? '' : undefined} onClick={() => { setYear('all'); setSelected('all') }}>全部</button>
          {years.map(item => (
            <button type="button" key={item} className="tf-map-year" data-selected={year === item ? '' : undefined} onClick={() => { setYear(item); setSelected('all') }}>{item}</button>
          ))}
        </div>
        <button type="button" className="tf-map-place" data-selected={selected === 'all' ? '' : undefined} onClick={() => setSelected('all')}>
          <span>全部地点</span>
          <em>{yearEntries.length}</em>
        </button>
        {countries.map(([country, items]) => {
          const visible = morePlaces ? items : items.slice(0, PLACE_LIMIT)
          return (
            <div key={country} className="tf-map-country">
              <div className="tf-map-country-name">{country}</div>
              {visible.map(place => (
                <button type="button" key={place.id} className="tf-map-place" data-selected={selected === place.id ? '' : undefined} onClick={() => setSelected(place.id)}>
                  <span>{placeLabel(place)}</span>
                  <em>{place.entries.length}</em>
                </button>
              ))}
              {items.length > PLACE_LIMIT && (
                <button type="button" className="tf-map-more" onClick={() => setMorePlaces(value => !value)}>{morePlaces ? '收起其余地点' : `还有 ${items.length - PLACE_LIMIT} 个地点`}</button>
              )}
            </div>
          )
        })}
        {!!missingPlace.length && (
          <>
            <button type="button" className="tf-map-place" data-selected={selected === 'unknown' ? '' : undefined} onClick={() => setSelected('unknown')}>
              <span>未标注地点</span>
              <em>{missingPlace.length}</em>
            </button>
            <button type="button" className="tf-map-more" onClick={() => {
              const count = fillMissingPlacesFully(allEntries)
              window.alert(count ? `已为 ${count} 张补上地点` : '没有找到可借用的地点')
            }}>按同一天、文件夹和行程补地点</button>
          </>
        )}
      </aside>
      <MapContainer className="tf-map-canvas" center={[30, 110]} zoom={4} scrollWheelZoom={true} maxZoom={18} zoomControl={false} style={{ position: 'absolute', inset: 0 }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <ZoomControl position="topright" />
        <MapReady />
        <PhotoMarkers key={`${year}-${selected}`} entries={shown} />
      </MapContainer>
    </section>
  )
}
