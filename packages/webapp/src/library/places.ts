import type { Entry } from '../store/entry'

export type PlaceInfo = {
  country?: string
  state?: string
  city?: string
  metro?: string
}

type CityPoint = { name: string, lat: number, lng: number, radius?: number }

const CHINA_CITIES: CityPoint[] = [
  { name: '北京', lat: 39.904, lng: 116.407, radius: 80 },
  { name: '上海', lat: 31.230, lng: 121.474, radius: 70 },
  { name: '天津', lat: 39.343, lng: 117.361, radius: 60 },
  { name: '重庆', lat: 29.563, lng: 106.551, radius: 80 },
  { name: '杭州', lat: 30.274, lng: 120.155, radius: 55 },
  { name: '宁波', lat: 29.868, lng: 121.544, radius: 50 },
  { name: '温州', lat: 27.994, lng: 120.699, radius: 45 },
  { name: '嘉兴', lat: 30.746, lng: 120.756, radius: 40 },
  { name: '湖州', lat: 30.894, lng: 120.086, radius: 40 },
  { name: '绍兴', lat: 30.030, lng: 120.580, radius: 40 },
  { name: '金华', lat: 29.079, lng: 119.647, radius: 40 },
  { name: '舟山', lat: 29.985, lng: 122.207, radius: 40 },
  { name: '台州', lat: 28.656, lng: 121.421, radius: 45 },
  { name: '南京', lat: 32.060, lng: 118.797, radius: 50 },
  { name: '苏州', lat: 31.299, lng: 120.585, radius: 45 },
  { name: '无锡', lat: 31.491, lng: 120.312, radius: 40 },
  { name: '常州', lat: 31.811, lng: 119.974, radius: 40 },
  { name: '扬州', lat: 32.394, lng: 119.413, radius: 40 },
  { name: '南通', lat: 31.981, lng: 120.894, radius: 40 },
  { name: '徐州', lat: 34.205, lng: 117.285, radius: 45 },
  { name: '西安', lat: 34.341, lng: 108.940, radius: 50 },
  { name: '延安', lat: 36.585, lng: 109.490, radius: 45 },
  { name: '宝鸡', lat: 34.362, lng: 107.238, radius: 40 },
  { name: '渭南', lat: 34.500, lng: 109.510, radius: 40 },
  { name: '咸阳', lat: 34.330, lng: 108.709, radius: 35 },
  { name: '广州', lat: 23.129, lng: 113.264, radius: 50 },
  { name: '深圳', lat: 22.543, lng: 114.058, radius: 45 },
  { name: '佛山', lat: 23.022, lng: 113.122, radius: 40 },
  { name: '珠海', lat: 22.271, lng: 113.577, radius: 35 },
  { name: '东莞', lat: 23.021, lng: 113.752, radius: 40 },
  { name: '中山', lat: 22.517, lng: 113.393, radius: 35 },
  { name: '惠州', lat: 23.112, lng: 114.416, radius: 45 },
  { name: '成都', lat: 30.573, lng: 104.066, radius: 55 },
  { name: '绵阳', lat: 31.468, lng: 104.679, radius: 40 },
  { name: '乐山', lat: 29.552, lng: 103.766, radius: 40 },
  { name: '阿坝', lat: 31.899, lng: 102.225, radius: 50 },
  { name: '九寨沟', lat: 33.260, lng: 103.919, radius: 45 },
  { name: '都江堰', lat: 30.989, lng: 103.647, radius: 30 },
  { name: '武汉', lat: 30.593, lng: 114.305, radius: 50 },
  { name: '长沙', lat: 28.228, lng: 112.939, radius: 45 },
  { name: '郑州', lat: 34.747, lng: 113.625, radius: 45 },
  { name: '洛阳', lat: 34.620, lng: 112.454, radius: 40 },
  { name: '济南', lat: 36.651, lng: 117.120, radius: 45 },
  { name: '青岛', lat: 36.067, lng: 120.383, radius: 50 },
  { name: '烟台', lat: 37.464, lng: 121.448, radius: 45 },
  { name: '威海', lat: 37.513, lng: 122.120, radius: 45 },
  { name: '太原', lat: 37.871, lng: 112.549, radius: 45 },
  { name: '晋中', lat: 37.687, lng: 112.753, radius: 40 },
  { name: '临汾', lat: 36.088, lng: 111.519, radius: 45 },
  { name: '大同', lat: 40.076, lng: 113.300, radius: 40 },
  { name: '沈阳', lat: 41.806, lng: 123.431, radius: 45 },
  { name: '大连', lat: 38.914, lng: 121.615, radius: 45 },
  { name: '长春', lat: 43.817, lng: 125.324, radius: 45 },
  { name: '哈尔滨', lat: 45.803, lng: 126.535, radius: 50 },
  { name: '合肥', lat: 31.821, lng: 117.227, radius: 45 },
  { name: '黄山', lat: 29.715, lng: 118.338, radius: 40 },
  { name: '福州', lat: 26.074, lng: 119.296, radius: 45 },
  { name: '厦门', lat: 24.480, lng: 118.089, radius: 40 },
  { name: '南昌', lat: 28.682, lng: 115.858, radius: 45 },
  { name: '昆明', lat: 24.880, lng: 102.833, radius: 50 },
  { name: '大理', lat: 25.606, lng: 100.268, radius: 45 },
  { name: '丽江', lat: 26.855, lng: 100.227, radius: 45 },
  { name: '香格里拉', lat: 27.829, lng: 99.701, radius: 40 },
  { name: '贵阳', lat: 26.647, lng: 106.630, radius: 45 },
  { name: '南宁', lat: 22.817, lng: 108.367, radius: 45 },
  { name: '桂林', lat: 25.274, lng: 110.290, radius: 45 },
  { name: '海口', lat: 20.044, lng: 110.199, radius: 40 },
  { name: '三亚', lat: 18.253, lng: 109.512, radius: 40 },
  { name: '兰州', lat: 36.061, lng: 103.834, radius: 45 },
  { name: '西宁', lat: 36.617, lng: 101.778, radius: 40 },
  { name: '银川', lat: 38.487, lng: 106.231, radius: 40 },
  { name: '乌鲁木齐', lat: 43.825, lng: 87.617, radius: 50 },
  { name: '拉萨', lat: 29.653, lng: 91.172, radius: 45 },
  { name: '呼和浩特', lat: 40.842, lng: 111.749, radius: 45 },
  { name: '石家庄', lat: 38.042, lng: 114.515, radius: 45 },
  { name: '秦皇岛', lat: 39.935, lng: 119.600, radius: 40 },
  { name: '张家界', lat: 29.117, lng: 110.479, radius: 40 },
  { name: '香港', lat: 22.319, lng: 114.169, radius: 30 },
  { name: '澳门', lat: 22.199, lng: 113.544, radius: 20 },
  { name: '台北', lat: 25.033, lng: 121.565, radius: 35 }
]

