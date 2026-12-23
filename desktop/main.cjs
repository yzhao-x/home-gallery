const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron')
const { execFileSync, spawn } = require('child_process')
const fs = require('fs')
const http = require('http')
const path = require('path')

const runtime = require('./runtime.json')
const HOST = '127.0.0.1'
const PORT = Number(runtime.port || 3000)

let serverProcess = null
let serverOwned = false
let faceProcess = null
let quitting = false
let startingServer = false
let serverMisses = 0
const FACE_PORT = 3001

function reapOrphanImports() {
  let listing = ''
  try {
    listing = execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8' })
  } catch {
    return
  }
  for (const line of listing.split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)
    if (!match) {
      continue
    }
    const [, pid, ppid, command] = match
    if (ppid === '1' && command.includes('gallery.js') && command.includes('run import')) {
      try {
        process.kill(Number(pid), 'SIGINT')
      } catch {
        // already gone
      }
    }
  }
}

function galleryUrl() {
  // IndexedDB offline cache hangs inside the Electron renderer. The paged API still loads the gallery.
  return `http://${HOST}:${PORT}/?disabled=offlineDatabase`
}

function probeServer() {
  return new Promise((resolve) => {
    const req = http.get({ host: HOST, port: PORT, path: '/api/version', timeout: 2000 }, (res) => {
      res.resume()
      resolve(res.statusCode != null && res.statusCode < 500)
    })
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
    req.on('error', () => resolve(false))
  })
}

function waitForServer(timeoutMs = 60000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const tick = () => {
      probeServer().then((up) => {
        if (up) {
          resolve()
          return
        }
        if (serverProcess && serverProcess.exitCode != null) {
          reject(new Error(`图库服务已退出，代码 ${serverProcess.exitCode}`))
          return
        }
        if (Date.now() - started > timeoutMs) {
          reject(new Error('图库服务启动超时'))
          return
        }
        setTimeout(tick, 300)
      })
    }
    tick()
  })
}

function readHealth() {
  return new Promise((resolve) => {
    const req = http.get({ host: HOST, port: FACE_PORT, path: '/health', timeout: 800 }, (res) => {
      let body = ''
      res.on('data', chunk => { body += chunk })
      res.on('end', () => {
        if (res.statusCode !== 200) {
          resolve(null)
          return
        }
        try {
          resolve(JSON.parse(body))
        } catch {
          resolve(null)
        }
      })
    })
    req.on('timeout', () => {
      req.destroy()
      resolve(null)
    })
    req.on('error', () => resolve(null))
  })
}

