import fs from 'fs/promises'
import path from 'path'

import Logger from '@home-gallery/logger'

const log = Logger('server.api.library.places')

const CHINA_CITIES = [
  ['北京', 39.904, 116.407, 80], ['上海', 31.230, 121.474, 70], ['天津', 39.343, 117.361, 60], ['重庆', 29.563, 106.551, 80],
  ['杭州', 30.274, 120.155, 55], ['宁波', 29.868, 121.544, 50], ['温州', 27.994, 120.699, 45], ['嘉兴', 30.746, 120.756, 40],
  ['湖州', 30.894, 120.086, 40], ['绍兴', 30.030, 120.580, 40], ['金华', 29.079, 119.647, 40], ['舟山', 29.985, 122.207, 40],
  ['台州', 28.656, 121.421, 45], ['南京', 32.060, 118.797, 50], ['苏州', 31.299, 120.585, 45], ['无锡', 31.491, 120.312, 40],
  ['常州', 31.811, 119.974, 40], ['扬州', 32.394, 119.413, 40], ['南通', 31.981, 120.894, 40], ['徐州', 34.205, 117.285, 45],
  ['西安', 34.341, 108.940, 50], ['延安', 36.585, 109.490, 45], ['宝鸡', 34.362, 107.238, 40], ['渭南', 34.500, 109.510, 40],
  ['咸阳', 34.330, 108.709, 35], ['广州', 23.129, 113.264, 50], ['深圳', 22.543, 114.058, 45], ['佛山', 23.022, 113.122, 40],
  ['珠海', 22.271, 113.577, 35], ['东莞', 23.021, 113.752, 40], ['中山', 22.517, 113.393, 35], ['惠州', 23.112, 114.416, 45],
  ['成都', 30.573, 104.066, 55], ['绵阳', 31.468, 104.679, 40], ['乐山', 29.552, 103.766, 40], ['阿坝', 31.899, 102.225, 50],
  ['九寨沟', 33.260, 103.919, 45], ['都江堰', 30.989, 103.647, 30], ['武汉', 30.593, 114.305, 50], ['长沙', 28.228, 112.939, 45],
  ['郑州', 34.747, 113.625, 45], ['洛阳', 34.620, 112.454, 40], ['济南', 36.651, 117.120, 45], ['青岛', 36.067, 120.383, 50],
  ['烟台', 37.464, 121.448, 45], ['威海', 37.513, 122.120, 45], ['太原', 37.871, 112.549, 45], ['晋中', 37.687, 112.753, 40],
  ['临汾', 36.088, 111.519, 45], ['大同', 40.076, 113.300, 40], ['沈阳', 41.806, 123.431, 45], ['大连', 38.914, 121.615, 45],
  ['长春', 43.817, 125.324, 45], ['哈尔滨', 45.803, 126.535, 50], ['合肥', 31.821, 117.227, 45], ['黄山', 29.715, 118.338, 40],
  ['福州', 26.074, 119.296, 45], ['厦门', 24.480, 118.089, 40], ['南昌', 28.682, 115.858, 45], ['昆明', 24.880, 102.833, 50],
  ['大理', 25.606, 100.268, 45], ['丽江', 26.855, 100.227, 45], ['香格里拉', 27.829, 99.701, 40], ['贵阳', 26.647, 106.630, 45],
  ['南宁', 22.817, 108.367, 45], ['桂林', 25.274, 110.290, 45], ['海口', 20.044, 110.199, 40], ['三亚', 18.253, 109.512, 40],
  ['兰州', 36.061, 103.834, 45], ['西宁', 36.617, 101.778, 40], ['银川', 38.487, 106.231, 40], ['乌鲁木齐', 43.825, 87.617, 50],
  ['拉萨', 29.653, 91.172, 45], ['呼和浩特', 40.842, 111.749, 45], ['石家庄', 38.042, 114.515, 45], ['秦皇岛', 39.935, 119.600, 40],
  ['张家界', 29.117, 110.479, 40], ['香港', 22.319, 114.169, 30], ['澳门', 22.199, 113.544, 20], ['台北', 25.033, 121.565, 35]
]

const MUNICIPALITIES = new Set(['北京市', '上海市', '天津市', '重庆市'])

