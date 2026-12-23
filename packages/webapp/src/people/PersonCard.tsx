import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLibraryStore, type Person, type RelationKind } from '../library/library-store'

const relationLabel: Record<RelationKind, string> = {
  parent: '父母',
  child: '子女',
  partner: '伴侣',
  sibling: '兄弟姐妹',
  other: '其他'
}

const inverseKind: Record<RelationKind, RelationKind> = {
  parent: 'child',
  child: 'parent',
  partner: 'partner',
  sibling: 'sibling',
  other: 'other'
}

export const PersonCard = ({ person, people }: { person: Person, people: Person[] }) => {
  const update = useLibraryStore(state => state.update)
  const [otherId, setOtherId] = useState('')
  const [kind, setKind] = useState<RelationKind>('parent')

  const setBio = (bio: string) => {
    update(data => ({ ...data, people: data.people.map(item => item.id === person.id ? { ...item, bio } : item) }))
  }

  const addRelation = () => {
    const target = otherId || people.find(item => item.id !== person.id)?.id
    if (!target || target === person.id) {
      return
    }
    update(data => ({
      ...data,
      people: data.people.map(item => {
        if (item.id === person.id && !item.relations.some(relation => relation.personId === target)) {
          return { ...item, relations: [...item.relations, { personId: target, kind }] }
        }
        if (item.id === target && !item.relations.some(relation => relation.personId === person.id)) {
          return { ...item, relations: [...item.relations, { personId: person.id, kind: inverseKind[kind] }] }
        }
        return item
      })
    }))
  }

  return (
    <div className="tf-person-card">
      <div>
        <div className="tf-person-card-title">人物资料</div>
        <textarea placeholder="备注、生卒年、住址、故事……" value={person.bio} onChange={event => setBio(event.target.value)} />
      </div>
      <div>
        <div className="tf-person-card-title">亲属关系</div>
        <ul>
          {person.relations.map(relation => {
            const other = people.find(item => item.id === relation.personId)
            return <li key={relation.personId}>{relationLabel[relation.kind]}：{other ? <Link to={`/people/${other.id}`}>{other.name}</Link> : '已删除'}</li>
          })}
          {!person.relations.length && <li style={{ opacity: .5 }}>还没有记录亲属。</li>}
        </ul>
        {people.length > 1 && (
          <div style={{ display: 'flex', gap: 6 }}>
            <select value={otherId} onChange={event => setOtherId(event.target.value)}>
              {people.filter(item => item.id !== person.id).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <select value={kind} onChange={event => setKind(event.target.value as RelationKind)}>
              {Object.entries(relationLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <button type="button" className="tf-header-button" style={{ margin: 0 }} onClick={addRelation}>添加</button>
          </div>
        )}
      </div>
    </div>
  )
}
