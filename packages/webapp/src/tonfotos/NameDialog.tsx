import { useEffect, useState } from 'react'

type NameRequest = {
  title: string
  value: string
  ok: string
  resolve: (value: string | null) => void
}

let openRequest: (request: NameRequest) => void = () => {}

export const askName = (title: string, value = '', ok = '确定') => new Promise<string | null>(resolve => {
  openRequest({ title, value, ok, resolve })
})

export const NameDialog = () => {
  const [request, setRequest] = useState<NameRequest | null>(null)
  const [value, setValue] = useState('')

  useEffect(() => {
    openRequest = next => {
      setRequest(next)
      setValue(next.value)
    }
  }, [])

  if (!request) {
    return null
  }

  const close = (result: string | null) => {
    request.resolve(result)
    setRequest(null)
  }

  return (
    <form
      className="tf-name-dialog"
      onSubmit={event => {
        event.preventDefault()
        const name = value.trim()
        if (name) {
          close(name)
        }
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          close(null)
        }
      }}
    >
      <div className="tf-name-card">
        <h3>{request.title}</h3>
        <input autoFocus value={value} onChange={event => setValue(event.target.value)} />
        <div className="tf-name-actions">
          <button type="button" onClick={() => close(null)}>取消</button>
          <button type="submit" disabled={!value.trim()}>{request.ok}</button>
        </div>
      </div>
    </form>
  )
}
