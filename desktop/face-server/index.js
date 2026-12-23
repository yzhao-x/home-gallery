import crypto from 'crypto'
import path from 'path'
import { fileURLToPath } from 'url'
import express from 'express'
import { ensureModels, modelDir } from './download.js'
import { createDetector } from './detect.js'
import { createVisual } from './visual.js'
import { createRater } from './quality.js'

const port = Number(process.env.PORT || 3001)
const here = path.dirname(fileURLToPath(import.meta.url))
const paths = await ensureModels()
const detect = await createDetector(paths)
const visual = await createVisual(path.resolve(here, '../../packages/webapp/public/models/mobilenet'))
const rate = await createRater(paths).catch(err => {
  console.error(err)
  return null
})
const app = express()
const started = Date.now()

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'content-type')
  if (req.method === 'OPTIONS') {
    res.end()
    return
  }
  next()
})
app.use('/models', express.static(modelDir()))

app.get('/health', (_req, res) => {
  res.json({
    health: 'OK',
    model: 'yunet-2026may+sface-2021dec',
    visual: 'mobilenet-v2-050',
    quality: rate ? 'nima' : 'off',
    uptime: Date.now() - started
  })
})

app.post('/faces', express.raw({ type: 'image/jpeg', limit: '12mb' }), async (req, res) => {
  try {
    const faces = await detect(req.body)
    res.json({
      srcSha1sum: crypto.createHash('sha1').update(req.body).digest('hex'),
      model: 'yunet-sface',
      created: new Date().toISOString(),
      width: faces.width,
      height: faces.height,
      data: faces.data
    })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'face detection failed' })
  }
})

app.post('/quality', express.raw({ type: () => true, limit: '8mb' }), async (req, res) => {
  if (!rate) {
    res.status(503).json({ error: 'quality model unavailable' })
    return
  }
  try {
    res.json(await rate(req.body))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'quality scoring failed' })
  }
})

app.post('/visual', express.raw({ type: 'image/jpeg', limit: '12mb' }), async (req, res) => {
  try {
    res.json(await visual(req.body))
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'visual features failed' })
  }
})

app.listen(port, '127.0.0.1', () => {
  console.log(`face server http://127.0.0.1:${port}`)
})
