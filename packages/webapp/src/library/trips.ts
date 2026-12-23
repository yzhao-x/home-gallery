import type { Entry } from '../store/entry'
import { localDate } from '../utils/local-date'
import { metroOf } from './places'

export type Trip = {
  id: string
  name: string
  city: string
  start: string
  end: string
  entries: Entry[]
}

const dayOf = (value: string) => localDate(value)?.key || ''

const dayGap = (left: string, right: string) => {
  const a = new Date(`${left}T00:00:00`).getTime()
  const b = new Date(`${right}T00:00:00`).getTime()
  return Math.abs(b - a) / 86400000
}

const formatDay = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) {
    return value
  }
  return `${match[1]}年${Number(match[2])}月${Number(match[3])}日`
}

export const homeCityOf = (entries: Entry[]) => {
  const counts = new Map<string, number>()
  entries.forEach(entry => {
    const city = metroOf(entry)
    if (city) {
      counts.set(city, (counts.get(city) || 0) + 1)
    }
  })
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ''
}

export const shortTripRange = (start: string, end: string) => {
  const left = start.match(/^(\d{4})-(\d{2})-(\d{2})/)
  const right = end.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!left || !right) {
    return start === end ? formatDay(start) : `${formatDay(start)} – ${formatDay(end)}`
  }
  const sameYear = left[1] === right[1]
  const sameMonth = sameYear && left[2] === right[2]
  if (start === end) {
    return `${Number(left[2])}月${Number(left[3])}日`
  }
  if (sameMonth) {
    return `${Number(left[2])}月${Number(left[3])}日 – ${Number(right[3])}日`
  }
  if (sameYear) {
    return `${Number(left[2])}月${Number(left[3])}日 – ${Number(right[2])}月${Number(right[3])}日`
  }
  return `${formatDay(start)} – ${formatDay(end)}`
}

export type TripCity = {
  city: string
  trips: Trip[]
  photos: number
  latest: Trip
}

export const groupTripsByCity = (trips: Trip[]): TripCity[] => {
  const map = new Map<string, Trip[]>()
  trips.forEach(trip => {
    const list = map.get(trip.city) || []
    list.push(trip)
    map.set(trip.city, list)
  })
  return [...map.entries()]
    .map(([city, items]) => ({
      city,
      trips: items,
      photos: items.reduce((sum, trip) => sum + trip.entries.length, 0),
      latest: items[0]
    }))
    .sort((a, b) => b.trips.length - a.trips.length || b.photos - a.photos || a.city.localeCompare(b.city, 'zh'))
}

export const detectTrips = (entries: Entry[]) => {
  const home = homeCityOf(entries)
  const sorted = [...entries].filter(entry => entry.date).sort((a, b) => a.date < b.date ? -1 : 1)
  const trips: Trip[] = []
  let current: Entry[] = []
  let city = ''

  const close = () => {
    if (current.length >= 12 && city && city !== home) {
      const start = dayOf(current[0].date)
      const end = dayOf(current[current.length - 1].date)
      const span = dayGap(start, end)
      if (span >= 1 || current.length >= 24) {
        trips.push({
          id: `trip-${city}-${start}`,
          name: `${city} · ${formatDay(start)}${start !== end ? ` – ${formatDay(end)}` : ''}`,
          city,
          start,
          end,
          entries: current
        })
      }
    }
    current = []
    city = ''
  }

  sorted.forEach(entry => {
    const nextCity = metroOf(entry)
    const day = dayOf(entry.date)
    if (!nextCity || nextCity === home) {
      close()
      return
    }
    const previous = current[current.length - 1]
    if (!current.length) {
      current = [entry]
      city = nextCity
      return
    }
    if (nextCity === city && previous && dayGap(dayOf(previous.date), day) <= 2) {
      current.push(entry)
      return
    }
    close()
    current = [entry]
    city = nextCity
  })
  close()
  return trips.reverse()
}
