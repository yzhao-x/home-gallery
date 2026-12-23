export type Phash = { hi: number, lo: number }

const size = 32
const block = 8

const popcount = (value: number) => {
  let v = value >>> 0
  v = v - ((v >>> 1) & 0x55555555)
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333)
  v = (v + (v >>> 4)) & 0x0f0f0f0f
  return (v * 0x01010101) >>> 24
}

export const hamming = (a: Phash, b: Phash) => popcount(a.hi ^ b.hi) + popcount(a.lo ^ b.lo)

const dctAxis = (values: Float64Array, stride: number, count: number) => {
  const next = new Float64Array(count * count)
  const factor = Math.PI / (2 * count)
  for (let y = 0; y < count; y++) {
    for (let k = 0; k < count; k++) {
      let sum = 0
      for (let n = 0; n < count; n++) {
        sum += values[y * stride + n] * Math.cos((2 * n + 1) * k * factor)
      }
      next[y * count + k] = sum
    }
  }
  return next
}

const phashFromGray = (gray: Float64Array): Phash => {
  const rows = dctAxis(gray, size, size)
  const transposed = new Float64Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      transposed[x * size + y] = rows[y * size + x]
    }
  }
  const coeffs = dctAxis(transposed, size, size)
  const low: number[] = []
  for (let y = 0; y < block; y++) {
    for (let x = 0; x < block; x++) {
      low.push(coeffs[y * size + x])
    }
  }
  const sorted = [...low].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]
  let hi = 0
  let lo = 0
  low.forEach((value, index) => {
    const bit = value > median ? 1 : 0
    if (index < 32) {
      hi = (hi << 1) | bit
    } else {
      lo = (lo << 1) | bit
    }
  })
  return { hi, lo }
}

export const phashOfImage = (image: CanvasImageSource) => {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    return null
  }
  context.drawImage(image, 0, 0, size, size)
  const pixels = context.getImageData(0, 0, size, size).data
  const gray = new Float64Array(size * size)
  for (let i = 0; i < gray.length; i++) {
    const offset = i * 4
    gray[i] = pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114
  }
  return phashFromGray(gray)
}
