import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { FaceRef } from '../library/faces'
import type { Person } from '../library/library-store'
import { faceStyle } from '../tonfotos/face-style'
import { ignoreFaces } from './face-actions'

const collageOf = (refs: FaceRef[]) => {
  const ranked = [...refs].sort((a, b) => (b.face.width * b.face.height) - (a.face.width * a.face.height)).slice(0, 16)
  const bigCount = Math.min(7, Math.max(1, Math.ceil(ranked.length / 2)))
  return ranked.map((ref, index) => ({ ref, size: index < bigCount ? 78 : 44 }))
}

export const KnowPersonDialog = ({ cluster, people, onClose, onName, onAssign }: {
  cluster: FaceRef[]
  people: Person[]
  onClose: () => void
  onName: () => void
  onAssign: (personId: string) => void
}) => {
  const navigate = useNavigate()
  const location = useLocation()
  const [picking, setPicking] = useState(false)
  const faces = collageOf(cluster)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const goToPhoto = () => {
    const ref = faces[0]?.ref || cluster[0]
    onClose()
    navigate(`/view/${ref.entry.shortId}`, { state: { listLocation: { pathname: location.pathname, search: location.search, hash: location.hash } } })
  }

  const nameThis = () => {
    if (!people.length) {
      onName()
      return
    }
    setPicking(true)
  }

  return (
    <div className="tf-know-dialog" onMouseDown={onClose}>
      <div className="tf-know-card" role="dialog" aria-label="你认识这个人吗？" onMouseDown={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') onClose() }}>
        <h3>{picking ? '这是谁？' : '你认识这个人吗？'}</h3>
        {picking ? (
          <div className="tf-know-people">
            {people.map(person => <button type="button" key={person.id} onClick={() => onAssign(person.id)}>{person.name}</button>)}
            <button type="button" onClick={onName}>新的人物…</button>
          </div>
        ) : (
          <div className="tf-know-faces">
            {faces.map(({ ref, size }) => (
              <div key={`${ref.entry.id}-${ref.faceIndex}`} className="tf-know-face" style={{ width: size, height: size, ...faceStyle(ref.entry, ref.face, size) }} />
            ))}
          </div>
        )}
        <div className="tf-know-actions">
          <button type="button" onClick={onClose}>取消</button>
          <span className="tf-know-gap" />
          <button type="button" onClick={goToPhoto}>转到照片</button>
          <button type="button" onClick={() => { ignoreFaces(cluster); onClose() }}>忽略</button>
          <button type="button" className="primary" onClick={nameThis}>这是…</button>
        </div>
      </div>
    </div>
  )
}
