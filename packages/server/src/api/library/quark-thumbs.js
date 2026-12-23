import fs from 'fs/promises'
import { Readable } from 'stream'

import Logger from '@home-gallery/logger'
import { CLIENT_ID, THUMB_PLACEHOLDER, quarkCookie, thumbCacheDir, thumbCachePath, thumbType } from './quark-util.js'

const log = Logger('server.api.library.quark')

export const createQuarkThumbs = (ctx) => {
  const sendPlaceholder = (res) => {
    res.status(200)
    res.setHeader('Content-Type', 'image/svg+xml')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Thumb-Placeholder', '1')
    res.end(THUMB_PLACEHOLDER)
  }

  const cookieHeaders = () => quarkCookie(ctx.accessToken())

  const sendCachedThumb = async (res, id) => {
    const file = thumbCachePath(ctx.config, id)
    const data = await fs.readFile(file).catch(() => null)
    if (!data) {
      return false
    }
    res.status(200)
    res.setHeader('Content-Type', thumbType(data))
    res.setHeader('Cache-Control', 'private, max-age=86400')
    res.end(data)
    return true
  }

  const fetchThumbBuffer = async (url) => {
    const response = await fetch(url, { headers: cookieHeaders() })
    if (!response.ok) {
      throw new Error(`读取夸克文件失败 ${response.status}`)
    }
    return Buffer.from(await response.arrayBuffer())
  }

  const pipeRemote = async (req, res, url) => {
    const headers = { ...cookieHeaders() }
    if (req.headers.range) {
      headers.Range = req.headers.range
    }
    const response = await fetch(url, { headers })
    if (!response.ok && response.status !== 206) {
      throw new Error(`读取夸克文件失败 ${response.status}`)
    }
    res.status(response.status)
    res.setHeader('Cache-Control', 'private, max-age=120')
    ;['content-type', 'content-length', 'content-range', 'accept-ranges'].forEach(name => {
      const value = response.headers.get(name)
      if (value) {
        res.setHeader(name, value)
      }
    })
    if (!response.body) {
      res.end()
      return
    }
    Readable.fromWeb(response.body).pipe(res)
  }

  const readThumbBuffer = async (id) => {
    const fid = await ctx.resolveFid(id)
    let url = ctx.thumbs.get(fid) || ctx.thumbs.get(ctx.stableId(fid))
    if (!url) {
      const info = await ctx.fileInfo(fid)
      ctx.rememberItem(info)
      url = info.thumbnail_url
    }
    if (!url) {
      url = await ctx.downloadUrl(fid)
    }
    const response = await fetch(url, { headers: cookieHeaders() })
    if (!response.ok) {
      throw new Error(`读取夸克缩略图失败 ${response.status}`)
    }
    return Buffer.from(await response.arrayBuffer())
  }

  const streamThumb = async (req, res, id) => {
    if (await sendCachedThumb(res, id)) {
      return
    }
    try {
      await ctx.requireLogin()
    } catch {
      sendPlaceholder(res)
      return
    }
    if (ctx.thumbCoolingDown(id)) {
      sendPlaceholder(res)
      return
    }
    try {
      const fid = await ctx.resolveFid(id)
      let url = ctx.thumbs.get(fid) || ctx.thumbs.get(ctx.stableId(fid))
      let cookie = false
      if (!url) {
        const info = await ctx.fileInfo(fid)
        ctx.rememberItem(info)
        url = info.thumbnail_url
      }
      if (!url) {
        url = await ctx.downloadUrl(fid)
        cookie = true
      }
      let buffer
      try {
        buffer = await fetchThumbBuffer(url)
      } catch (err) {
        if (!cookie) {
          url = await ctx.downloadUrl(fid)
          cookie = true
          buffer = await fetchThumbBuffer(url)
        } else {
          throw err
        }
      }
      await fs.mkdir(thumbCacheDir(ctx.config), { recursive: true })
      await fs.writeFile(thumbCachePath(ctx.config, id), buffer).catch(() => {})
      res.status(200)
      res.setHeader('Content-Type', thumbType(buffer))
      res.setHeader('Cache-Control', 'private, max-age=86400')
      res.end(buffer)
    } catch (err) {
      ctx.rememberThumbFailure(id)
      log.warn(err, `Quark thumbnail failed for ${ctx.stableId(id)}`)
      if (!res.headersSent) {
        sendPlaceholder(res)
      }
    }
  }

  const streamMedia = async (req, res, id) => {
    await ctx.requireLogin()
    const fid = await ctx.resolveFid(id)
    const url = await ctx.downloadUrl(fid)
    await pipeRemote(req, res, url)
  }

  return { readThumbBuffer, streamThumb, streamMedia }
}
