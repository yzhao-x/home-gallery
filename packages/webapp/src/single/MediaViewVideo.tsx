import { useEffect, useRef, useState } from "react";

import { photosAssetId } from '../library/live-photo'
import { previewUrlForEntry } from '../utils/preview'
import { isQuarkEntry, quarkFidOf, quarkMediaUrl } from '../quark/quark-library'
import { usePreviewSize } from "./usePreviewSize";

const cloudVideoUrl = (media) => {
  const assetId = photosAssetId(media)
  const hasVideo = (media.files || []).some(item => item.type === 'video')
  if (media.type === 'video' && assetId && !hasVideo) {
    return `/api/library/photos-video/${assetId}`
  }
  return ''
}

const originalUrl = (media) => {
  if (isQuarkEntry(media)) {
    return quarkMediaUrl(quarkFidOf(media))
  }
  const file = (media.files || []).find(item => item.type === 'video') || media.files?.[0]
  if (!file?.index || !file.filename) {
    return ''
  }
  const filename = file.filename.split('/').map(encodeURIComponent).join('/')
  return `/api/sources/${encodeURIComponent(file.index)}/${filename}`
}

export const MediaViewVideo = (props) => {
  const { media } = props
  const { previews } = media
  const videoRef = useRef<HTMLVideoElement>(null)
  const [useOriginal, setUseOriginal] = useState(false)
  const cloudUrl = cloudVideoUrl(media)
  const [waiting, setWaiting] = useState(Boolean(cloudUrl))
  const [failed, setFailed] = useState(false)
  const [progress, setProgress] = useState('正在从「照片」读取视频…')
  const previewSize = usePreviewSize()
  const posterUrl = previewUrlForEntry(media, previewSize, true) || ''
  const videoPreview = (previews || []).find(preview => preview.includes('video-preview'))
  const previewUrl = videoPreview ? `/files/${videoPreview}` : ''
  const directSrc = useOriginal || !previewUrl ? originalUrl(media) : previewUrl
  const [cloudSrc, setCloudSrc] = useState('')
  const src = cloudUrl ? cloudSrc : directSrc

  useEffect(() => {
    if (!cloudUrl) {
      return
    }
    const controller = new AbortController()
    let objectUrl = ''
    setWaiting(true)
    setFailed(false)
    setCloudSrc('')
    setProgress('正在从「照片」读取视频…')
    const waitForExport = async () => {
      while (!controller.signal.aborted) {
        const status = await fetch(`${cloudUrl}/status`, { signal: controller.signal }).then(response => response.ok ? response.json() : null)
        if (status?.phase === 'ready') {
          return
        }
        if (status?.phase === 'missing' || status?.phase === 'failed') {
          throw new Error(status.phase)
        }
        setProgress(status?.phase === 'exporting' ? '正在从「照片」导出视频…' : '正在从「照片」读取视频…')
        await new Promise(resolve => setTimeout(resolve, 400))
      }
    }
    waitForExport()
      .then(() => fetch(cloudUrl, { signal: controller.signal }))
      .then(async response => {
        if (!response.ok) {
          throw new Error(String(response.status))
        }
        const total = Number(response.headers.get('content-length') || 0)
        if (!response.body || !total) {
          return response.blob()
        }
        const reader = response.body.getReader()
        const chunks: Uint8Array[] = []
        let received = 0
        while (true) {
          const { done, value } = await reader.read()
          if (done) {
            break
          }
          if (value) {
            chunks.push(value)
            received += value.length
            setProgress(`正在从「照片」读取视频… ${Math.min(100, Math.round(received / total * 100))}%`)
          }
        }
        return new Blob(chunks)
      })
      .then(blob => {
        objectUrl = URL.createObjectURL(blob)
        setCloudSrc(objectUrl)
        setWaiting(false)
      })
      .catch(() => {
        if (controller.signal.aborted) {
          return
        }
        setWaiting(false)
        setFailed(true)
      })
    return () => {
      controller.abort()
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
    }
  }, [cloudUrl])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !src) {
      return
    }
    video.play().catch(() => {})
  }, [src])

  return (
    <div className="tf-video-stage">
      {src
        ? <video
          key={src}
          ref={videoRef}
          src={src}
          poster={posterUrl}
          controls
          autoPlay
          playsInline
          onCanPlay={() => setWaiting(false)}
          onError={() => {
            if (cloudUrl) {
              setWaiting(false)
              setFailed(true)
              return
            }
            if (!useOriginal && originalUrl(media)) {
              setUseOriginal(true)
            }
          }}
        />
        : posterUrl && <img src={posterUrl} alt="" />}
      {waiting && <div className="tf-video-wait">{progress}</div>}
      {failed && <div className="tf-video-wait">没有从「照片」读出这支视频。</div>}
    </div>
  )
}
