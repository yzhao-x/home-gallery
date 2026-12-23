import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useEntryStore } from '../store/entry-store'
import { allFaces, BATCH_CONFIRM_MIN, clusterCacheKey, indexMarks, markKey, readClusterCache, readLatestClusterCache, suggestionsByPerson, unnamedClusters, writeClusterCache, type FaceRef } from '../library/faces'
import { isWeakFace, matchCacheKey, matchFacesInBackground, readMatchCache, writeMatchCache, type FaceSuggestion } from '../library/face-match'
import { newId, useLibraryStore, type Person } from '../library/library-store'
import { Reel, type ReelGroup, type ReelHandle, type ReelItem } from '../tonfotos/Reel'
import { faceStyle } from '../tonfotos/face-style'
import { askName } from '../tonfotos/NameDialog'
import { useUiStore } from '../tonfotos/ui-store'
import { showMenu } from '../tonfotos/Menu'
import { ChevronRightIcon, PersonBoxIcon, PlusCircleIcon, UserBigIcon, UserIcon } from '../tonfotos/icons'
import { getQuarkAnalysis, subscribeQuarkAnalysis } from '../quark/quark-library'
import { localDate } from '../utils/local-date'
import { playSlideshow } from '../library/slideshow'
import { autoConfirmHighFacesInBackground, confirmFaces, ignoreFaces, rejectFace, rejectFaces } from './face-actions'
import { KnowPersonDialog } from './KnowPersonDialog'
import { PersonCard } from './PersonCard'

