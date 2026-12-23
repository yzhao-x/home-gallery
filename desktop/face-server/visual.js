import fs from 'fs/promises'
import path from 'path'
import { createRequire } from 'module'
import sharp from 'sharp'

const require = createRequire(import.meta.url)
const tf = require('@tensorflow/tfjs-core')
require('@tensorflow/tfjs-backend-cpu')
const { loadGraphModel } = require('@tensorflow/tfjs-converter')

const SIZE = 32
const BLOCK = 8
const IMAGE_SIZE = 224
const EMBEDDING = 'module_apply_default/MobilenetV2/Logits/AvgPool'

const dctAxis = (values, stride, count) => {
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

const phashFromGray = gray => {
  const rows = dctAxis(gray, SIZE, SIZE)
  const transposed = new Float64Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      transposed[x * SIZE + y] = rows[y * SIZE + x]
    }
  }
  const coeffs = dctAxis(transposed, SIZE, SIZE)
  const low = []
  for (let y = 0; y < BLOCK; y++) {
    for (let x = 0; x < BLOCK; x++) {
      low.push(coeffs[y * SIZE + x])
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
  return [hi >>> 0, lo >>> 0]
}

const phashOf = async jpeg => {
  const { data } = await sharp(jpeg).rotate().resize(SIZE, SIZE, { fit: 'fill' }).greyscale().raw().toBuffer({ resolveWithObject: true })
  const gray = new Float64Array(SIZE * SIZE)
  for (let i = 0; i < gray.length; i++) {
    gray[i] = data[i]
  }
  return phashFromGray(gray)
}

const pack = values => {
  const bytes = Buffer.alloc(values.length)
  let max = 0
  for (let i = 0; i < values.length; i++) {
    max = Math.max(max, Math.abs(values[i]))
  }
  const scale = max || 1
  for (let i = 0; i < values.length; i++) {
    const quantized = Math.round(values[i] / scale * 127)
    bytes[i] = Math.max(0, Math.min(255, quantized + 128))
  }
  return bytes.toString('base64')
}

const fileHandler = modelDir => ({
  load: async () => {
    const modelJson = JSON.parse(await fs.readFile(path.join(modelDir, 'model.json'), 'utf8'))
    const spec = modelJson.weightsManifest[0]
    const parts = []
    for (const name of spec.paths) {
      parts.push(await fs.readFile(path.join(modelDir, name)))
    }
    const weightData = Buffer.concat(parts)
    return {
      modelTopology: modelJson.modelTopology,
      weightSpecs: spec.weights,
      weightData: weightData.buffer.slice(weightData.byteOffset, weightData.byteOffset + weightData.byteLength)
    }
  }
})

const describe = async (model, jpeg) => {
  const hash = await phashOf(jpeg)
  const { data, info } = await sharp(jpeg).rotate().removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const image = tf.tensor3d(new Uint8Array(data), [info.height, info.width, 3], 'int32')
  const embedding = tf.tidy(() => {
    const normalized = tf.mul(tf.cast(image, 'float32'), 1 / 255)
    const resized = tf.image.resizeBilinear(normalized, [IMAGE_SIZE, IMAGE_SIZE], true)
    const batched = tf.reshape(resized, [1, IMAGE_SIZE, IMAGE_SIZE, 3])
    const internal = model.execute(batched, EMBEDDING)
    const tensor = Array.isArray(internal) ? internal[0] : internal
    return tf.squeeze(tensor)
  })
  image.dispose()
  const values = await embedding.data()
  embedding.dispose()
  return {
    model: 'mobilenet-v2-050',
    phash: hash,
    vector: pack(values)
  }
}

export async function createVisual(modelDir) {
  await tf.setBackend('cpu')
  await tf.ready()
  const model = await loadGraphModel(fileHandler(modelDir))
  const zeros = tf.zeros([1, IMAGE_SIZE, IMAGE_SIZE, 3])
  const warm = model.predict(zeros)
  await warm.data()
  warm.dispose()
  zeros.dispose()

  let chain = Promise.resolve()
  return jpeg => {
    const run = chain.then(() => describe(model, jpeg))
    chain = run.then(() => {}, () => {})
    return run
  }
}
