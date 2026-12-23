import fs from 'fs/promises'
import path from 'path'

export type ListedSource = {
  dir: string
  index: string
  excludes?: string[]
  excludeIfPresent?: string
  excludeFromFile?: string
  matcher?: string
  maxFilesize?: string
  offline?: boolean
  downloadable?: boolean
}

type ConfigWithPaths = {
  database?: { file?: string }
  events?: { file?: string }
  sources?: any[]
}

const listFile = (configDir: string) => path.join(configDir, 'sources.json')

export const sourcesConfigDir = (config: ConfigWithPaths) => {
  const file = config.database?.file || config.events?.file
  if (!file) {
    throw new Error('配置里没有数据库路径，没法保存目录清单')
  }
  return path.dirname(file)
}

export const toListedSource = (source: any): ListedSource => {
  const listed: ListedSource = {
    dir: path.resolve(source.dir),
    index: source.index
  }
  if (source.excludes?.length) {
    listed.excludes = [...source.excludes]
  }
  if (source.excludeIfPresent) {
    listed.excludeIfPresent = source.excludeIfPresent
  }
  if (source.excludeFromFile) {
    listed.excludeFromFile = source.excludeFromFile
  }
  if (source.matcher) {
    listed.matcher = source.matcher
  }
  if (source.maxFilesize) {
    listed.maxFilesize = source.maxFilesize
  }
  if (source.offline) {
    listed.offline = true
  }
  if (source.downloadable) {
    listed.downloadable = true
  }
  return listed
}

const fromListedSource = (source: ListedSource) => ({
  dir: path.resolve(source.dir),
  index: source.index,
  excludes: source.excludes || [],
  excludeIfPresent: source.excludeIfPresent || '.galleryignore',
  excludeFromFile: source.excludeFromFile,
  matcher: source.matcher,
  maxFilesize: source.maxFilesize,
  offline: !!source.offline,
  downloadable: source.downloadable !== false
})

export const readSourcesList = async (configDir: string): Promise<ListedSource[] | null> => {
  const raw = await fs.readFile(listFile(configDir), 'utf8').catch(err => {
    const error = err as NodeJS.ErrnoException
    if (error?.code === 'ENOENT') {
      return null
    }
    throw err
  })
  if (!raw) {
    return null
  }
  const data = JSON.parse(raw)
  const sources = Array.isArray(data) ? data : data?.sources
  return Array.isArray(sources) ? sources : []
}

export const writeSourcesList = async (configDir: string, sources: any[]) => {
  const file = listFile(configDir)
  await fs.mkdir(configDir, { recursive: true })
  const next = JSON.stringify({ sources: sources.map(toListedSource) }, null, 2)
  const tmp = `${file}.${process.pid}.tmp`
  await fs.writeFile(tmp, next)
  await fs.rename(tmp, file)
}

export const applySourcesList = async (config: ConfigWithPaths) => {
  const configDir = sourcesConfigDir(config)
  let sources = await readSourcesList(configDir)
  if (!sources) {
    sources = (config.sources || []).map(toListedSource)
    await writeSourcesList(configDir, sources)
  }
  config.sources = sources.map(fromListedSource)
  return config
}
