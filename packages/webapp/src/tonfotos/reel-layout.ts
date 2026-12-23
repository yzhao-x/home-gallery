import type { Entry } from '../store/entry'
import type { ReelGroup } from './reel-types'

export const smallFont: Record<number, number> = { 5: 15.6, 6: 14.3, 7: 13, 8: 11.7, 9: 10.4, 10: 9.1, 11: 9.1, 12: 9.1 }

export const photoBox = (entry: Entry, cell: number, face: boolean) => {
  const box = 0.9 * cell
  if (face || !entry.width || !entry.height) {
    return { width: box, height: box }
  }
  const height = box * Math.min(1, entry.height / entry.width)
  return { width: height * (entry.width / entry.height), height }
}

export const estimateGroupHeight = (group: ReelGroup, width: number, zoom: number) => {
  const cell = (width * 0.98) / zoom
  const header = (group.lead ? 112 : 78) + (group.subtitle ? 22 : 0)
  if (group.collapsed || !group.items.length) {
    return header
  }
  let photos = 26
  for (let index = 0; index < group.items.length; index += zoom) {
    let row = 0
    group.items.slice(index, index + zoom).forEach(item => {
      const box = photoBox(item.entry, cell, !!item.face)
      row = Math.max(row, cell * 0.12 + box.height + (smallFont[zoom] || 13) * 1.2)
    })
    photos += row + (index + zoom < group.items.length ? 13 : 0)
  }
  return header + photos
}

export const groupWindow = (groups: ReelGroup[], heights: Map<string, number>, width: number, zoom: number, scrollTop: number, viewport: number) => {
  const offsets: number[] = []
  let total = 0
  groups.forEach(group => {
    offsets.push(total)
    total += heights.get(group.id) ?? estimateGroupHeight(group, width, zoom)
  })
  const overscan = Math.max(viewport, 480)
  let start = 0
  while (start < groups.length - 1 && offsets[start + 1] <= scrollTop - overscan) {
    start += 1
  }
  let end = start
  while (end < groups.length && offsets[end] < scrollTop + viewport + overscan) {
    end += 1
  }
  if (end === start && groups.length) {
    end = Math.min(groups.length, start + 1)
  }
  const bottom = end < groups.length ? offsets[end] : total
  return { start, end, top: offsets[start] || 0, bottom: Math.max(0, total - bottom), offsets, total }
}
