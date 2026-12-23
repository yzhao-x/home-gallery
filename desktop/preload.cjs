const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('homeGallery', {
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  revealFile: (filePath) => ipcRenderer.invoke('reveal-file', filePath)
})
