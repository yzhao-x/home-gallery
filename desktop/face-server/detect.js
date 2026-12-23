import ort from 'onnxruntime-node'
import sharp from 'sharp'

ort.env.logSeverityLevel = 3

const STRIDES = [8, 16, 32]
const TEMPLATE = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041]
]
const TEMPLATE_MEAN = [56.0262, 71.9008]

const emptyExpressions = () => ({
  neutral: 0, happy: 0, sad: 0, angry: 0, fearful: 0, disgusted: 0, surprised: 0
})

function svd2(a, b, c, d) {
  const ata00 = a * a + c * c
  const ata01 = a * b + c * d
  const ata11 = b * b + d * d
  const trace = ata00 + ata11
  const det = ata00 * ata11 - ata01 * ata01
  const gap = Math.sqrt(Math.max(0, trace * trace / 4 - det))
  const eigen = [trace / 2 + gap, trace / 2 - gap]
  const vector = (lambda) => {
    if (Math.abs(ata01) > 1e-12) {
      const x = ata01
      const y = lambda - ata00
      const norm = Math.hypot(x, y) || 1
      return [x / norm, y / norm]
    }
    return Math.abs(ata00 - lambda) <= Math.abs(ata11 - lambda) ? [1, 0] : [0, 1]
  }
  let v0 = vector(eigen[0])
  let v1 = [-v0[1], v0[0]]
  const vt = [v0, v1]
  const s = eigen.map(value => Math.sqrt(Math.max(0, value)))
  const av = [
    [a * vt[0][0] + b * vt[0][1], a * vt[1][0] + b * vt[1][1]],
    [c * vt[0][0] + d * vt[0][1], c * vt[1][0] + d * vt[1][1]]
  ]
  const u = [[0, 0], [0, 0]]
  for (let col = 0; col < 2; col++) {
    const norm = Math.hypot(av[0][col], av[1][col])
    if (norm > 1e-8 && s[col] > 1e-8) {
      u[0][col] = av[0][col] / norm
      u[1][col] = av[1][col] / norm
    }
  }
  if (Math.hypot(u[0][1], u[1][1]) < 1e-8) {
    u[0][1] = -u[1][0]
    u[1][1] = u[0][0]
  }
  return { u, s, vt }
}

function similarityMatrix(src) {
  const srcMean = [0, 1].map(axis => src.reduce((sum, point) => sum + point[axis], 0) / 5)
  const srcDemean = src.map(point => [point[0] - srcMean[0], point[1] - srcMean[1]])
  const dstDemean = TEMPLATE.map(point => [point[0] - TEMPLATE_MEAN[0], point[1] - TEMPLATE_MEAN[1]])
  let a00 = 0
  let a01 = 0
  let a10 = 0
  let a11 = 0
  for (let i = 0; i < 5; i++) {
    a00 += dstDemean[i][0] * srcDemean[i][0]
    a01 += dstDemean[i][0] * srcDemean[i][1]
    a10 += dstDemean[i][1] * srcDemean[i][0]
    a11 += dstDemean[i][1] * srcDemean[i][1]
  }
  a00 /= 5
  a01 /= 5
  a10 /= 5
  a11 /= 5
  const { u, s, vt } = svd2(a00, a01, a10, a11)
  const detA = a00 * a11 - a01 * a10
  const d = [1, detA < 0 ? -1 : 1]
  const detU = u[0][0] * u[1][1] - u[0][1] * u[1][0]
  const detVt = vt[0][0] * vt[1][1] - vt[0][1] * vt[1][0]
  const rank = s.filter(value => value > Math.max(...s) * 2 * 1.1920929e-7).length
  if (rank === 1 && detU * detVt <= 0) {
    d[1] = -d[1]
  }
  const dvt = [
    [d[0] * vt[0][0], d[0] * vt[0][1]],
    [d[1] * vt[1][0], d[1] * vt[1][1]]
  ]
  const t = [
    [u[0][0] * dvt[0][0] + u[0][1] * dvt[1][0], u[0][0] * dvt[0][1] + u[0][1] * dvt[1][1]],
    [u[1][0] * dvt[0][0] + u[1][1] * dvt[1][0], u[1][0] * dvt[0][1] + u[1][1] * dvt[1][1]]
  ]
  const varSum = srcDemean.reduce((sum, point) => sum + point[0] * point[0] + point[1] * point[1], 0) / 5
  const scale = (s[0] * d[0] + s[1] * d[1]) / (varSum || 1)
  const ts0 = t[0][0] * srcMean[0] + t[0][1] * srcMean[1]
  const ts1 = t[1][0] * srcMean[0] + t[1][1] * srcMean[1]
  return [
    t[0][0] * scale, t[0][1] * scale, TEMPLATE_MEAN[0] - scale * ts0,
    t[1][0] * scale, t[1][1] * scale, TEMPLATE_MEAN[1] - scale * ts1
  ]
}

