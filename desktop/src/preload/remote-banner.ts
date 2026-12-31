import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('lokiBanner', {
  viewOnly: () => ipcRenderer.invoke('remote-banner-view-only'),
  stop: () => ipcRenderer.send('remote-banner-stop'),
})
