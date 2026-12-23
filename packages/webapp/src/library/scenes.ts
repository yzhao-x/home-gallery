const LEXICON: Record<string, string[]> = {
  海边: ['beach', 'seashore', 'seaside', 'coast', 'ocean', 'sea', 'shore'],
  海滩: ['beach', 'seashore', 'seaside'],
  海: ['ocean', 'sea', 'beach', 'coast'],
  食物: ['food', 'meal', 'dish', 'cuisine', 'fruit', 'dessert', 'restaurant', 'dining'],
  美食: ['food', 'meal', 'dish', 'cuisine', 'dessert'],
  吃饭: ['food', 'meal', 'dining', 'restaurant'],
  夜景: ['night', 'nightlife', 'night_sky'],
  晚上: ['night', 'nightlife'],
  夜: ['night', 'nightlife'],
  天空: ['sky', 'blue_sky', 'cloudy', 'sunset', 'sunrise'],
  云: ['cloud', 'cloudy'],
  山: ['mountain', 'hill', 'peak'],
  雪: ['snow', 'ice', 'winter'],
  花: ['flower', 'blossom', 'flora'],
  树: ['tree', 'forest', 'wood'],
  猫: ['cat', 'kitten'],
  狗: ['dog', 'puppy'],
  动物: ['animal', 'cat', 'dog', 'bird', 'horse'],
  鸟: ['bird'],
  孩子: ['child', 'baby', 'kid', 'toddler'],
  宝宝: ['baby', 'infant', 'toddler'],
  人: ['person', 'people', 'portrait', 'crowd'],
  合影: ['people', 'crowd', 'group'],
  室内: ['indoor', 'room', 'interior'],
  室外: ['outdoor'],
  建筑: ['building', 'architecture', 'house', 'structure'],
  车: ['car', 'vehicle', 'automobile', 'conveyance'],
  飞机: ['airplane', 'aircraft'],
  船: ['boat', 'ship'],
  水: ['water', 'lake', 'river', 'pool'],
  湖: ['lake'],
  河: ['river'],
  日落: ['sunset', 'dusk'],
  日出: ['sunrise', 'dawn'],
  婚礼: ['wedding', 'bride'],
  文档: ['document', 'paper', 'text', 'screenshot'],
  截图: ['screenshot', 'document', 'text']
}

export const sceneLabelsFor = (term: string) => {
  const value = term.trim().toLowerCase()
  if (!value) {
    return []
  }
  const labels = new Set<string>([value])
  Object.entries(LEXICON).forEach(([key, items]) => {
    if (value.includes(key) || key.includes(value)) {
      items.forEach(item => labels.add(item))
    }
  })
  return [...labels]
}

export const sceneTextOf = (scenes: string[] = []) => {
  const labels = new Set(scenes.map(item => item.toLowerCase()))
  const words: string[] = [...labels]
  Object.entries(LEXICON).forEach(([key, items]) => {
    if (items.some(item => labels.has(item))) {
      words.push(key)
    }
  })
  return words.join(' ')
}

export const isNightQuery = (term: string) => /夜景|晚上|夜里|夜间/.test(term)

export const isNightHour = (date?: string) => {
  if (!date) {
    return false
  }
  const hour = new Date(date).getHours()
  return hour >= 19 || hour < 5
}
