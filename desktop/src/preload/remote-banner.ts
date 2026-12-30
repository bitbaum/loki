import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('lokiBanner', {
  stop: () => ipcRenderer.send('remote-banner-stop'),
})
