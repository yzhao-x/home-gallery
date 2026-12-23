export type KeepKind = 'exact' | 'same' | 'burst' | 'angle'

export type KeepFile = { filename: string, size?: number }

export type KeepItem = {
  key: string
  entryId: string
  width?: number
  height?: number
  file?: KeepFile | null
}

export type ModelBits = {
  sharp?: number
  technical?: number
  aesthetic?: number
  blink?: number
}

const WEIGHTS: Record<KeepKind, Record<string, number>> = {
  exact: { original: 0.45, pixels: 0.2, bytes: 0.35 },
  same: { original: 0.22, pixels: 0.18, bytes: 0.08, sharp: 0.18, technical: 0.34 },
  burst: { original: 0.08, pixels: 0.12, sharp: 0.22, technical: 0.28, eyes: 0.3 },
  angle: { original: 0.08, pixels: 0.1, sharp: 0.12, technical: 0.15, aesthetic: 0.3, eyes: 0.25 }
}

const REASONS: Record<string, string> = {
  original: '原图',
  pixels: '分辨率更高',
  bytes: '文件更大',
  sharp: '更清晰',
  technical: '画质更好',
  aesthetic: '更好看',
  eyes: '眼睛睁着'
}

export const kindOfGroup = (id: string): KeepKind => {
  if (id.startsWith('dup-')) {
    return 'exact'
  }
  if (id.startsWith('burst-')) {
    return 'burst'
  }
  if (id.startsWith('angle-')) {
    return 'angle'
  }
  return 'same'
}

const derivative = (filename: string) => {
  const base = filename.split('/').pop() || ''
  return /\.thm$/i.test(base) || /_4_5005_|_1_102_|_1_105_|_1_201_|_cvt_/i.test(base) || /\/derivatives\//i.test(filename)
}

const rawFile = (filename: string) => /\.(nef|cr2|cr3|arw|dng|raf|orf|rw2|heic|heif)$/i.test(filename.split('/').pop() || '')

const originalOf = (file?: KeepFile | null) => {
  if (!file?.filename) {
    return 0.4
  }
  if (derivative(file.filename)) {
    return 0
  }
  return rawFile(file.filename) ? 1 : 0.65
}

const signalsOf = (item: KeepItem, model?: ModelBits) => {
  const signals: Record<string, number | undefined> = {
    original: originalOf(item.file),
    pixels: Math.max(0, (item.width || 0) * (item.height || 0)),
    bytes: Math.max(0, item.file?.size || 0)
  }
  if (model?.sharp != null) {
    signals.sharp = model.sharp
  }
  if (model?.technical != null) {
    signals.technical = model.technical
  }
  if (model?.aesthetic != null) {
    signals.aesthetic = model.aesthetic
  }
  if (model?.blink != null) {
    signals.eyes = 1 - Math.max(0, Math.min(1, model.blink))
  }
  return signals
}

const normalize = (rows: Record<string, number | undefined>[], key: string) => {
  const present = rows.map(row => row[key]).filter((value): value is number => value != null)
  if (!present.length) {
    return rows.map(() => undefined as number | undefined)
  }
  const min = Math.min(...present)
  const max = Math.max(...present)
  const span = max - min
  return rows.map(row => {
    const value = row[key]
    if (value == null) {
      return undefined
    }
    return span < 1e-9 ? 1 : (value - min) / span
  })
}

export const rankKeep = (items: KeepItem[], kind: KeepKind, models: { get(id: string): ModelBits | undefined }) => {
  if (!items.length) {
    return null
  }
  const rows = items.map(item => signalsOf(item, models.get(item.entryId)))
  const weights = WEIGHTS[kind]
  const keys = Object.keys(weights)
  const norms: Record<string, (number | undefined)[]> = {}
  keys.forEach(key => {
    norms[key] = normalize(rows, key)
  })
  const scores = items.map((item, index) => {
    let score = 0
    let used = 0
    keys.forEach(key => {
      const value = norms[key][index]
      if (value == null) {
        return
      }
      score += weights[key] * value
      used += weights[key]
    })
    const pixels = Math.max(0, (item.width || 0) * (item.height || 0))
    const bytes = Math.max(0, item.file?.size || 0)
    return { score: used ? score / used : 0, pixels, bytes }
  })
  let best = 0
  scores.forEach((score, index) => {
    const lead = scores[best]
    if (score.score > lead.score + 1e-6 || (Math.abs(score.score - lead.score) <= 1e-6 && (score.pixels > lead.pixels || (score.pixels === lead.pixels && score.bytes > lead.bytes)))) {
      best = index
    }
  })
  const reasons = keys.map(key => {
    const column = norms[key]
    const mine = column[best]
    if (mine == null) {
      return null
    }
    let other = 0
    column.forEach((value, index) => {
      if (index !== best && value != null) {
        other = Math.max(other, value)
      }
    })
    return { key, margin: mine - other, weight: weights[key] }
  }).filter((item): item is { key: string, margin: number, weight: number } => !!item && item.margin > 0.08)
  reasons.sort((a, b) => (b.margin * b.weight) - (a.margin * a.weight))
  const text = reasons.slice(0, 3).map(item => REASONS[item.key]).filter(Boolean)
  return {
    bestKey: items[best].key,
    reason: text.length ? text.join(' · ') : '综合更好'
  }
}
