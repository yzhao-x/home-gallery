import { useEffect, useState } from 'react'
import { syncQuarkLibrary } from '../quark/quark-library'

type QuarkStatus = {
  loggedIn: boolean
  nickname: string
}

type QuarkPanelProps = {
  onChange?: (loggedIn: boolean) => void
}

const empty: QuarkStatus = {
  loggedIn: false,
  nickname: ''
}

export const QuarkPanel = ({ onChange }: QuarkPanelProps) => {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<QuarkStatus>(empty)
  const [authorizeUrl, setAuthorizeUrl] = useState('')
  const [loginState, setLoginState] = useState('')
  const [busy, setBusy] = useState(false)

  const loadStatus = async () => {
    const data = await fetch('/api/library/quark/status').then(response => response.ok ? response.json() : null).catch(() => null)
    if (data) {
      setStatus(data)
    }
    onChange?.(Boolean(data?.loggedIn))
    return data as QuarkStatus | null
  }

  useEffect(() => {
    loadStatus()
  }, [])

  useEffect(() => {
    if (!open || status.loggedIn || !authorizeUrl) {
      return
    }
    const timer = window.setInterval(async () => {
      const data = await fetch('/api/library/quark/login').then(response => response.ok ? response.json() : null).catch(() => null)
      if (data?.status === 'ok') {
        setAuthorizeUrl('')
        setLoginState('')
        await loadStatus()
        await syncQuarkLibrary().catch(() => {})
      } else if (data?.status === 'expired') {
        setLoginState('授权已过期，请重新登录')
        setAuthorizeUrl('')
      }
    }, 2000)
    return () => window.clearInterval(timer)
  }, [authorizeUrl, open, status.loggedIn])

  const startLogin = async () => {
    setBusy(true)
    setLoginState('')
    try {
      const response = await fetch('/api/library/quark/login', { method: 'POST' })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setLoginState(data.error?.message || '没有打开夸克授权页')
        return
      }
      setAuthorizeUrl(data.authorizeUrl || '')
      setLoginState('已打开浏览器，请登录夸克账号并确认授权')
      if (data.authorizeUrl) {
        window.open(data.authorizeUrl, '_blank')
      }
    } finally {
      setBusy(false)
    }
  }

  const logout = async () => {
    await fetch('/api/library/quark/logout', { method: 'POST' }).catch(() => {})
    setAuthorizeUrl('')
    await loadStatus()
    await syncQuarkLibrary().catch(() => {})
  }

  return (
    <div className="tf-quark">
      <button type="button" className="tf-quark-toggle" onClick={() => setOpen(value => !value)}>
        夸克网盘{status.loggedIn ? ` · ${status.nickname}` : ''}
      </button>
      {open && (
        <div className="tf-quark-body">
          {!status.loggedIn && (
            <>
              <p>登录后，「相片」会出现在下面的文件夹列表里，用法和本地照片一样。</p>
              {loginState && <p>{loginState}</p>}
              {authorizeUrl && <a className="tf-quark-link" href={authorizeUrl} target="_blank" rel="noreferrer">如果没有弹出授权页，点这里打开</a>}
              <button type="button" className="tf-button" disabled={busy} onClick={startLogin}>
                {authorizeUrl ? '重新打开授权页' : '浏览器登录'}
              </button>
            </>
          )}
          {status.loggedIn && (
            <>
              <p>已登录 {status.nickname}。在左侧打开「夸克网盘」即可查看，照片不会下载到本地。</p>
              <button type="button" className="tf-quark-link" onClick={logout}>退出登录</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
