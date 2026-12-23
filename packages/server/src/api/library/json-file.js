import fs from 'fs/promises'
import path from 'path'

const queues = new Map()

export const writeJsonAtomic = async (file, data, pretty = true) => {
  const run = async () => {
    const dir = path.dirname(file)
    await fs.mkdir(dir, { recursive: true })
    const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`
    const text = typeof data === 'string' ? data : JSON.stringify(data, pretty ? null : undefined, pretty ? 2 : undefined)
    await fs.writeFile(tmp, text)
    await fs.rename(tmp, file)
  }
  const previous = queues.get(file) || Promise.resolve()
  const next = previous.then(run, run)
  queues.set(file, next.catch(() => {}))
  return next
}

export const readJson = async (file, fallback) => {
  const raw = await fs.readFile(file, 'utf8').catch(err => {
    if (err.code === 'ENOENT') {
      return null
    }
    throw err
  })
  if (!raw) {
    return fallback
  }
  return JSON.parse(raw)
}
