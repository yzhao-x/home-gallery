const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const desktopDir = path.resolve(__dirname, '..')
const galleryRoot = path.resolve(desktopDir, '..')
const nodePath = execFileSync('/usr/bin/which', ['node'], { encoding: 'utf8' }).trim()

const runtime = {
  galleryRoot,
  nodePath,
  port: 3000
}

fs.writeFileSync(path.join(desktopDir, 'runtime.json'), JSON.stringify(runtime, null, 2) + '\n')
console.log(`runtime: node ${nodePath}`)
console.log(`runtime: gallery ${galleryRoot}`)
