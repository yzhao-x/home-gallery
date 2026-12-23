import { useEntryStore } from '../store/entry-store'
import { previewUrlForEntry } from '../utils/preview'
import { useUiStore } from '../tonfotos/ui-store'

export const CompareView = () => {
  const compareIds = useUiStore(state => state.compareIds)
  const setCompareIds = useUiStore(state => state.setCompareIds)
  const id2Entries = useEntryStore(state => state.id2Entries)
  if (compareIds.length !== 2) {
    return null
  }
  const photos = compareIds.map(id => id2Entries[id]).filter(Boolean)
  if (photos.length !== 2) {
    return null
  }
  return (
    <div className="tf-compare" onClick={() => setCompareIds([])}>
      <div className="tf-compare-bar" onClick={event => event.stopPropagation()}>
        <strong>对比两张</strong>
        <button type="button" className="tf-header-button" onClick={() => setCompareIds([])}>关闭</button>
      </div>
      <div className="tf-compare-pair" onClick={event => event.stopPropagation()}>
        {photos.map(entry => (
          <figure key={entry.id}>
            <img src={previewUrlForEntry(entry, 800)} alt="" style={entry.rotation ? { transform: `rotate(${entry.rotation}deg)` } : undefined} />
            <figcaption>{(entry.files?.[0]?.filename || '').split('/').pop()} · {entry.date?.slice(0, 19).replace('T', ' ') || '没有日期'}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  )
}