function invertAffine(m) {
  const [a, b, tx, c, d, ty] = m
  const det = a * d - b * c || 1
  const ia = d / det
  const ib = -b / det
  const ic = -c / det
  const id = a / det
  return [ia, ib, -(ia * tx + ib * ty), ic, id, -(ic * tx + id * ty)]
}

function sample(rgb, width, height, x, y) {
  if (x < 0 || y < 0 || x >= width - 1 || y >= height - 1) {
    return [0, 0, 0]
  }
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const dx = x - x0
  const dy = y - y0
  const at = (px, py, channel) => rgb[(py * width + px) * 3 + channel]
  return [0, 1, 2].map(channel => {
    const top = at(x0, y0, channel) * (1 - dx) + at(x0 + 1, y0, channel) * dx
    const bottom = at(x0, y0 + 1, channel) * (1 - dx) + at(x0 + 1, y0 + 1, channel) * dx
    return top * (1 - dy) + bottom * dy
  })
}

function warp(rgb, width, height, matrix) {
  const inverse = invertAffine(matrix)
  const out = new Float32Array(3 * 112 * 112)
  for (let y = 0; y < 112; y++) {
    for (let x = 0; x < 112; x++) {
      const srcX = inverse[0] * x + inverse[1] * y + inverse[2]
      const srcY = inverse[3] * x + inverse[4] * y + inverse[5]
      const pixel = sample(rgb, width, height, srcX, srcY)
      const base = (y * 112 + x) * 3
      out[base] = pixel[0]
      out[base + 1] = pixel[1]
      out[base + 2] = pixel[2]
    }
  }
  return out
}

function iou(a, b) {
  const x1 = Math.max(a.x, b.x)
  const y1 = Math.max(a.y, b.y)
  const x2 = Math.min(a.x + a.width, b.x + b.width)
  const y2 = Math.min(a.y + a.height, b.y + b.height)
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1)
  const union = a.width * a.height + b.width * b.height - inter
  return union ? inter / union : 0
}

function nms(faces, threshold) {
  const sorted = [...faces].sort((a, b) => b.score - a.score)
  const kept = []
  sorted.forEach(face => {
    if (!kept.some(other => iou(face, other) > threshold)) {
      kept.push(face)
    }
  })
  return kept
}

function valuesOf(output, rows, cols, channels) {
  const data = output.data
  const dims = output.dims
  const at = (row, col, channel) => {
    if (dims.length === 4 && dims[3] === channels) {
      return data[((row * cols + col) * channels) + channel]
    }
    if (dims.length === 4 && dims[1] === channels) {
      return data[(channel * rows * cols) + row * cols + col]
    }
    if (dims.length === 3 && dims[2] === channels) {
      return data[(row * cols + col) * channels + channel]
    }
    return data[(row * cols + col) * channels + channel]
  }
  return at
}

