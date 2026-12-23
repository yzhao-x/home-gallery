import fs from 'fs/promises'
import ort from 'onnxruntime-node'
import sharp from 'sharp'

ort.env.logSeverityLevel = 3

const SIZE = 224

const distributionScore = (values) => {
  const list = Array.from(values)
  if (!list.length) {
    return null
  }
  let weights = list
  const sum = weights.reduce((total, value) => total + value, 0)
  if (weights.some(value => value < -0.01) || sum < 0.5 || sum > 1.5) {
    const max = Math.max(...weights)
    const exps = weights.map(value => Math.exp(value - max))
    const scale = exps.reduce((total, value) => total + value, 0) || 1
    weights = exps.map(value => value / scale)
  }
  return weights.reduce((score, value, index) => score + (index + 1) * value, 0)
}

const imageTensor = async (jpeg) => {
  const { data } = await sharp(jpeg).rotate().resize(SIZE, SIZE, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const floats = new Float32Array(3 * SIZE * SIZE)
  for (let i = 0; i < SIZE * SIZE; i++) {
    floats[i * 3] = data[i * 3] / 127.5 - 1
    floats[i * 3 + 1] = data[i * 3 + 1] / 127.5 - 1
    floats[i * 3 + 2] = data[i * 3 + 2] / 127.5 - 1
  }
  return new ort.Tensor('float32', floats, [1, SIZE, SIZE, 3])
}

const openSession = async (file) => {
  if (!file) {
    return null
  }
  const stat = await fs.stat(file).catch(() => null)
  if (!stat || stat.size < 1000000) {
    return null
  }
  return ort.InferenceSession.create(file)
}

export async function createRater(paths) {
  const aesthetic = await openSession(paths.nimaAesthetic)
  const technical = await openSession(paths.nimaTechnical)
  if (!aesthetic && !technical) {
    return null
  }
  const run = async (session, tensor) => {
    if (!session) {
      return null
    }
    const output = await session.run({ [session.inputNames[0]]: tensor })
    return distributionScore(output[session.outputNames[0]].data)
  }
  return async function rate(jpeg) {
    const tensor = await imageTensor(jpeg)
    const [aestheticScore, technicalScore] = await Promise.all([
      run(aesthetic, tensor),
      run(technical, tensor)
    ])
    return { aesthetic: aestheticScore, technical: technicalScore }
  }
}
