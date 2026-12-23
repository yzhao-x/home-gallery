import { useLibraryStore } from './library-store'

const percentOf = (done: number, total: number) => {
  if (!total || total < 0) {
    return null
  }
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)))
}

export const ImportProgress = ({ line = false }: { line?: boolean }) => {
  const progress = useLibraryStore(state => state.status.progress)
  const entries = useLibraryStore(state => state.status.entries)
  if (!progress?.active) {
    return null
  }
  const percent = progress.overallTotal
    ? percentOf(progress.overallDone || 0, progress.overallTotal)
    : percentOf(progress.done, progress.total)
  if (line) {
    return (
      <div className="h-0.5 bg-white/10" title={progress.message}>
        <div className="h-full bg-white/70" style={{ width: `${percent ?? 30}%` }} />
      </div>
    )
  }
  return (
    <div>
      <div className="h-1 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full rounded-full bg-white/80 ${percent == null ? 'w-1/3 animate-pulse' : ''}`} style={percent == null ? undefined : { width: `${percent}%` }} />
      </div>
      <div className="mt-2 text-[13px] text-white/70">{progress.message}</div>
      <div className="mt-1 text-[12px] text-white/35">图库目前 {entries || 0} 张，新照片会陆续出现在「照片」里</div>
    </div>
  )
}