const distanceKm = (lat1, lng1, lat2, lng2) => {
  const rad = value => value * Math.PI / 180
  const dLat = rad(lat2 - lat1)
  const dLng = rad(lng2 - lng1)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

const nearestCity = (lat, lng) => {
  let best = ''
  let bestScore = Number.POSITIVE_INFINITY
  CHINA_CITIES.forEach(([name, cityLat, cityLng, radius]) => {
    const distance = distanceKm(lat, lng, cityLat, cityLng)
    if (distance <= radius && distance < bestScore) {
      best = name
      bestScore = distance
    }
  })
  return best
}

const stripCity = value => String(value || '').replace(/(特别行政区|市|地区)$/u, '')

const metroFrom = (address, lat, lng) => {
  const state = address?.state || ''
  const city = address?.city || address?.town || ''
  if (MUNICIPALITIES.has(state) || MUNICIPALITIES.has(city)) {
    return stripCity(MUNICIPALITIES.has(state) ? state : city)
  }
  if (city.endsWith('市')) {
    return stripCity(city)
  }
  return nearestCity(lat, lng) || city || state
}

const placeKey = (lat, lng) => `${Number(lat).toFixed(3)},${Number(lng).toFixed(3)}`

const placesFile = config => path.join(path.dirname(config.events.file), 'places.json')

const readPlaces = async file => {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch (err) {
    if (err.code === 'ENOENT') {
      return {}
    }
    throw err
  }
}

const writePlaces = async (file, data) => {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, JSON.stringify(data))
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export const createPlacesService = (context) => {
  const { config } = context
  const file = placesFile(config)
  let cache = {}
  let loaded = false
  let running = false
  const status = { active: false, done: 0, total: 0, message: '' }

  const ensureLoaded = async () => {
    if (!loaded) {
      cache = await readPlaces(file)
      loaded = true
    }
    return cache
  }

  const missingKeys = async () => {
    const { forEachCatalogEntry } = await import('./catalog-entries.js')
    const keys = new Map()
    await forEachCatalogEntry(context, entry => {
      if (!entry.latitude || !entry.longitude) {
        return
      }
      if (entry.city || entry.country) {
        return
      }
      const key = placeKey(entry.latitude, entry.longitude)
      if (!cache[key] && !keys.has(key)) {
        keys.set(key, { lat: entry.latitude, lng: entry.longitude })
      }
    })
    return keys
  }

  const lookup = async (lat, lng) => {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'home-gallery/1.0.0',
        'Accept-Language': 'zh-CN,zh;q=0.9'
      }
    })
    if (!response.ok) {
      throw new Error(`Nominatim ${response.status}`)
    }
    const data = await response.json()
    const address = data.address || {}
    return {
      country: address.country || '',
      state: address.state || '',
      city: address.city || address.town || address.county || '',
      metro: metroFrom(address, lat, lng)
    }
  }

  const fill = async () => {
    if (running) {
      return status
    }
    running = true
    status.active = true
    try {
      await ensureLoaded()
      const pending = await missingKeys()
      status.total = pending.size
      status.done = 0
      status.message = pending.size ? '正在补全地点' : '地点已补全'
      for (const [key, point] of pending) {
        try {
          cache[key] = await lookup(point.lat, point.lng)
        } catch (err) {
          log.warn(err, `Failed to reverse ${key}`)
          cache[key] = {
            country: '',
            state: '',
            city: '',
            metro: nearestCity(point.lat, point.lng)
          }
        }
        status.done += 1
        status.message = `正在补全地点 ${status.done}/${status.total}`
        if (status.done % 20 === 0) {
          await writePlaces(file, cache)
        }
        await sleep(1100)
      }
      await writePlaces(file, cache)
      status.message = '地点已补全'
    } finally {
      status.active = false
      running = false
    }
    return status
  }

  return {
    async read() {
      return ensureLoaded()
    },
    status() {
      if (!loaded) {
        ensureLoaded().catch(() => {})
      }
      return { ...status, cached: Object.keys(cache).length }
    },
    start() {
      fill().catch(err => log.error(err, 'Failed to fill places'))
      return status
    }
  }
}
