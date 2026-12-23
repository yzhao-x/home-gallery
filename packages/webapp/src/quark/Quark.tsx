import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FolderIcon, XCircleFillIcon } from '../tonfotos/icons'

type QuarkStatus = {
  loggedIn: boolean
  nickname: string
}

type QuarkDir = {
  fid: string
  name: string
}

type QuarkFile = {
  fid: string
  name: string
  size: number
  video: boolean
  width: number
  height: number
  shotAt: number
  address: string
}

type QuarkBrowse = {
  fid: string
  name: string
  dirs: QuarkDir[]
  files: QuarkFile[]
}

const thumbUrl = (fid: string) => `/api/library/quark/thumb/${encodeURIComponent(fid)}`
const mediaUrl = (fid: string) => `/api/library/quark/media/${encodeURIComponent(fid)}`

export const Quark = () => {
  const [status, setStatus] = useState<QuarkStatus>({ loggedIn: false, nickname: '' })
  const [root, setRoot] = useState<QuarkBrowse | null>(null)
  const [current, setCurrent] = useState<QuarkBrowse | null>(null)
  const [trail, setTrail] = useState<QuarkDir[]>([])
  const [active, setActive] = useState<QuarkFile | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [removing, setRemoving] = useState(false)

  const loadStatus = async () => {
    const data = await fetch('/api/library/quark/status').then(response => response.ok ? response.json() : null).catch(() => null)
    if (data) {
      setStatus(data)
    }
    return data as QuarkStatus | null
  }

  const browse = async (fid?: string) => {
    setLoading(true)
    setError('')
    try {
      const query = fid ? `?fid=${encodeURIComponent(fid)}` : ''
      const response = await fetch(`/api/library/quark/browse${query}`)
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.error?.message || '没有读到夸克相片')
      }
      return data as QuarkBrowse
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadStatus().then(async data => {
      if (!data?.loggedIn) {
        setLoading(false)
        return
      }
      try {
        const album = await browse()
        setRoot(album)
        setCurrent(album)
        setTrail([{ fid: album.fid, name: album.name }])
      } catch (err) {
        setError(err instanceof Error ? err.message : '没有读到夸克相片')
      }
    })
  }, [])

  useEffect(() => {
    if (!active) {
      return
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActive(null)
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && active) {
        event.preventDefault()
        removeFile(active)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, removing])

  const openDir = async (dir: QuarkDir, nextTrail?: QuarkDir[]) => {
    try {
      const data = await browse(dir.fid)
      setCurrent({ ...data, name: dir.name })
      setTrail(nextTrail || [...trail, dir])
      setActive(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : '没有打开这个文件夹')
    }
  }

  const removeFile = async (file: QuarkFile) => {
    if (removing) {
      return
    }
    if (!window.confirm(`从夸克网盘删除这张？\n${file.name}\n会先放进夸克回收站。`)) {
      return
    }
    setRemoving(true)
    try {
      const response = await fetch('/api/library/quark/remove', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fid: file.fid })
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        window.alert(data.error?.message || '没有从夸克网盘删掉这个文件')
        return
      }
      setCurrent(value => value ? { ...value, files: value.files.filter(item => item.fid !== file.fid) } : value)
      setActive(currentActive => currentActive?.fid === file.fid ? null : currentActive)
    } finally {
      setRemoving(false)
    }
  }

  const files = current?.files || []
  const dirs = current?.dirs || []
  const title = useMemo(() => trail.map(item => item.name).join(' / ') || '夸克相片', [trail])

  return (
    <>
      <nav className="tf-nav" tabIndex={0}>
        <div className="tf-nav-header"><h3>夸克相片</h3></div>
        {root && (
          <label
            className="tf-nav-item"
            data-selected={current?.fid === root.fid ? '' : undefined}
            onMouseDown={() => openDir({ fid: root.fid, name: root.name }, [{ fid: root.fid, name: root.name }])}
          >
            <FolderIcon className="tf-nav-icon" />
            <span>{root.name}</span>
          </label>
        )}
        {(root?.dirs || []).map(dir => (
          <label
            key={dir.fid}
            className="tf-nav-item"
            data-level={1}
            data-selected={current?.fid === dir.fid ? '' : undefined}
            onMouseDown={() => openDir(dir, [{ fid: root!.fid, name: root!.name }, dir])}
          >
            <FolderIcon className="tf-nav-icon" />
            <span>{dir.name}</span>
          </label>
        ))}
      </nav>
      <section className="tf-section">
        {!status.loggedIn ? (
          <div className="tf-banner">
            <FolderIcon size={80} />
            <h1>还没有登录夸克网盘</h1>
            <h4>先在文件夹页登录，再回来浏览「相片」</h4>
            <Link className="tf-button" to="/folders">去文件夹页登录</Link>
          </div>
        ) : error ? (
          <div className="tf-banner">
            <FolderIcon size={80} />
            <h1>没有打开夸克相片</h1>
            <h4>{error}</h4>
          </div>
        ) : (
          <div className="tf-quark-browser">
            <div className="tf-quark-browser-head">
              <h2>{title}</h2>
              <p>照片留在夸克网盘里，这里只在线查看。删除后，夸克网盘里的原文件也会进回收站。</p>
            </div>
            {loading && <p className="tf-quark-browser-note">正在读取…</p>}
            {!!dirs.length && (
              <div className="tf-quark-dirs">
                {dirs.map(dir => (
                  <button key={dir.fid} type="button" className="tf-quark-dir" onClick={() => openDir(dir)}>
                    <FolderIcon />
                    <span>{dir.name}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="tf-quark-grid">
              {files.map(file => (
                <div key={file.fid} className="tf-quark-cell" title={file.name}>
                  <button type="button" className="tf-quark-open" onClick={() => setActive(file)}>
                    <img src={thumbUrl(file.fid)} alt={file.name} loading="lazy" />
                  </button>
                  {file.video && <span>视频</span>}
                  <button type="button" className="tf-quark-delete" title="删除这张" disabled={removing} onClick={() => removeFile(file)}>
                    <XCircleFillIcon />
                  </button>
                </div>
              ))}
            </div>
            {!loading && !dirs.length && !files.length && <p className="tf-quark-browser-note">这个文件夹里没有照片</p>}
          </div>
        )}
      </section>
      {active && (
        <div className="tf-quark-viewer" onClick={() => setActive(null)}>
          <div className="tf-quark-viewer-body" onClick={event => event.stopPropagation()}>
            {active.video ? (
              <video src={mediaUrl(active.fid)} controls autoPlay />
            ) : (
              <img src={mediaUrl(active.fid)} alt={active.name} />
            )}
            <p>{active.name}{active.address ? ` · ${active.address}` : ''}</p>
            <div className="tf-quark-viewer-actions">
              <button type="button" className="tf-button" disabled={removing} onClick={() => removeFile(active)}>删除</button>
              <button type="button" className="tf-button" onClick={() => setActive(null)}>关闭</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