function detectBoxes(outputs, padWidth, padHeight, scoreThreshold) {
  const faces = []
  STRIDES.forEach(stride => {
    const cls = outputs[`cls_${stride}`]
    const obj = outputs[`obj_${stride}`]
    const bbox = outputs[`bbox_${stride}`]
    const kps = outputs[`kps_${stride}`]
    if (!cls || !obj || !bbox || !kps) {
      return
    }
    const rows = Math.floor(padHeight / stride)
    const cols = Math.floor(padWidth / stride)
    const clsAt = valuesOf(cls, rows, cols, 1)
    const objAt = valuesOf(obj, rows, cols, 1)
    const boxAt = valuesOf(bbox, rows, cols, 4)
    const kpsAt = valuesOf(kps, rows, cols, 10)
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const clsScore = Math.min(1, Math.max(0, clsAt(row, col, 0)))
        const objScore = Math.min(1, Math.max(0, objAt(row, col, 0)))
        const score = Math.sqrt(clsScore * objScore)
        if (score < scoreThreshold) {
          continue
        }
        const cx = (col + boxAt(row, col, 0)) * stride
        const cy = (row + boxAt(row, col, 1)) * stride
        const width = Math.exp(boxAt(row, col, 2)) * stride
        const height = Math.exp(boxAt(row, col, 3)) * stride
        const landmarks = []
        for (let point = 0; point < 5; point++) {
          landmarks.push([
            (kpsAt(row, col, point * 2) + col) * stride,
            (kpsAt(row, col, point * 2 + 1) + row) * stride
          ])
        }
        faces.push({ x: cx - width / 2, y: cy - height / 2, width, height, score, landmarks })
      }
    }
  })
  return nms(faces, 0.3).slice(0, 20)
}

function normalize(values) {
  const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0)) || 1
  return values.map(value => value / norm)
}

export async function createDetector(modelPaths) {
  const detector = await ort.InferenceSession.create(modelPaths.yunet)
  const recognizer = await ort.InferenceSession.create(modelPaths.sface)
  const detectInput = detector.inputNames[0]
  const recognizeInput = recognizer.inputNames[0]

  return async function detect(jpeg) {
    const image = sharp(jpeg).removeAlpha()
    const meta = await image.metadata()
    const width = meta.width
    const height = meta.height
    const rgb = await image.raw().toBuffer()
    const padWidth = Math.ceil(width / 32) * 32
    const padHeight = Math.ceil(height / 32) * 32
    const blob = new Float32Array(3 * padHeight * padWidth)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const source = (y * width + x) * 3
        const target = y * padWidth + x
        blob[target] = rgb[source + 2]
        blob[padHeight * padWidth + target] = rgb[source + 1]
        blob[2 * padHeight * padWidth + target] = rgb[source]
      }
    }
    const detected = await detector.run({
      [detectInput]: new ort.Tensor('float32', blob, [1, 3, padHeight, padWidth])
    })
    const boxes = detectBoxes(detected, padWidth, padHeight, 0.6)
    const data = []
    for (const face of boxes) {
      const matrix = similarityMatrix(face.landmarks)
      const aligned = warp(rgb, width, height, matrix)
      const featureBlob = new Float32Array(3 * 112 * 112)
      for (let i = 0; i < 112 * 112; i++) {
        featureBlob[i] = aligned[i * 3]
        featureBlob[112 * 112 + i] = aligned[i * 3 + 1]
        featureBlob[2 * 112 * 112 + i] = aligned[i * 3 + 2]
      }
      const feature = await recognizer.run({
        [recognizeInput]: new ort.Tensor('float32', featureBlob, [1, 3, 112, 112])
      })
      const descriptor = normalize(Array.from(Object.values(feature)[0].data))
      data.push({
        alignedRect: {
          box: { x: face.x, y: face.y, width: face.width, height: face.height },
          score: face.score
        },
        gender: 'unknown',
        genderProbability: 0,
        age: 0,
        expressions: emptyExpressions(),
        descriptor
      })
    }
    return { width, height, data }
  }
}
