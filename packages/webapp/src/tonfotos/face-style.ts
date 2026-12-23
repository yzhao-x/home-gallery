import type { Entry } from '../store/entry'
import { previewUrlForEntry } from '../utils/preview'

export type FaceBox = { x: number, y: number, width: number, height: number }

export const faceStyle = (entry: Entry, face: FaceBox, display = 200) => {
  const width = entry.width || 1
  const height = entry.height || 1
  const faceW = face.width * width
  const faceH = face.height * height
  const side = Math.min(Math.max(faceW, faceH) * 1.7, width, height)
  const cx = (face.x + face.width / 2) * width
  const cy = (face.y + face.height / 2) * height
  const left = Math.min(Math.max(cx - side / 2, 0), width - side)
  const top = Math.min(Math.max(cy - side / 2, 0), height - side)
  const posX = width - side > 0 ? (left / (width - side)) * 100 : 50
  const posY = height - side > 0 ? (top / (height - side)) * 100 : 50
  const longSide = Math.max(width, height)
  const needed = Math.ceil(Math.max(display, 48) * (window.devicePixelRatio || 1) * (longSide / Math.max(side, 1)))
  return {
    backgroundImage: `url("${previewUrlForEntry(entry, needed, true)}")`,
    backgroundSize: `${(width / side) * 100}% ${(height / side) * 100}%`,
    backgroundPosition: `${posX}% ${posY}%`
  }
}