export const People = () => {
  const { id } = useParams()
  const navigate = useNavigate()
  const entries = useEntryStore(state => state.allEntries)
  const people = useLibraryStore(state => state.people)
  const faces = useLibraryStore(state => state.faces)
  const update = useLibraryStore(state => state.update)
  const showFaces = useUiStore(state => state.showFaces)
  const location = useLocation()
  const reelRef = useRef<ReelHandle>(null)
  const pendingMode = id === 'pending' || location.pathname.startsWith('/people/pending')
  const [selected, setSelected] = useState<string | null>(pendingMode ? 'pending' : (id || null))
  const [openCards, setOpenCards] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(id ? [id] : []))
  const [ask, setAsk] = useState<FaceRef[] | null>(null)
  const [year, setYear] = useState(0)
  const [clusters, setClusters] = useState<FaceRef[][]>([])
  const [clustering, setClustering] = useState(false)
  const [suggestedMap, setSuggestedMap] = useState<Map<string, FaceSuggestion[]>>(new Map())
  const [matching, setMatching] = useState(false)
  const fromNav = useRef(0)
  const quarkAnalysis = useSyncExternalStore(subscribeQuarkAnalysis, getQuarkAnalysis, getQuarkAnalysis)
  const quarkNote = quarkAnalysis.total && quarkAnalysis.done < quarkAnalysis.total
    ? `正在识别网盘人物 ${quarkAnalysis.done} / ${quarkAnalysis.total}`
    : ''

  const toggleExpanded = (key: string) => {
    setExpanded(current => {
      const next = new Set(current)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  const expand = (key: string) => {
    setExpanded(current => current.has(key) ? current : new Set(current).add(key))
  }

  const detected = useMemo(() => allFaces(entries), [entries])
  const marks = useMemo(() => indexMarks(faces), [faces])
  const unknown = useMemo(() => detected.filter(ref => !marks.has(markKey(ref.entry.id, ref.faceIndex))), [detected, marks])

  const inYear = (entry: { date?: string }) => !year || Number(localDate(entry.date)?.year) === year
  const years = useMemo(() => [...new Set(detected.map(ref => Number(localDate(ref.entry.date)?.year)).filter(Boolean))].sort((a, b) => b - a), [detected])

  const confirmedByPerson = useMemo(() => people.map(person => ({
    person,
    confirmed: detected.filter(ref => {
      const mark = marks.get(markKey(ref.entry.id, ref.faceIndex))
      return mark?.status === 'confirmed' && mark.personId === person.id && inYear(ref.entry)
    })
  })), [people, detected, marks, year])

  const perPerson = useMemo(() => {
    return confirmedByPerson.map(({ person, confirmed }) => {
      const rejected = new Set(faces.filter(face => face.personId === person.id && face.status === 'rejected').map(face => markKey(face.entryId, face.faceIndex)))
      const suggested = (suggestedMap.get(person.id) || []).filter(({ ref }) => !rejected.has(markKey(ref.entry.id, ref.faceIndex)) && inYear(ref.entry))
      return { person, confirmed, suggested }
    })
  }, [confirmedByPerson, faces, suggestedMap, year])

  const unnamed = useMemo(() => {
    const suggestedKeys = new Set(perPerson.flatMap(item => item.suggested.map(({ ref }) => markKey(ref.entry.id, ref.faceIndex))))
    return unknown.filter(ref => !suggestedKeys.has(markKey(ref.entry.id, ref.faceIndex)))
  }, [unknown, perPerson])

  useEffect(() => {
    if (!entries.length || !people.length) {
      return
    }
    const timer = window.setTimeout(() => {
      autoConfirmHighFacesInBackground(entries).catch(() => {})
    }, 600)
    return () => window.clearTimeout(timer)
  }, [entries, people, faces])

  useEffect(() => {
    if (!entries.length || !people.length) {
      setSuggestedMap(new Map())
      setMatching(false)
      return
    }
    let cancelled = false
    const key = matchCacheKey(entries, people, faces)
    const cached = readMatchCache(key, unknown)
    if (cached) {
      setSuggestedMap(cached)
      setMatching(false)
    } else {
      setMatching(true)
    }
    matchFacesInBackground(entries, people, faces).then(result => {
      if (!cancelled) {
        writeMatchCache(key, result.suggestions)
        setSuggestedMap(result.suggestions)
        setMatching(false)
      }
    }).catch(() => {
      if (cancelled) {
        return
      }
      const fallback = suggestionsByPerson(people.map(person => ({
        personId: person.id,
        faces: detected.filter(ref => {
          const mark = marks.get(markKey(ref.entry.id, ref.faceIndex))
          return mark?.status === 'confirmed' && mark.personId === person.id
        })
      })), unknown)
      writeMatchCache(key, fallback)
      setSuggestedMap(fallback)
      setMatching(false)
    })
    return () => {
      cancelled = true
    }
  }, [entries, people, faces])

  useEffect(() => {
    const key = clusterCacheKey(unknown)
    const cached = readClusterCache(key, unknown)
    if (cached) {
      const byId = new Map(unknown.map(ref => [`${ref.entry.id}:${ref.faceIndex}`, ref]))
      setClusters(cached.map(group => group.map(id => byId.get(id)).filter(Boolean) as typeof unknown))
      setClustering(false)
      return
    }
    const latest = readLatestClusterCache(unknown)
    if (latest?.some(group => group.length)) {
      setClusters(latest)
      setClustering(false)
    }
    if (!unknown.length) {
      if (!latest?.some(group => group.length)) {
        setClusters([])
        setClustering(false)
      }
      return
    }
    let cancelled = false
    if (!latest?.some(group => group.length)) {
      setClustering(true)
    }
    const apply = (groups: number[][]) => {
      if (cancelled) {
        return
      }
      writeClusterCache(key, groups.map(group => group.map(index => unknown[index]).filter(Boolean).map(ref => `${ref.entry.id}:${ref.faceIndex}`)))
      setClusters(groups.map(group => group.map(index => unknown[index]).filter(Boolean)))
      setClustering(false)
    }
    let worker: Worker | null = null
    try {
      worker = new Worker(new URL('../library/faces-cluster.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (event: MessageEvent<number[][]>) => apply(event.data || [])
      worker.onerror = () => {
        const indexOf = new Map(unknown.map((ref, index) => [ref, index]))
        apply(unnamedClusters(unknown).map(group => group.map(ref => indexOf.get(ref) ?? -1).filter(index => index >= 0)))
      }
      worker.postMessage({ descriptors: unknown.map(ref => ref.face.descriptor) })
    } catch {
      const indexOf = new Map(unknown.map((ref, index) => [ref, index]))
      apply(unnamedClusters(unknown).map(group => group.map(ref => indexOf.get(ref) ?? -1).filter(index => index >= 0)))
    }
    return () => {
      cancelled = true
      worker?.terminate()
    }
  }, [unknown])

  const nameCluster = async (cluster: FaceRef[]) => {
    const name = await askName('这个人叫什么？', '', '命名')
    if (!name) {
      return
    }
    const person = { id: newId(), name, bio: '', relations: [] }
    update(data => ({ ...data, people: [...data.people, person] }))
    confirmFaces(cluster, person.id)
    navigate(`/people/${person.id}`)
  }

  const addPerson = async () => {
    const name = await askName('添加一个人，叫什么？', '', '添加')
    if (name) {
      update(data => ({ ...data, people: [...data.people, { id: newId(), name, bio: '', relations: [] }] }))
    }
  }

  const renamePerson = async (person: Person) => {
    const name = await askName('名字', person.name, '保存')
    if (name) {
      update(data => ({ ...data, people: data.people.map(item => item.id === person.id ? { ...item, name } : item) }))
    }
  }

  const deletePerson = (person: Person) => {
    if (window.confirm(`删除「${person.name}」？\n照片不会被删除，只是不再标记这个人。`)) {
      update(data => ({
        ...data,
        people: data.people.filter(item => item.id !== person.id).map(item => ({ ...item, relations: item.relations.filter(relation => relation.personId !== person.id) })),
        faces: data.faces.filter(face => face.personId !== person.id)
      }))
    }
  }

  const mergePerson = (person: Person) => {
    const others = people.filter(item => item.id !== person.id)
    if (!others.length) {
      return
    }
    showMenu({ clientX: window.innerWidth / 2, clientY: 120, preventDefault() {}, stopPropagation() {} } as any, others.map(target => ({
      label: `合并到「${target.name}」`,
      onClick: () => {
        if (!window.confirm(`把「${person.name}」合并到「${target.name}」？`)) {
          return
        }
        update(data => ({
          ...data,
          people: data.people.filter(item => item.id !== person.id).map(item => item.id === target.id
            ? {
              ...item,
              bio: [item.bio, person.bio].filter(Boolean).join('\n'),
              relations: [...item.relations, ...person.relations.filter(relation => relation.personId !== target.id && !item.relations.some(existing => existing.personId === relation.personId))]
            }
            : { ...item, relations: item.relations.map(relation => relation.personId === person.id ? { ...relation, personId: target.id } : relation) }),
          faces: data.faces.map(face => face.personId === person.id ? { ...face, personId: target.id } : face)
        }))
        navigate(`/people/${target.id}`)
      }
    })))
  }

  const personMenu = (person: Person) => [
    { label: '重命名…', onClick: () => renamePerson(person) },
    { label: '合并到…', onClick: () => mergePerson(person) },
    { label: '删除人物', onClick: () => deletePerson(person) }
  ]

  const toItem = (ref: FaceRef, extra: Partial<ReelItem> = {}): ReelItem => ({
    key: `${ref.entry.id}-${ref.faceIndex}${extra.question ? '-q' : ''}`,
    entry: ref.entry,
    face: showFaces ? ref.face : undefined,
    ...extra
  })

  const groups: ReelGroup[] = useMemo(() => {
    const result: ReelGroup[] = perPerson.map(({ person, confirmed, suggested }) => {
      const open = openCards.has(person.id)
      const photosOpen = expanded.has(person.id)
      const cover = confirmed.find(ref => person.cover && ref.entry.id === person.cover.entryId && ref.faceIndex === person.cover.faceIndex) || confirmed[0]
      return {
        id: person.id,
        collapsed: !photosOpen,
        onHeaderClick: () => toggleExpanded(person.id),
        lead: <div className="tf-person-avatar" data-large={open ? '' : undefined} style={cover ? faceStyle(cover.entry, cover.face, 140) : undefined} onContextMenu={event => showMenu(event, personMenu(person))} />,
        title: (
          <>
            <span onContextMenu={event => showMenu(event, personMenu(person))}>{person.name}</span>
            <button type="button" className="tf-open-card" data-open={open ? '' : undefined} title="人物资料" onClick={event => {
              event.stopPropagation()
              setOpenCards(current => {
                const next = new Set(current)
                open ? next.delete(person.id) : next.add(person.id)
                return next
              })
            }}><ChevronRightIcon /></button>
            <button type="button" className="tf-header-button" onClick={event => { event.stopPropagation(); playSlideshow(navigate, location.pathname, location.search, confirmed.map(ref => ref.entry), confirmed.map(ref => `${ref.entry.id}-${ref.faceIndex}`)) }}>幻灯片</button>
          </>
        ),
        count: confirmed.length,
        extra: open ? <PersonCard person={person} people={people} /> : undefined,
        items: [
          ...confirmed.map(ref => toItem(ref, {
            menu: [{ label: '设为封面', onClick: () => update(data => ({ ...data, people: data.people.map(item => item.id === person.id ? { ...item, cover: { entryId: ref.entry.id, faceIndex: ref.faceIndex } } : item) })) }]
          })),
          ...suggested.map(({ ref, score }) => toItem(ref, {
            question: true,
            label: `${Math.round(score * 100)}%`,
            onConfirm: () => confirmFaces([ref], person.id),
            onReject: () => rejectFace(ref, person.id)
          }))
        ]
      }
    })
    const leftoverKeys = new Set(unnamed.map(ref => markKey(ref.entry.id, ref.faceIndex)))
    clusters.map(cluster => cluster.filter(ref => leftoverKeys.has(markKey(ref.entry.id, ref.faceIndex)))).filter(cluster => cluster.length > 1).forEach((cluster, index) => {
      const key = `cluster-${index}`
      const photosOpen = expanded.has(key)
      const openAsk = () => setAsk(cluster)
      result.push({
        id: key,
        collapsed: !photosOpen,
        onHeaderClick: () => toggleExpanded(key),
        lead: <div className="tf-person-avatar" style={faceStyle(cluster[0].entry, cluster[0].face, 140)} />,
        title: <>未命名<button type="button" className="tf-header-button" onClick={event => { event.stopPropagation(); openAsk() }}>这是…</button></>,
        count: cluster.length,
        items: cluster.map(ref => toItem(ref, { question: true, onActivate: openAsk }))
      })
    })
    const leftoverClusters = clusters.map(cluster => cluster.filter(ref => leftoverKeys.has(markKey(ref.entry.id, ref.faceIndex)))).filter(cluster => cluster.length)
    const singles = leftoverClusters.filter(cluster => cluster.length === 1).flat()
    if (singles.length) {
      const photosOpen = expanded.has('others')
      result.push({
        id: 'others',
        collapsed: !photosOpen,
        onHeaderClick: () => toggleExpanded('others'),
        title: '其他人',
        count: singles.length,
        items: singles.map(ref => toItem(ref, { question: true, onActivate: () => setAsk([ref]), menu: [{ label: '这是新的人物…', onClick: () => nameCluster([ref]) }] }))
      })
    }
    if (!pendingMode) {
      return result
    }
    const pendingGroups: ReelGroup[] = perPerson.filter(item => item.suggested.length).map(({ person, suggested }) => {
      const likely = suggested.filter(item => item.score >= BATCH_CONFIRM_MIN)
      return {
      id: `pending-${person.id}`,
      title: person.name,
      subtitle: '这些脸还在等你确认，已按相似程度排序',
      count: suggested.length,
      extra: <>
        {!!likely.length && <button type="button" className="tf-header-button" onClick={() => confirmFaces(likely.map(item => item.ref), person.id)}>确认 {Math.round(BATCH_CONFIRM_MIN * 100)}% 以上 · {likely.length}</button>}
        <button type="button" className="tf-header-button" onClick={() => confirmFaces(suggested.map(item => item.ref), person.id)}>全部确认</button>
        <button type="button" className="tf-header-button" onClick={() => rejectFaces(suggested.map(item => item.ref), person.id)}>全部不是</button>
      </>,
      items: suggested.map(({ ref, score }) => toItem(ref, {
        question: true,
        label: `${Math.round(score * 100)}%`,
        onConfirm: () => confirmFaces([ref], person.id),
        onReject: () => rejectFace(ref, person.id)
      }))
      }
    })
    const unnamedPending = unnamed.filter(ref => inYear(ref.entry) && !isWeakFace(ref))
    const unnamedKeys = new Set(unnamedPending.map(ref => markKey(ref.entry.id, ref.faceIndex)))
    clusters.map(cluster => cluster.filter(ref => unnamedKeys.has(markKey(ref.entry.id, ref.faceIndex)))).filter(cluster => cluster.length > 1).forEach((cluster, index) => {
      pendingGroups.push({
        id: `pending-cluster-${index}`,
        title: '还没有名字',
        subtitle: '这一组看起来是同一个人，可以一起命名',
        count: cluster.length,
        extra: <>
          <button type="button" className="tf-header-button" onClick={() => nameCluster(cluster)}>命名这一组</button>
          <button type="button" className="tf-header-button" onClick={() => setAsk(cluster)}>这是…</button>
        </>,
        items: cluster.map(ref => toItem(ref, {
          question: true,
          onActivate: () => setAsk(cluster),
          menu: [{ label: '命名这一组…', onClick: () => nameCluster(cluster) }]
        }))
      })
    })
    const clustered = new Set(clusters.flat().map(ref => markKey(ref.entry.id, ref.faceIndex)))
    const unnamedSingles = unnamedPending.filter(ref => !clustered.has(markKey(ref.entry.id, ref.faceIndex)))
    if (unnamedSingles.length) {
      pendingGroups.push({
        id: 'pending-unnamed',
        title: '还没有名字',
        subtitle: '点一张脸，告诉我这是谁',
        count: unnamedSingles.length,
        extra: <button type="button" className="tf-header-button" onClick={() => ignoreFaces(unnamedSingles.slice(0, 240))}>忽略这一页</button>,
        items: unnamedSingles.slice(0, 240).map(ref => toItem(ref, {
          question: true,
          onActivate: () => setAsk([ref]),
          menu: [{ label: '这是新的人物…', onClick: () => nameCluster([ref]) }]
        }))
      })
    }
    const weakFaces = unnamed.filter(ref => inYear(ref.entry) && isWeakFace(ref))
    if (weakFaces.length) {
      const photosOpen = expanded.has('pending-weak')
      pendingGroups.push({
        id: 'pending-weak',
        collapsed: !photosOpen,
        onHeaderClick: () => toggleExpanded('pending-weak'),
        title: '不太清楚的脸',
        subtitle: '这些脸比较小或比较糊，先收在这里',
        count: weakFaces.length,
        items: weakFaces.slice(0, 240).map(ref => toItem(ref, {
          question: true,
          onActivate: () => setAsk([ref]),
          menu: [{ label: '这是新的人物…', onClick: () => nameCluster([ref]) }]
        }))
      })
    }
    return pendingGroups
  }, [perPerson, clusters, unnamed, openCards, expanded, showFaces, people, navigate, location.pathname, location.search, pendingMode, year, update])

  useEffect(() => {
    if (!id) {
      return
    }
    setSelected(id)
    expand(id)
    fromNav.current = Date.now()
    requestAnimationFrame(() => reelRef.current?.scrollToGroup(id))
  }, [id])

  const returnedToken = useRef('')
  useEffect(() => {
    const state = location.state as { id?: string, key?: string } | null
    const token = state?.id ? `${state.key || ''}|${state.id}` : ''
    if (!token || returnedToken.current === token) {
      return
    }
    const group = groups.find(item => item.items.some(photo => photo.key === state.key || photo.entry.id === state.id))
    if (group) {
      returnedToken.current = token
      expand(group.id)
    }
  }, [location.state, groups])

  const pick = (key: string) => {
    setSelected(key)
    expand(key)
    fromNav.current = Date.now()
    requestAnimationFrame(() => reelRef.current?.scrollToGroup(key))
  }

  const onActiveGroup = (key: string) => {
    if (Date.now() - fromNav.current > 800) {
      setSelected(key.startsWith('cluster-') ? 'cluster-0' : key)
    }
  }

  const hasClusters = groups.some(group => group.id.startsWith('cluster-') || group.id === 'others')

  return (
    <>
      <nav className="tf-nav" tabIndex={0}>
        <div className="tf-nav-header">
          <h3>人物</h3>
          <button type="button" className="tf-nav-option" data-always title="添加人物" onClick={addPerson}><PlusCircleIcon /></button>
        </div>
        <label className="tf-nav-item" data-selected={selected === 'pending' || pendingMode ? '' : undefined} onMouseDown={() => { navigate('/people/pending'); pick('pending') }}>
          <UserBigIcon className="tf-nav-icon" />
          <span>待确认</span>
          <em className="tf-nav-count">{perPerson.reduce((sum, item) => sum + item.suggested.length, 0) + unnamed.length}</em>
        </label>
        {perPerson.map(({ person, confirmed, suggested }) => (
          <label key={person.id} className="tf-nav-item" data-selected={selected === person.id ? '' : undefined} onMouseDown={() => pick(person.id)} onContextMenu={event => showMenu(event, personMenu(person))}>
            {suggested.length ? <UserBigIcon className="tf-nav-icon" /> : <UserIcon className="tf-nav-icon" />}
            <span>{person.name}</span>
            <em className="tf-nav-count">{confirmed.length}</em>
          </label>
        ))}
        {hasClusters && (
          <label className="tf-nav-item" data-selected={selected === 'cluster-0' ? '' : undefined} onMouseDown={() => pick(groups.find(group => group.id.startsWith('cluster-') || group.id === 'others')!.id)}>
            <UserIcon className="tf-nav-icon" style={{ opacity: .5 }} /><span>未命名</span>
          </label>
        )}
        <div className="tf-nav-header"><h3>年份</h3></div>
        <div className="tf-nav-years">
          <button type="button" className="tf-nav-year" data-selected={!year ? '' : undefined} onClick={() => setYear(0)}>全部</button>
          {years.map(item => (
            <button type="button" key={item} className="tf-nav-year" data-selected={year === item ? '' : undefined} onClick={() => setYear(item)}>{item}</button>
          ))}
        </div>
      </nav>
      <section className="tf-section">
        {pendingMode && !groups.length ? (
          <div className="tf-banner">
            <PersonBoxIcon size={80} />
            <h1>没有待确认的脸</h1>
            <h4>新认出来的相似人脸会出现在这里</h4>
          </div>
        ) : !groups.length ? (
          <div className="tf-banner">
            <PersonBoxIcon size={80} />
            <h1>把人物添加到图库</h1>
            <div className="tf-instruction">
              <p>人脸由本机的 YuNet 检测、SFace 比对，照片不会发到任何识别服务。要让程序知道该找谁：</p>
              <ul>
                <li>找到一张有这个人的照片。</li>
                <li>打开右侧的文件信息栏，里面会列出照片中所有人的头像。</li>
                <li>点一下头像，选择「新的人物…」并输入名字。</li>
              </ul>
              <p>之后，程序会把它认为相似的脸放到这个人下面，带黄色问号，等你确认。</p>
            </div>
          </div>
        ) : !pendingMode && !id ? (
          <div className="tf-people-wall">
            {(matching || clustering || quarkNote) && <div className="tf-dup-note">{[matching ? '正在比对相似的脸' : '', clustering ? '正在整理未命名的人' : '', quarkNote].filter(Boolean).join(' · ')}</div>}
            <div className="tf-people-grid">
              {perPerson.map(({ person, confirmed, suggested }) => {
                const cover = confirmed.find(ref => person.cover && ref.entry.id === person.cover.entryId && ref.faceIndex === person.cover.faceIndex) || confirmed[0]
                return (
                  <button type="button" key={person.id} className="tf-people-card" onClick={() => navigate(`/people/${person.id}`)} onContextMenu={event => showMenu(event, personMenu(person))}>
                    <span className="tf-people-cover" style={cover ? faceStyle(cover.entry, cover.face, 220) : undefined} />
                    <strong>{person.name}</strong>
                    <em>{confirmed.length} 张{suggested.length ? ` · ${suggested.length} 待确认` : ''}</em>
                  </button>
                )
              })}
            </div>
            {!!clusters.filter(cluster => cluster.length > 1).length && (
              <>
                <div className="tf-people-section">未命名的人</div>
                <div className="tf-people-grid">
                  {clusters.filter(cluster => cluster.length > 1).slice(0, 18).map((cluster, index) => (
                    <button type="button" key={`unnamed-${index}`} className="tf-people-card" onClick={() => { setAsk(cluster) }}>
                      <span className="tf-people-cover" style={faceStyle(cluster[0].entry, cluster[0].face, 220)} />
                      <strong>未命名</strong>
                      <em>{cluster.length} 张</em>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : (
          <Reel
            ref={reelRef}
            mode="people"
            groups={groups}
            onActiveGroup={onActiveGroup}
            top={(matching || clustering || quarkNote) ? <div className="tf-dup-note" style={{ padding: '8px 16px' }}>{[matching ? '正在比对相似的脸' : '', clustering ? '正在整理未命名的人' : '', quarkNote].filter(Boolean).join(' · ')}</div> : undefined}
          />
        )}
      </section>
      {ask && (
        <KnowPersonDialog
          cluster={ask}
          people={people}
          onClose={() => setAsk(null)}
          onName={() => { const cluster = ask; setAsk(null); nameCluster(cluster) }}
          onAssign={personId => { confirmFaces(ask, personId); setAsk(null); navigate(`/people/${personId}`) }}
        />
      )}
    </>
  )
}

export const PersonPage = People

export { assignFace } from './face-actions'
