import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export type TimelineEvent = { count: number, year: number, time: number }

const SCALE = 2
const RIGHT = 12 * SCALE
const LEFT = 12 * SCALE
const PAD = 10 * SCALE
const YEAR_GAP = 20 * SCALE
const YEAR_BAND = 15 * SCALE
const YEAR_FONT = 14 * SCALE
const CURSOR = 1 * SCALE
const DATE_FONT = 14 * SCALE
const ARROW = 20 * SCALE
const PILL = 85 * SCALE
const PILL_INSET = 7 * SCALE
const BAR_MAX = 65 * SCALE
const BAR = 1 * SCALE
const MAX_STEP = 4 * SCALE

const stepFor = (height: number, count: number) => {
  if (!count) {
    return MAX_STEP
  }
  return Math.min((height - 2 * PAD) / count, MAX_STEP)
}

export const Timeline = ({ events, current, onPick }: { events: TimelineEvent[], current: number, onPick: (index: number) => void }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [hover, setHover] = useState<number | undefined>(undefined)

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const measure = () => setSize({ width: canvas.clientWidth * SCALE, height: canvas.clientHeight * SCALE })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !size.width || !size.height) {
      return
    }
    canvas.width = size.width
    canvas.height = size.height
    const W = size.width
    const H = size.height
    const ctx = canvas.getContext('2d', { alpha: true })!
    ctx.clearRect(0, 0, W, H)
    if (!events.length) {
      return
    }
    const step = stepFor(H, events.length)

    let max = 0
    let mean = 0
    events.forEach(event => {
      max = Math.max(max, event.count)
      mean += event.count
    })
    mean /= events.length
    const logMean = Math.log(Math.max(mean, 2))

    ctx.fillStyle = 'rgb(133,140,152)'
    let y = PAD
    let rowStart = y
    let bucketEvents = 0
    let bucketCount = 0
    for (let i = 0; i < events.length; i++) {
      if (Math.floor(y / (2 * BAR)) !== Math.floor(rowStart / (2 * BAR))) {
        const length = Math.log(bucketCount / bucketEvents) * BAR_MAX / logMean
        ctx.fillRect(W - RIGHT - length, Math.floor(y), length, BAR)
        rowStart = y
        bucketEvents = 0
        bucketCount = 0
      }
      bucketCount += events[i].count
      bucketEvents++
      y += step
    }
    if (bucketEvents) {
      const length = Math.log(bucketCount / bucketEvents) * BAR_MAX / logMean
      ctx.fillRect(W - RIGHT - length, Math.floor(y), length, BAR)
    }

    ctx.font = `bold ${YEAR_FONT}px sans-serif`
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'end'
    const label = (year: number, at: number, last: { y: number }) => {
      const yy = 2 * Math.floor(at / 2)
      if (last.y + YEAR_GAP >= yy) {
        return
      }
      ctx.fillStyle = 'rgba(41,41,45,.7)'
      ctx.fillRect(0, yy - YEAR_BAND / 2 - 1, W, YEAR_BAND)
      ctx.fillStyle = 'white'
      ctx.fillText(String(year), W - RIGHT, yy)
      last.y = yy
    }
    const last = { y: -Infinity }
    y = PAD
    let year = events[0].year
    for (let i = 0; i < events.length; i++) {
      if (events[i].year !== year) {
        label(year, y, last)
        year = events[i].year
      }
      y += step
    }
    label(year, Math.min(y, H - YEAR_BAND / 2), last)

    ctx.fillStyle = 'rgb(253,79,88)'
    const cursorY = PAD + step * Math.max(0, current)
    ctx.fillRect(LEFT, cursorY - CURSOR / 2, W - LEFT - RIGHT, CURSOR)

    if (hover !== undefined) {
      const tipX = W - RIGHT
      const tipY = PAD + step * hover
      ctx.beginPath()
      ctx.moveTo(tipX, tipY)
      ctx.lineTo(tipX - ARROW, tipY - ARROW / 2)
      ctx.lineTo(tipX - ARROW - PILL, tipY - ARROW / 2)
      ctx.lineTo(tipX - ARROW - PILL, tipY + ARROW / 2)
      ctx.lineTo(tipX - ARROW, tipY + ARROW / 2)
      ctx.lineTo(tipX, tipY)
      ctx.fill()
      ctx.font = `bold ${DATE_FONT}px sans-serif`
      ctx.fillStyle = 'white'
      ctx.textAlign = 'end'
      ctx.fillText(new Date(events[hover].time).toLocaleDateString(), W - RIGHT - ARROW - PILL_INSET, tipY)
    }
  }, [events, current, hover, size])

  const indexAt = (offsetY: number) => {
    const step = stepFor(size.height, events.length)
    const index = Math.round((offsetY * SCALE - PAD) / step)
    return Math.min(events.length - 1, Math.max(0, index))
  }

  return (
    <canvas
      ref={canvasRef}
      onMouseMove={event => events.length && setHover(indexAt(event.nativeEvent.offsetY))}
      onMouseLeave={() => setHover(undefined)}
      onMouseDown={event => {
        event.preventDefault()
        if (events.length) {
          onPick(indexAt(event.nativeEvent.offsetY))
        }
      }}
    />
  )
}
