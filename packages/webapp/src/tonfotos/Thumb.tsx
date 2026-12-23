import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { Entry } from '../store/entry'
import { previewUrlForEntry } from '../utils/preview'

const videoPreviewUrl = (entry: Entry) => {
  const preview = (entry.previews || []).find(item => item.includes('video-preview'))
  return preview ? `/files/${preview}` : ''
}

export const Thumb = ({ entry, src, size, selected, eager = false }: { entry: Entry, src: string, size: CSSProperties, selected: boolean, eager?: boolean }) => {
  const live = entry.live
  const clip = live?.video || (entry.type === 'video' ? videoPreviewUrl(entry) : '')
  const boxRef = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [frame, setFrame] = useState(0)
  const [ready, setReady] = useState(false)
  const quark = Boolean(entry.id?.startsWith('quark:'))
  const preview = previewUrlForEntry(entry, 128)
  useEffect(() => {
    setReady(false)
    setFailed(false)
  }, [src])
  useEffect(() => {
    if (!quark) {
      return
    }
    const timer = window.setInterval(() => {
      setFailed(false)
      setRetry(value => value + 1)
    }, 10 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [quark])
  useEffect(() => {
    if (!hover || !live?.frames || live.video) {
      return
    }
    const id = window.setInterval(() => setFrame(index => (index + 1) % (live.frames?.length || 1)), 90)
    return () => window.clearInterval(id)
  }, [hover, live])
  const baseSrc = hover && live?.frames ? live.frames[frame] : src
  const frameSrc = failed || !baseSrc ? '' : `${baseSrc}${baseSrc.startsWith('data:') ? '' : `${baseSrc.includes('?') ? '&' : '?'}r=${retry}`}`
  const previewSrc = preview && preview !== baseSrc && !preview.startsWith('data:') ? preview : ''
  const playing = Boolean(clip && hover)
  return (
    <div
      ref={boxRef}
      className="tf-photo"
      data-selected={selected ? '' : undefined}
      data-empty={failed || !src ? '' : undefined}
      style={{
        ...size,
        overflow: 'hidden',
        backgroundImage: previewSrc && !ready ? `url('${previewSrc}')` : undefined,
        backgroundSize: 'cover',
        backgroundPosition: 'center'
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {failed || !src
        ? <span className="tf-photo-miss">{quark ? '网盘照片' : '暂无预览'}</span>
        : <img src={frameSrc} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" fetchPriority={eager ? 'high' : 'low'} draggable={false} onLoad={() => setReady(true)} onError={() => setFailed(true)} style={{ opacity: previewSrc && !ready ? 0 : 1, ...(entry.rotation ? { transform: `rotate(${entry.rotation}deg)` } : {}) }} />}
      {playing && <video src={clip} muted autoPlay loop playsInline />}
      {live && <span className="tf-live-badge">实况</span>}
    </div>
  )
}
