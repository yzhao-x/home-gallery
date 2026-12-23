import path from 'path'

export const OPEN_API = 'https://open-api-drive.quark.cn'
export const CLIENT_ID = 'third_party_agent'
export const SIGN_KEY = 'cf134812e2de4032bd1cb7c3727e84b3'
export const MEDIA_EXT = new Set('jpg,jpeg,jpe,jfif,png,gif,webp,avif,heic,heif,tif,tiff,bmp,dng,cr2,cr3,nef,arw,orf,raf,rw2,mp4,mov,m4v,avi,mkv,webm'.split(','))
export const ALBUM_NAMES = ['相片', '相册备份', '相册', '照片']
export const URL_TTL = 8 * 60 * 1000
export const CATALOG_TTL = 10 * 60 * 1000
export const FACE_API = 'http://127.0.0.1:3001'
export const ANALYSIS_CONCURRENCY = 2
export const THUMB_PLACEHOLDER = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240"><rect width="320" height="240" fill="#2c2c30"/><text x="160" y="126" text-anchor="middle" fill="#9a9a9e" font-size="18" font-family="sans-serif">网盘照片</text></svg>`)

export const sessionFile = config => path.join(path.dirname(config.events.file), 'quark-session.json')
export const catalogFile = config => path.join(path.dirname(config.events.file), 'quark-catalog.json')
export const analysisFile = config => path.join(path.dirname(config.events.file), 'quark-analysis.json')
export const thumbCacheDir = config => path.join(path.dirname(config.storage?.dir || path.dirname(config.events.file)), 'quark-thumbs')

export const extOf = name => path.extname(name || '').slice(1).toLowerCase()
export const itemName = item => item.filename || item.file_name || ''
export const itemFid = item => item.fid || item.file_id || ''
export const stableId = fid => {
  const value = String(fid || '')
  const pos = value.lastIndexOf('|')
  return pos >= 0 ? value.slice(pos + 1) : value
}
export const isDir = item => item.dir === true || Number(item.file_type) === 0 || item.category === 0 && !extOf(itemName(item))
export const isMedia = item => {
  if (isDir(item)) {
    return false
  }
  if (item.category === 3 || item.category === 1) {
    return true
  }
  return MEDIA_EXT.has(extOf(itemName(item)))
}

export const mediaItem = item => ({
  fid: itemFid(item),
  name: itemName(item),
  size: item.size || 0,
  video: item.category === 1 || ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm'].includes(extOf(itemName(item))),
  width: item.image_info?.width || 0,
  height: item.image_info?.height || 0,
  shotAt: item.l_shot_at || item.created_at || 0,
  address: item.shoot_address || ''
})

export const thumbType = (data) => {
  if (data?.[0] === 0x89 && data?.[1] === 0x50) {
    return 'image/png'
  }
  if (data?.slice(0, 4).toString() === 'RIFF') {
    return 'image/webp'
  }
  if (data?.slice(0, 3).toString() === 'GIF') {
    return 'image/gif'
  }
  return 'image/jpeg'
}

export const thumbCachePath = (config, id) => path.join(thumbCacheDir(config), `${stableId(id).replace(/[^a-zA-Z0-9._-]/g, '_')}.jpg`)

export const quarkCookie = (accessToken) => ({ Cookie: `x_pan_client_id=${CLIENT_ID}; x_pan_access_token=${accessToken}` })

export const facesOf = (payload) => {
  const width = payload?.width || 1
  const height = payload?.height || 1
  return (payload?.data || [])
    .filter(face => (face.alignedRect?.score || 0) >= 0.6)
    .map(face => {
      const box = face.alignedRect?.box || {}
      return {
        age: 0,
        gender: 'unknown',
        expressions: [],
        x: +((box.x || 0) / width).toFixed(3),
        y: +((box.y || 0) / height).toFixed(3),
        width: +((box.width || 0) / width).toFixed(2),
        height: +((box.height || 0) / height).toFixed(2),
        descriptor: (face.descriptor || []).map(value => +Number(value).toFixed(4))
      }
    })
}