function stopFaceListeners() {
  let listing = ''
  try {
    listing = execFileSync('lsof', ['-nP', `-iTCP:${FACE_PORT}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' })
  } catch {
    return
  }
  for (const pid of listing.split('\n').map(item => item.trim()).filter(Boolean)) {
    try {
      process.kill(Number(pid), 'SIGTERM')
    } catch {
      // already gone
    }
  }
}

function startFaceServer() {
  const script = path.join(runtime.galleryRoot, 'desktop', 'face-server', 'index.js')
  faceProcess = spawn(runtime.nodePath, [script], {
    cwd: path.dirname(script),
    env: {
      ...process.env,
      PORT: String(FACE_PORT),
      PATH: `${path.dirname(runtime.nodePath)}:${process.env.PATH || '/usr/bin:/bin'}`
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  faceProcess.stdout.on('data', (chunk) => process.stdout.write(chunk))
  faceProcess.stderr.on('data', (chunk) => process.stderr.write(chunk))
}

function faceReady(health) {
  return health?.visual === 'mobilenet-v2-050' && (health.quality === 'nima' || health.quality === 'off')
}

async function ensureFaceServer() {
  const health = await readHealth()
  if (faceReady(health)) {
    return
  }
  if (health) {
    stopFaceListeners()
    await new Promise(resolve => setTimeout(resolve, 400))
  }
  startFaceServer()
  const started = Date.now()
  while (Date.now() - started < 120000) {
    const next = await readHealth()
    if (faceReady(next)) {
      return
    }
    if (faceProcess && faceProcess.exitCode != null) {
      throw new Error(`人脸服务已退出，代码 ${faceProcess.exitCode}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw new Error('人脸服务启动超时')
}

function startServer() {
  const galleryJs = path.join(runtime.galleryRoot, 'gallery.js')
  const config = path.join(runtime.galleryRoot, 'gallery.config.yml')
  if (!fs.existsSync(runtime.nodePath)) {
    throw new Error(`找不到 Node：${runtime.nodePath}`)
  }
  if (!fs.existsSync(galleryJs)) {
    throw new Error(`找不到 gallery.js：${galleryJs}`)
  }
  if (!fs.existsSync(config)) {
    throw new Error(`找不到配置：${config}`)
  }

  reapOrphanImports()
  serverProcess = spawn(runtime.nodePath, [
    galleryJs,
    'server',
    '--config', config,
    '--host', HOST,
    '--port', String(PORT),
    '--no-open-browser'
  ], {
    cwd: runtime.galleryRoot,
    env: {
      ...process.env,
      PATH: `${path.dirname(runtime.nodePath)}:${process.env.PATH || '/usr/bin:/bin'}`
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  serverOwned = true
  serverProcess.stdout.on('data', (chunk) => process.stdout.write(chunk))
  serverProcess.stderr.on('data', (chunk) => process.stderr.write(chunk))
  serverProcess.on('error', (err) => {
    dialog.showErrorBox('Home Gallery 无法启动', err.message)
  })
}

function stopServer() {
  if (faceProcess && faceProcess.exitCode == null && !faceProcess.killed) {
    faceProcess.kill('SIGINT')
  }
  if (!serverOwned || !serverProcess || serverProcess.killed || serverProcess.exitCode != null) {
    return
  }
  serverProcess.kill('SIGINT')
}

async function ensureServer() {
  if (quitting || startingServer) {
    return
  }
  if (await probeServer()) {
    serverMisses = 0
    return
  }
  serverMisses += 1
  if (serverMisses < 3) {
    return
  }
  if (serverProcess && serverProcess.exitCode == null && !serverProcess.killed) {
    try {
      serverProcess.kill('SIGTERM')
    } catch {
      // already gone
    }
    serverProcess = null
    serverOwned = false
  }
  startingServer = true
  try {
    startServer()
    await waitForServer()
    const win = BrowserWindow.getAllWindows().find(item => !item.isDestroyed())
    const url = win?.webContents.getURL() || ''
    if (!win || !url.startsWith('http')) {
      return
    }
    const alive = await win.webContents.executeJavaScript(
      'fetch("api/library/status").then(response => response.ok).catch(() => false)',
      true
    ).catch(() => false)
    if (!alive) {
      win.webContents.reload()
    }
  } catch (err) {
    console.error(err)
  } finally {
    startingServer = false
    serverMisses = 0
  }
}

function loadingHtml() {
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    html, body { height: 100%; margin: 0; background: #111; color: #eee; font: 16px -apple-system, sans-serif; }
    body { display: flex; align-items: center; justify-content: center; }
  </style>
</head>
<body>正在启动 Home Gallery…</body>
</html>`)}`
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 800,
    minHeight: 600,
    title: 'Home Gallery',
    backgroundColor: '#111111',
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(galleryUrl())) {
      shell.openExternal(url)
      return { action: 'deny' }
    }
    return { action: 'allow' }
  })

  await win.loadURL(loadingHtml())
  return win
}

app.setName('Home Gallery')

ipcMain.handle('reveal-file', async (_event, filePath) => {
  if (!filePath || typeof filePath !== 'string') {
    return false
  }
  shell.showItemInFolder(filePath)
  return true
})

ipcMain.handle('pick-folder', async () => {
  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]
  const result = await dialog.showOpenDialog(win, {
    title: '选择照片目录',
    buttonLabel: '添加',
    properties: ['openDirectory', 'createDirectory']
  })
  if (result.canceled || !result.filePaths[0]) {
    return null
  }
  return result.filePaths[0]
})

app.whenReady().then(async () => {
  const win = await createWindow()
  try {
    await ensureFaceServer()
    const already = await probeServer()
    if (!already) {
      startServer()
      await waitForServer()
    }
    await win.loadURL(galleryUrl())
    setInterval(() => {
      ensureServer()
    }, 5000)
  } catch (err) {
    dialog.showErrorBox('Home Gallery 无法启动', err.message || String(err))
    app.quit()
  }
})

app.on('window-all-closed', () => {
  app.quit()
})

app.on('before-quit', () => {
  quitting = true
  stopServer()
})
