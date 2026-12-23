import * as React from "react";
import { useState, useEffect, useRef, useMemo } from "react";

import { previewUrlForEntry } from '../utils/preview'
import { isQuarkEntry, quarkFidOf, quarkMediaUrl, quarkThumbUrl } from '../quark/quark-library'
import { usePreviewSize } from "./usePreviewSize";
import { useClientRect } from '../utils/useClientRect'
import { MediaAnnotations } from "./MediaAnnotations";
import { useAppConfig } from "../config/useAppConfig";

type MediaPreview = {
  size: number
  url: string
}

export const MediaViewImage = (props) => {
  const imgRef = useRef<HTMLImageElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const appConfig = useAppConfig()

  const { media, prev, next, showAnnotations, zoomFactor = 1 } = props;
  const previewSize = usePreviewSize()
  const smallUrl = previewUrlForEntry(props.media, previewSize / 4) || ''
  const stageRect = useClientRect(stageRef)
  const rotation = media.rotation || 0
  const sideways = rotation % 180 !== 0
  const imageStyle = rotation ? {
    translate: 'none',
    transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
    ...(sideways && stageRect?.width && stageRect?.height ? { width: stageRect.height, height: stageRect.width, maxWidth: 'none', maxHeight: 'none' } : {})
  } : undefined

  const downloadableIndices = useMemo(() => {
    const indices = appConfig.sources?.filter(s => s.downloadable && s.indexName).map(s => s.indexName) || []
    return indices as string[]
  }, [appConfig])

  const imgRect = useClientRect(imgRef);
  const src = useZoomableSrc(imgRect, media, downloadableIndices, zoomFactor, smallUrl)
  usePrevNextLoading(prev, next, imgRect)

  return (
    <>
      <div ref={stageRef} className="relative w-full h-full">
        <img ref={imgRef} className="absolute object-contain w-full h-full -translate-x-1/2 -translate-y-1/2 top-1/2 left-1/2" src={smallUrl} style={imageStyle} />
        <img className="absolute object-contain w-full h-full -translate-x-1/2 -translate-y-1/2 top-1/2 left-1/2" src={src} style={imageStyle} />
        {media.live && <LivePhotoStage media={media} />}
        {showAnnotations && <MediaAnnotations media={props.media} imgRef={imgRef} src={src} />}
      </div>
    </>
  )
}

const LivePhotoStage = ({ media }) => {
  const [frame, setFrame] = useState(0)
  useEffect(() => {
    const frames = media.live?.frames || []
    if (media.live?.video || frames.length < 2) {
      return
    }
    const id = window.setInterval(() => setFrame(index => (index + 1) % frames.length), 90)
    return () => window.clearInterval(id)
  }, [media.id, media.live])
  return (
    <>
      {media.live?.video
        ? <video className="tf-live-stage" src={media.live.video.startsWith('/') ? media.live.video : `/${media.live.video}`} muted autoPlay loop playsInline />
        : media.live?.frames && <img className="tf-live-stage" src={media.live.frames[frame]} alt="" />}
      <span className="tf-live-badge">实况</span>
    </>
  )
}

function getMediaPreviews(media, downloadableIndices: string[] = []) {
  if (isQuarkEntry(media)) {
    const fid = quarkFidOf(media)
    return [
      { size: 320, url: quarkThumbUrl(fid) },
      { size: Math.max(media.width || 1, media.height || 1, 1600), url: quarkMediaUrl(fid) }
    ]
  }
  const mediaPreviews: MediaPreview[] = media.previews.reduce((result: MediaPreview[], url: string) => {
    const match = url.match(/image-preview-(\d+)\./)
    if (!match) {
      return result
    }
    const size = +match[1]
    const hasSize = !!result.find(preview => preview.size == size)
    if (!hasSize) {
      result.push({size: +match[1], url: `files/${url}`})
    }
    return result
  }, [] as MediaPreview[])

  if (downloadableIndices.length) {
    const file = media.files.find(file => file.type == 'image' && downloadableIndices.includes(file.index))
    if (file) {
      const size = Math.max(media.height, media.width)
      mediaPreviews.push({size, url: `api/sources/${file.index}/${file.filename}`})
    }
  }

  mediaPreviews.sort((a, b) => a.size - b.size)
  return mediaPreviews
}

function getRequiredMediaPreview(previews: MediaPreview[], requiredSize: number) {
  if (previews.length == 0) {
    return null
  }
  const preview = previews.find(p => p.size >= requiredSize)
  if (preview) {
    return preview
  }

  return previews[previews.length - 1]
}

function getRequiredSize(rect: {width: number, height: number}, media: {width: number, height: number}, zoomFactor: number = 1) {
  const rectRatio = rect.width / rect.height
  const mediaRatio = media.width / media.height

  let rectScale: number // scale factor for image to fit into rect
  if (rectRatio > mediaRatio) {
    rectScale = rect.height / media.height
  } else {
    rectScale = rect.width / media.width
  }

  const scale = rectScale * zoomFactor * (window.devicePixelRatio || 1)
  let requiredSize: number
  if (mediaRatio > 1) { // landscape
    requiredSize = media.width * scale
  } else { // portrait
    requiredSize = media.height * scale
  }

  return requiredSize
}

function useZoomableSrc(imgRect: DOMRect | null, media: any, downloadableIndices: string[], zoomFactor, initialSrc: string) {
  const [src, setSrc] = useState(initialSrc)

  useEffect(() => {
    if (!imgRect || !media?.width || !media?.height) {
      return
    }

    const requiredSize = getRequiredSize(imgRect, media, zoomFactor)
    const previews = getMediaPreviews(media, downloadableIndices)
    const preview = getRequiredMediaPreview(previews, requiredSize)
    if (!preview || preview.url == src) {
      return
    }

    function handleLoad() {
      if (!preview) {
        return
      }
      setSrc(preview.url)
    }

    const img = new Image()
    img.addEventListener('load', handleLoad)
    img.src = preview.url

    return () => {
      img.removeEventListener('load', handleLoad)
    }
  }, [imgRect, media, zoomFactor]);

  return src
}

function usePrevNextLoading(prev, next, imgRect) {
  useEffect(() => {
    if (!imgRect) {
      return
    }

    function loadPreview(media) {
      if (!media) {
        return
      }

      const requiredSize = getRequiredSize(imgRect, media)
      const previews = getMediaPreviews(media)
      const preview = getRequiredMediaPreview(previews, requiredSize)

      if (preview) {
        const img = new Image()
        img.src = preview.url
      }
    }

    loadPreview(prev)
    loadPreview(next)
  }, [prev, next, imgRect])
}
