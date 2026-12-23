import { cpSync, mkdirSync } from 'fs'
import path from 'path'
import { createRequire } from 'module'
import { fileURLToPath } from 'url'

const require = createRequire(import.meta.url)
const pkg = path.dirname(require.resolve('@mediapipe/tasks-vision'))
const dest = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/models/mediapipe')
mkdirSync(dest, { recursive: true })
cpSync(path.join(pkg, 'wasm'), dest, { recursive: true })
