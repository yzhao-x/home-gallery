import fs from 'fs/promises'
import path from 'path'
import { createHash, randomUUID } from 'crypto'
import { execFile } from 'child_process'

import Logger from '@home-gallery/logger'
import { writeJsonAtomic } from './json-file.js'
import { createQuarkAnalysis } from './quark-analysis.js'
import { createQuarkThumbs } from './quark-thumbs.js'
import {
  ALBUM_NAMES,
  CATALOG_TTL,
  CLIENT_ID,
  OPEN_API,
  SIGN_KEY,
  URL_TTL,
  analysisFile,
  catalogFile,
  isDir,
  isMedia,
  itemFid,
  itemName,
  mediaItem,
  sessionFile,
  stableId
} from './quark-util.js'

const log = Logger('server.api.library.quark')

const openBrowser = url => new Promise(resolve => {
  if (process.platform !== 'darwin') {
    resolve(false)
    return
  }
  execFile('open', [url], err => resolve(!err))
})

export const createQuarkService = (context) => {
  const { config } = context
  const file = sessionFile(config)
  let session = {
    accessToken: '',
    refreshToken: '',
    deviceId: '',
    userId: '',
    nickname: '',
    expiresAt: 0
  }
  let login = null
  const thumbs = new Map()
  const downloads = new Map()
  const latestFids = new Map()
  let catalogMemo = null
  let catalogPending = null
  const catalogPath = catalogFile(config)
  const analysisPath = analysisFile(config)
  const status = {
    loggedIn: false,
    nickname: ''
  }

  const saveSession = async () => {
    await writeJsonAtomic(file, session, false)
  }

  const loadSession = async () => {
    try {
      session = { ...session, ...JSON.parse(await fs.readFile(file, 'utf8')) }
    } catch (err) {
      if (err.code !== 'ENOENT') {
        log.warn(err, 'Failed to read Quark session')
      }
    }
  }

  const signedFetch = async (method, pathname, { query = {}, body } = {}) => {
    const tm = String(Date.now())
    const token = createHash('sha256').update(`${method}&${pathname}&${tm}&${SIGN_KEY}`).digest('hex')
    const params = new URLSearchParams({ req_id: randomUUID(), ...query })
    if (session.accessToken && !params.has('access_token')) {
      params.set('access_token', session.accessToken)
    }
    if (session.deviceId && !params.has('device_id')) {
      params.set('device_id', session.deviceId)
    }
    const response = await fetch(`${OPEN_API}${pathname}?${params}`, {
      method,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'x-pan-client-id': CLIENT_ID,
        'x-pan-tm': tm,
        'x-pan-token': token
      },
      body: body ? JSON.stringify(body) : undefined
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok || (data.status && data.status !== 0) || (data.errno && data.errno !== 0)) {
      const message = data.error_info || data.message || `夸克接口失败 ${response.status}`
      const error = new Error(message)
      error.code = data.errno
      throw error
    }
    return data
  }

  const refreshToken = async () => {
    if (!session.refreshToken) {
      return false
    }
    const data = await signedFetch('POST', '/agent/v1/oauth/access_token/rotate', {
      body: {
        refresh_token: session.refreshToken,
        device_id: session.deviceId
      }
    })
    const next = data.data || {}
    if (!next.access_token) {
      return false
    }
    session.accessToken = next.access_token
    session.refreshToken = next.refresh_token || session.refreshToken
    session.expiresAt = next.access_token_expires_at || next.access_token_expired_at || 0
    await saveSession()
    return true
  }

  const api = async (method, pathname, options = {}) => {
    try {
      return await signedFetch(method, pathname, options)
    } catch (err) {
      if (err.code === 31001 || /token/i.test(err.message || '')) {
        if (await refreshToken().catch(() => false)) {
          return signedFetch(method, pathname, options)
        }
        status.loggedIn = false
      }
      throw err
    }
  }

  const refreshAccount = async () => {
    if (!session.accessToken) {
      status.loggedIn = false
      status.nickname = ''
      return false
    }
    if (session.expiresAt && Date.now() > session.expiresAt - 60000) {
      await refreshToken().catch(() => false)
    }
    try {
      const data = await api('GET', '/open/v1/user/info')
      const info = data.data || {}
      session.nickname = info.nickname || info.user_name || session.nickname || '夸克用户'
      session.userId = info.user_id || session.userId
      status.loggedIn = true
      status.nickname = session.nickname
      await saveSession()
      return true
    } catch (err) {
      log.warn(err, 'Quark account check failed')
      status.loggedIn = false
      return false
    }
  }

  const listFolder = async (fid) => {
    const items = []
    let cursor = null
    while (true) {
      const body = {
        parent_fid: fid || '0',
        size: 100,
        sort: 'file_name:asc'
      }
      if (cursor) {
        body.query_cursor = cursor
      }
      const data = await api('POST', '/open/v1/file/list', { body })
      const payload = data.data || {}
      const list = payload.file_list || payload.list || []
      items.push(...list)
      if (payload.last_page || payload.lastPage || !list.length) {
        break
      }
      cursor = payload.next_query_cursor || payload.nextQueryCursor
      if (!cursor) {
        break
      }
    }
    return items
  }

  const findAlbumFolder = async () => {
    const root = await listFolder('0')
    const named = root.find(item => isDir(item) && ALBUM_NAMES.includes(itemName(item)))
    if (named) {
      return named
    }
    const search = await api('POST', '/agent/v1/file/search', {
      body: {
        search_type: 'mix',
        keyword: '相片',
        size: 20,
        category: 0,
        page: 1
      }
    }).catch(() => null)
    return (search?.data?.file_list || search?.data?.list || []).find(item => ALBUM_NAMES.includes(itemName(item)) && isDir(item)) || null
  }

  const mapPool = async (items, limit, fn) => {
    const out = new Array(items.length)
    let next = 0
    const workers = Array.from({ length: Math.min(limit, items.length) || 0 }, async () => {
      while (next < items.length) {
        const index = next++
        out[index] = await fn(items[index], index)
      }
    })
    await Promise.all(workers)
    return out
  }

  const rememberItem = (item) => {
    const fid = itemFid(item)
    if (!fid) {
      return
    }
    latestFids.set(stableId(fid), fid)
    if (item.thumbnail_url) {
      thumbs.set(fid, item.thumbnail_url)
      thumbs.set(stableId(fid), item.thumbnail_url)
    }
  }

  const rememberThumbs = (items) => {
    items.forEach(rememberItem)
  }

  const resolveFid = async (id) => {
    const raw = String(id || '')
    if (!raw) {
      throw new Error('没有指定文件')
    }
    const key = stableId(raw)
    if (latestFids.has(key)) {
      return latestFids.get(key)
    }
    if (raw.includes('|')) {
      latestFids.set(key, raw)
      return raw
    }
    await loadCatalog()
    if (latestFids.has(key)) {
      return latestFids.get(key)
    }
    throw new Error('没有找到这个文件')
  }

  const rememberCatalog = (data) => {
    const files = Array.isArray(data?.files) ? data.files : []
    const dirs = Array.isArray(data?.dirs) ? data.dirs : []
    files.forEach(file => {
      if (file?.fid) {
        latestFids.set(stableId(file.fid), file.fid)
      }
    })
    dirs.forEach(dir => {
      if (dir?.fid) {
        latestFids.set(stableId(dir.fid), dir.fid)
      }
    })
  }

  const saveCatalog = async (data) => {
    await writeJsonAtomic(catalogPath, { at: Date.now(), data }, false)
  }

  const loadDiskCatalog = async () => {
    try {
      const raw = JSON.parse(await fs.readFile(catalogPath, 'utf8'))
      const data = raw?.data && typeof raw.data === 'object' ? raw.data : raw
      if (Array.isArray(data?.files)) {
        catalogMemo = { at: raw.at || 0, data: { ...data, files: data.files, dirs: Array.isArray(data.dirs) ? data.dirs : [] } }
        rememberCatalog(catalogMemo.data)
      }
    } catch (err) {
      if (err.code !== 'ENOENT') {
        log.warn(err, 'Failed to read Quark catalog cache')
      }
    }
  }

  const requireLogin = async () => {
    await ready
    if (!await refreshAccount()) {
      throw new Error('请先登录夸克网盘')
    }
  }

  const fileInfo = async (fid) => {
    const data = await api('GET', '/open/v1/file/info', {
      query: { fid, fetch_full_path: '1' }
    })
    const info = data.data || {}
    if (info.thumbnail_url) {
      thumbs.set(fid, info.thumbnail_url)
    }
    return info
  }

  const downloadUrl = async (fid) => {
    const cached = downloads.get(fid)
    if (cached && cached.expires > Date.now()) {
      return cached.url
    }
    const data = await api('POST', '/open/v1/file/get_download_url', {
      body: { fid }
    })
    const url = data?.data?.download_url
    if (!url) {
      throw new Error('没有拿到文件地址')
    }
    downloads.set(fid, { url, expires: Date.now() + URL_TTL })
    return url
  }

  const failedThumbs = new Map()
  const THUMB_COOLDOWN_MS = 10 * 60 * 1000
  const rememberThumbFailure = (id) => {
    failedThumbs.set(stableId(id), Date.now() + THUMB_COOLDOWN_MS)
  }
  const thumbCoolingDown = (id) => {
    const until = failedThumbs.get(stableId(id))
    return Boolean(until && until > Date.now())
  }

  const thumbService = createQuarkThumbs({
    config,
    thumbs,
    accessToken: () => session.accessToken,
    resolveFid,
    fileInfo,
    rememberItem,
    downloadUrl,
    requireLogin,
    thumbCoolingDown,
    rememberThumbFailure,
    stableId
  })

  const analysisService = createQuarkAnalysis({
    analysisPath,
    readThumbBuffer: thumbService.readThumbBuffer,
    catalogFiles: () => catalogMemo?.data?.files || [],
    mapPool
  })

  const walkCatalog = async () => {
    const album = await findAlbumFolder()
    if (!album) {
      throw new Error('没有找到夸克网盘里的「相片」文件夹')
    }
    rememberItem(album)
    const files = []
    const dirs = []
    const walk = async (fid, relative) => {
      const items = await listFolder(fid)
      rememberThumbs(items)
      dirs.push({
        fid,
        name: relative.split('/').pop(),
        path: relative
      })
      items.filter(isMedia).forEach(item => {
        files.push({
          ...mediaItem(item),
          path: relative,
          folderFid: fid
        })
      })
      const children = items.filter(isDir)
      await mapPool(children, 4, child => walk(itemFid(child), `${relative}/${itemName(child)}`))
    }
    await walk(itemFid(album), itemName(album))
    const data = {
      name: '夸克网盘',
      album: itemName(album),
      dirs,
      files
    }
    catalogMemo = { at: Date.now(), data }
    await saveCatalog(data).catch(err => log.warn(err, 'Failed to save Quark catalog cache'))
    analysisService.startAnalysis().catch(err => log.warn(err, 'Failed to start Quark analysis'))
    return data
  }

  const refreshCatalog = () => {
    if (catalogPending) {
      return catalogPending
    }
    catalogPending = walkCatalog().finally(() => {
      catalogPending = null
    })
    return catalogPending
  }

  const loadCatalog = async () => {
    await requireLogin()
    if (!catalogMemo?.data) {
      await loadDiskCatalog()
    }
    if (!Object.keys(analysisService.analysis.items).length) {
      await analysisService.loadAnalysis()
    }
    if (catalogMemo?.data) {
      if (Date.now() - catalogMemo.at >= CATALOG_TTL) {
        refreshCatalog().catch(err => log.warn(err, 'Failed to refresh Quark catalog'))
      } else {
        analysisService.startAnalysis().catch(() => {})
      }
      return { ...catalogMemo.data, cached: true, stale: Date.now() - catalogMemo.at >= CATALOG_TTL }
    }
    return refreshCatalog()
  }

  const waitTask = async (taskId) => {
    for (let i = 0; i < 20; i++) {
      const data = await api('POST', '/open/v1/task/query', {
        body: { task_id: taskId }
      }).catch(() => null)
      const state = data?.data?.status
      if (state === 2 || data?.data?.finish) {
        return true
      }
      if (state === 3) {
        throw new Error('夸克网盘没有完成删除')
      }
      await new Promise(resolve => setTimeout(resolve, 300))
    }
    throw new Error('夸克网盘删除超时')
  }

  const inPhotoAlbum = async (info) => {
    let parentFid = info.parent_fid
    for (let i = 0; i < 20 && parentFid && parentFid !== '0'; i++) {
      const parent = await fileInfo(parentFid)
      if (ALBUM_NAMES.includes(itemName(parent))) {
        return true
      }
      parentFid = parent.parent_fid
    }
    return false
  }

  const ready = loadSession()
    .then(() => Promise.all([loadDiskCatalog(), analysisService.loadAnalysis()]))
    .then(() => refreshAccount())
    .catch(() => false)

  return {
    async status() {
      await ready
      if (session.accessToken && !status.loggedIn) {
        await refreshAccount().catch(() => false)
      }
      if (!catalogMemo?.data) {
        await loadDiskCatalog().catch(() => {})
      }
      if (!Object.keys(analysisService.analysis.items || {}).length) {
        await analysisService.loadAnalysis().catch(() => {})
      }
      return {
        ...status,
        catalogCount: catalogMemo?.data?.files?.length || 0,
        analysisDone: Object.keys(analysisService.analysis.items || {}).length,
        analysisTotal: catalogMemo?.data?.files?.length || 0
      }
    },
    async startLogin() {
      const data = await signedFetch('POST', '/agent/v1/get_authorize_page_url', {
        body: {
          client_device_id: session.deviceId || 'home-gallery-mac',
          device_name: 'Home Gallery',
          agent_id: 'home-gallery',
          client_id: CLIENT_ID,
          work_dir: path.dirname(file)
        }
      })
      const info = data.data || {}
      if (!info.authorize_page_url || !info.page_code) {
        throw new Error('没有拿到夸克授权页')
      }
      session.deviceId = info.device_id || session.deviceId
      login = {
        pageCode: info.page_code,
        authorizeUrl: info.authorize_page_url,
        started: Date.now()
      }
      await openBrowser(info.authorize_page_url)
      return {
        authorizeUrl: info.authorize_page_url
      }
    },
    async pollLogin() {
      if (status.loggedIn) {
        return { status: 'ok', nickname: status.nickname }
      }
      if (!login) {
        return { status: 'idle' }
      }
      if (Date.now() - login.started > 300000) {
        login = null
        return { status: 'expired' }
      }
      const data = await signedFetch('GET', '/agent/v1/oauth/get_aac_by_pagecode', {
        query: { page_code: login.pageCode }
      })
      const code = data?.data?.agent_auth_code
      const state = data?.data?.status
      if (!code) {
        if (state === 'expired' || state === 2) {
          login = null
          return { status: 'expired' }
        }
        return { status: 'pending' }
      }
      const tokenData = await signedFetch('GET', '/agent/v1/oauth/agent_auth_code', {
        query: { agent_auth_code: code }
      })
      const tokens = tokenData.data || {}
      if (!tokens.access_token) {
        throw new Error('授权成功，但没有拿到登录凭证')
      }
      session.accessToken = tokens.access_token
      session.refreshToken = tokens.refresh_token || ''
      session.deviceId = tokens.device_id || session.deviceId
      session.userId = tokens.user_id || ''
      session.expiresAt = tokens.access_token_expires_at || 0
      login = null
      await saveSession()
      if (!await refreshAccount()) {
        throw new Error('授权成功，但没有完成登录')
      }
      return { status: 'ok', nickname: status.nickname }
    },
    async logout() {
      session = {
        accessToken: '',
        refreshToken: '',
        deviceId: session.deviceId,
        userId: '',
        nickname: '',
        expiresAt: 0
      }
      login = null
      thumbs.clear()
      downloads.clear()
      latestFids.clear()
      catalogMemo = null
      catalogPending = null
      analysisService.reset()
      status.loggedIn = false
      status.nickname = ''
      await fs.unlink(file).catch(() => {})
      return this.status()
    },
    async browse(fid) {
      await requireLogin()
      let folderFid = fid
      let folderName = '相片'
      if (!folderFid) {
        const album = await findAlbumFolder()
        if (!album) {
          throw new Error('没有找到夸克网盘里的「相片」文件夹')
        }
        folderFid = itemFid(album)
        folderName = itemName(album)
      }
      const items = await listFolder(folderFid)
      rememberThumbs(items)
      return {
        fid: folderFid,
        name: folderName,
        dirs: items.filter(isDir).map(item => ({
          fid: itemFid(item),
          name: itemName(item)
        })),
        files: items.filter(isMedia).map(mediaItem)
      }
    },
    async catalog() {
      return loadCatalog()
    },
    async analysisStatus() {
      await requireLogin()
      if (catalogMemo?.data) {
        analysisService.startAnalysis().catch(() => {})
      }
      const files = catalogMemo?.data?.files || []
      const done = files.filter(file => analysisService.analysis.items[stableId(file.fid)]).length
      return {
        active: analysisService.analysis.active || Boolean(analysisService.pending()),
        done,
        total: files.length,
        items: analysisService.analysis.items
      }
    },
    async analysisProgress() {
      const status = await this.analysisStatus()
      return {
        active: status.active,
        done: status.done,
        total: status.total
      }
    },
    streamThumb: thumbService.streamThumb,
    streamMedia: thumbService.streamMedia,
    async remove(id) {
      await requireLogin()
      if (!id) {
        throw new Error('没有指定要删除的文件')
      }
      const fid = await resolveFid(id)
      const info = await fileInfo(fid)
      if (isDir(info) || !isMedia(info)) {
        throw new Error('只能删除夸克相片里的照片或视频')
      }
      if (!await inPhotoAlbum(info)) {
        throw new Error('只能删除「相片」里的文件')
      }
      const data = await api('POST', '/open/v1/file/delete', {
        body: {
          action_type: 1,
          fid_list: [fid]
        }
      })
      const result = data.data || {}
      if (!result.finish && result.task_id) {
        await waitTask(result.task_id)
      }
      thumbs.delete(fid)
      thumbs.delete(stableId(fid))
      downloads.delete(fid)
      latestFids.delete(stableId(fid))
      delete analysisService.analysis.items[stableId(fid)]
      if (catalogMemo?.data?.files) {
        catalogMemo = {
          ...catalogMemo,
          data: {
            ...catalogMemo.data,
            files: catalogMemo.data.files.filter(file => stableId(file.fid) !== stableId(fid))
          }
        }
        saveCatalog(catalogMemo.data).catch(() => {})
        analysisService.saveAnalysis().catch(() => {})
      }
      return { ok: true, fid }
    }
  }
}