const CITY_BY_PLACE: Record<string, string> = {
  'Zhejiang|Xihu District': '杭州',
  'Zhejiang|Shangcheng District': '杭州',
  'Zhejiang|Xiaoshan District': '杭州',
  'Zhejiang|Gongshu District': '杭州',
  'Zhejiang|Yuecheng District': '绍兴',
  'Zhejiang|Keqiao District': '绍兴',
  "Shaanxi|Chang'an District": '西安',
  'Shaanxi|Yanta District': '西安',
  'Shaanxi|Beilin District': '西安',
  "Shaanxi|Xi'an": '西安',
  'Shaanxi|Lianhu District': '西安',
  'Shaanxi|Xincheng District': '西安',
  "Shaanxi|Yan'an": '延安',
  'Shaanxi|Baota District': '延安',
  'Shaanxi|Baoji': '宝鸡',
  'Shaanxi|Huayin City': '渭南',
  'Jiangsu|Gusu District': '苏州',
  'Jiangsu|Guangling District': '扬州',
  'Jiangsu|Hanjiang District': '扬州',
  'Jiangsu|Liyang City': '常州',
  'Jiangsu|Qinhuai District': '南京',
  'Jiangsu|Gulou District': '南京',
  'Guangdong|Baiyun District': '广州',
  'Guangdong|Yuexiu District': '广州',
  'Guangdong|Tianhe District': '广州',
  'Guangdong|Liwan District': '广州',
  'Guangdong|Haizhu District': '广州',
  'Guangdong|Panyu District': '广州',
  'Guangdong|Chancheng District': '佛山',
  'Guangdong|Nanhai District': '佛山',
  'Shanghai|Pudong': '上海',
  'Shanghai|Putuo District': '上海',
  'Shanghai|Shanghai': '上海',
  'Shanxi|Jinzhong City': '晋中',
  'Shanxi|Hukou Town': '临汾',
  'Shanxi|Taiyuan City': '太原',
  'Shandong|Shinan District': '青岛',
  'Shandong|Shibei District': '青岛',
  'Shandong|Lixia District': '济南',
  'Shandong|Tianqiao District': '济南',
  'Sichuan|Chengdu': '成都',
  'Sichuan|Chenghua District': '成都',
  'Hubei|Jianghan District': '武汉',
  'Attica|Athens': '雅典',
  'South Aegean|Thira Municipal Unit': '圣托里尼',
  'South Aegean|Ia Municipal Unit': '圣托里尼',
  '浙江省|杭州市': '杭州',
  '浙江省|西湖区': '杭州',
  '浙江省|上城区': '杭州',
  '浙江省|拱墅区': '杭州',
  '浙江省|萧山区': '杭州',
  '浙江省|余杭区': '杭州',
  '浙江省|滨江区': '杭州',
  '浙江省|临平区': '杭州',
  '浙江省|钱塘区': '杭州',
  '浙江省|富阳区': '杭州',
  '浙江省|临安区': '杭州',
  '浙江省|越城区': '绍兴',
  '浙江省|柯桥区': '绍兴',
  '浙江省|上虞区': '绍兴',
  '陕西省|西安市': '西安',
  '陕西省|雁塔区': '西安',
  '陕西省|碑林区': '西安',
  '陕西省|长安区': '西安',
  '陕西省|莲湖区': '西安',
  '陕西省|新城区': '西安',
  '陕西省|未央区': '西安',
  '陕西省|灞桥区': '西安',
  '陕西省|宝塔区': '延安',
  '江苏省|苏州市': '苏州',
  '江苏省|姑苏区': '苏州',
  '江苏省|广陵区': '扬州',
  '江苏省|邗江区': '扬州',
  '江苏省|秦淮区': '南京',
  '江苏省|鼓楼区': '南京',
  '广东省|广州市': '广州',
  '广东省|白云区': '广州',
  '广东省|越秀区': '广州',
  '广东省|天河区': '广州',
  '广东省|荔湾区': '广州',
  '广东省|海珠区': '广州',
  '广东省|番禺区': '广州',
  '广东省|禅城区': '佛山',
  '广东省|南海区': '佛山',
  '山东省|威海市': '威海',
  '山东省|环翠区': '威海',
  '山东省|文登区': '威海',
  '山东省|荣成市': '威海',
  '山东省|市南区': '青岛',
  '山东省|市北区': '青岛',
  '山东省|历下区': '济南',
  '山东省|天桥区': '济南',
  '四川省|成都市': '成都',
  '四川省|成华区': '成都',
  '山西省|太原市': '太原',
  '山西省|晋中市': '晋中',
  '湖北省|武汉市': '武汉',
  '湖北省|江汉区': '武汉'
}

