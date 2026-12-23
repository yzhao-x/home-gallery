import fs from 'fs'
import path from 'path'

import Logger from '@home-gallery/logger'
import { migrateJsonMap, readMap, writeMapItems } from './sqlite-map.js'
import { ANALYSIS_CONCURRENCY, FACE_API, facesOf, stableId } from './quark-util.js'

const log = Logger('server.api.library.quark')

export const createQuarkAnalysis = (ctx) => {
  const analysis = { items: {}, done: 0, total: 0, active: false }
  let analysisPending = null
  let analysisDb = null

  const analysisDbFile = () => path.join(path.dirname(ctx.analysisPath), 'quark-analysis.db')

  const ensureAnalysisDb = () => {
    if (!analysisDb) {
      analysisDb = migrateJsonMap(ctx.analysisPath, analysisDbFile(), raw => raw?.items && typeof raw.items === 'object' ? raw.items : {})
    }
    return analysisDb
  }

  const saveAnalysis = async () => {
    writeMapItems(ensureAnalysisDb(), analysis.items)
  }

  const loadAnalysis = async () => {
    try {
      analysis.items = readMap(ensureAnalysisDb())
    } catch (err) {
      log.warn(err, 'Failed to read Quark analysis cache')
      try {
        const raw = JSON.parse(fs.readFileSync(ctx.analysisPath, 'utf8'))
        analysis.items = raw?.items && typeof raw.items === 'object' ? raw.items : {}
      } catch (jsonErr) {
        if (jsonErr.code !== 'ENOENT') {
          log.warn(jsonErr, 'Failed to read Quark analysis JSON cache')
        }
      }
    }
  }

  const postFaceApi = async (pathname, body) => {
    const response = await fetch(`${FACE_API}${pathname}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      throw new Error(data.error || `识别失败 ${response.status}`)
    }
    return data
  }

  const analyzeFile = async (file) => {
    const id = stableId(file.fid)
    if (analysis.items[id]?.visual || analysis.items[id]?.faces) {
      return
    }
    const buffer = await ctx.readThumbBuffer(id)
    const [facePayload, visualPayload] = await Promise.all([
      file.video ? Promise.resolve({ width: file.width, height: file.height, data: [] }) : postFaceApi('/faces', buffer),
      postFaceApi('/visual', buffer)
    ])
    analysis.items[id] = {
      faces: facesOf(facePayload),
      visual: visualPayload?.phash ? { phash: visualPayload.phash, vector: visualPayload.vector || '' } : undefined,
      width: facePayload.width || file.width || 0,
      height: facePayload.height || file.height || 0
    }
  }

  const startAnalysis = async () => {
    if (analysisPending) {
      return analysisPending
    }
    const files = ctx.catalogFiles()
    analysis.total = files.length
    analysis.done = files.filter(file => analysis.items[stableId(file.fid)]).length
    if (!files.length || analysis.done >= analysis.total) {
      analysis.active = false
      return analysis
    }
    analysis.active = true
    analysisPending = (async () => {
      const pending = files.filter(file => !analysis.items[stableId(file.fid)])
      await ctx.mapPool(pending, ANALYSIS_CONCURRENCY, async (file) => {
        try {
          await analyzeFile(file)
        } catch (err) {
          log.warn(err, `Failed to analyze Quark file ${file.name}`)
          analysis.items[stableId(file.fid)] = { faces: [], visual: undefined, width: file.width || 0, height: file.height || 0, failed: true }
        }
        analysis.done = files.filter(item => analysis.items[stableId(item.fid)]).length
        if (analysis.done % 20 === 0) {
          await saveAnalysis().catch(() => {})
        }
      })
      analysis.active = false
      await saveAnalysis().catch(err => log.warn(err, 'Failed to save Quark analysis cache'))
      return analysis
    })().finally(() => {
      analysisPending = null
    })
    return analysisPending
  }

  const reset = () => {
    analysis.items = {}
    analysis.done = 0
    analysis.total = 0
    analysis.active = false
    analysisPending = null
  }

  return {
    analysis,
    loadAnalysis,
    saveAnalysis,
    startAnalysis,
    reset,
    pending: () => analysisPending
  }
}
