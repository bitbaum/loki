import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('lokiRemote', {
  stage: (name: string) => ipcRenderer.send('remote-host-stage', name),
  signal: (signal: unknown) => ipcRenderer.send('remote-host-signal', signal),
  input: (input: unknown) => ipcRenderer.send('remote-host-input', input),
  failed: (message: string) => ipcRenderer.send('remote-host-failed', message),
  stop: () => ipcRenderer.send('remote-host-stop'),
  onSignal: (cb: (signal: unknown) => void) => {
    const handler = (_event: unknown, signal: unknown) => cb(signal)
    ipcRenderer.on('remote-viewer-signal', handler)
  },
  onFrame: (cb: (jpeg: ArrayBuffer) => void) => {
    ipcRenderer.on('remote-host-frame', (_event, jpeg: ArrayBuffer) => cb(jpeg))
  },
})