const MUNICIPALITIES = new Set(['北京市', '上海市', '天津市', '重庆市', '北京', '上海', '天津', '重庆'])
const CHINA_CITY_NAMES = new Set(CHINA_CITIES.map(city => city.name))
const GREECE_CITY_NAMES = new Set(['雅典', '圣托里尼'])
const CITY_ALIAS: Record<string, string> = {
  Shanghai: '上海',
  Beijing: '北京',
  Chengdu: '成都',
  Hangzhou: '杭州',
  Guangzhou: '广州',
  Shenzhen: '深圳',
  Qingdao: '青岛',
  Weihai: '威海',
  Xian: '西安',
  "Xi'an": '西安',
  'Xi’an': '西安',
  "Yan'an": '延安',
  Baoji: '宝鸡',
  Huayin: '渭南',
  Liyang: '常州',
  Jinzhong: '晋中',
  Athens: '雅典',
  Santorini: '圣托里尼',
  黄山区: '黄山',
  黄山市: '黄山'
}
Object.entries(CITY_BY_PLACE).forEach(([key, metro]) => {
  const district = key.split('|').slice(1).join('|')
  if (district) {
    CITY_ALIAS[district] = metro
    if (district.endsWith(' City')) {
      CITY_ALIAS[district.slice(0, -5)] = metro
    }
  }
})

const aliasCity = (name: string) => CITY_ALIAS[name] || name

export const placeFromAddress = (address?: string) => {
  const text = String(address || '').trim()
  if (!text) {
    return null
  }
  const cities = [...CHINA_CITIES].sort((a, b) => b.name.length - a.name.length)
  const hit = cities.find(city => text.includes(city.name) || text.includes(`${city.name}市`))
  if (!hit) {
    return null
  }
  return {
    country: '中国',
    city: hit.name,
    metro: hit.name,
    latitude: hit.lat,
    longitude: hit.lng
  }
}

export const countryOf = (entry: Entry) => String(entry['country'] || '').trim()
export const stateOf = (entry: Entry) => String(entry['state'] || '').trim()
export const districtOf = (entry: Entry) => String(entry['city'] || '').trim()

export const countryLabel = (country: string) => {
  if (country === 'China' || country === '中国') return '中国'
  if (country === 'Greece' || country === '希腊') return '希腊'
  return country || '其他'
}

const distanceKm = (lat1: number, lng1: number, lat2: number, lng2: number) => {
  const rad = (value: number) => value * Math.PI / 180
  const dLat = rad(lat2 - lat1)
  const dLng = rad(lng2 - lng1)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

export const nearestCity = (lat?: number, lng?: number) => {
  if (!lat || !lng) {
    return ''
  }
  let best = ''
  let bestScore = Number.POSITIVE_INFINITY
  CHINA_CITIES.forEach(city => {
    const distance = distanceKm(lat, lng, city.lat, city.lng)
    const radius = city.radius || 45
    if (distance <= radius && distance < bestScore) {
      best = city.name
      bestScore = distance
    }
  })
  return best
}

const stripCity = (value: string) => value.replace(/(特别行政区|市|地区)$/u, '')

export const metroOf = (entry: Entry) => {
  const stored = aliasCity(String(entry['metro'] || '').trim())
  if (stored) {
    return stored
  }
  const state = stateOf(entry)
  const district = districtOf(entry)
  if (MUNICIPALITIES.has(state) || MUNICIPALITIES.has(district)) {
    return stripCity(MUNICIPALITIES.has(state) ? state : district)
  }
  if (state && district && CITY_BY_PLACE[`${state}|${district}`]) {
    return CITY_BY_PLACE[`${state}|${district}`]
  }
  if (district && CITY_ALIAS[district]) {
    return CITY_ALIAS[district]
  }
  if (district.endsWith('市')) {
    return stripCity(district)
  }
  if (district.endsWith(' City')) {
    return aliasCity(district.slice(0, -5))
  }
  const nearby = nearestCity(entry.latitude, entry.longitude)
  if (nearby) {
    return nearby
  }
  return aliasCity(district || state)
}

export const placeCountryOf = (entry: Entry) => {
  const country = countryOf(entry)
  if (country) {
    return country
  }
  const metro = metroOf(entry)
  if (metro && CHINA_CITY_NAMES.has(metro)) {
    return '中国'
  }
  if (metro && GREECE_CITY_NAMES.has(metro)) {
    return '希腊'
  }
  return ''
}

export const placeKey = (lat: number, lng: number) => `${lat.toFixed(3)},${lng.toFixed(3)}`

export const applyPlace = (entry: Entry, places: Record<string, PlaceInfo>) => {
  if (entry.id?.startsWith('quark:') && entry['metro']) {
    return entry
  }
  if (!entry.latitude || !entry.longitude) {
    return entry
  }
  const info = places[placeKey(entry.latitude, entry.longitude)]
  const metro = info?.metro || metroOf({ ...entry, city: entry['city'] || info?.city, state: entry['state'] || info?.state, country: entry['country'] || info?.country })
  if (!info && !metro) {
    return entry
  }
  const country = entry['country'] || info?.country || (metro && CHINA_CITY_NAMES.has(metro) ? '中国' : metro && GREECE_CITY_NAMES.has(metro) ? '希腊' : '')
  return {
    ...entry,
    country,
    state: entry['state'] || info?.state,
    city: entry['city'] || info?.city,
    metro
  }
}
