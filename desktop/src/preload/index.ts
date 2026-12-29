import { contextBridge, ipcRenderer } from 'electron'

// `window.fleetRunner` — the IPC bridge from the web shell (Next.js app
// loaded from loki.orangecat.ch) into Loki Desktop's main process.
//
// Every method must justify itself with a real local-only capability:
// something the cloud literally cannot do because it requires reaching
// into the user's machine. The web app uses
// `navigator.userAgent.includes('FleetRunner/')` to detect this object
// is present and degrade gracefully when running in a browser.
//
// v0.7.4 cleanup: dropped ping/getRuntimeStatus/getProjects/dispatchIntent/
// getCurrentState/probeCloud/switchToCloud — those were used only by the
// bundled renderer (now removed). The surviving methods are all consumed
// by the web shell.
const desktopBridge = {
  // Token persistence — auto-mint reads/writes this so the signed-in browser
  // session can hand a freshly-minted ck_* down to the local poller + pusher
  // without copy-paste.
  saveToken: (token: string) => ipcRenderer.invoke('save-token', token),
  saveMachineKey: (machineId: string, machineKey: string) =>
    ipcRenderer.invoke('save-machine-key', machineId, machineKey),
  loadToken: () => ipcRenderer.invoke('load-token'),
  clearToken: () => ipcRenderer.invoke('clear-token'),
  // "Continue in your browser": the browser, where this person is signed in,
  // says yes; Loki Desktop then opens the signed-in page itself. v0.8.99+.
  connectInBrowser: (): Promise<{ ok: true } | { ok: false; error: string }> =>
    ipcRenderer.invoke('connect-in-browser'),
  getConfigDir: () => ipcRenderer.invoke('get-config-dir'),
  getMachineIdentity: (): Promise<{ machineId: string; hostname: string }> =>
    ipcRenderer.invoke('get-machine-id'),
  machinePaired: (): Promise<boolean> => ipcRenderer.invoke('machine-paired'),

  // Command poller status. Renderers either pull a snapshot
  // (`getPollerStatus`) for an immediate read or subscribe via
  // `onPollerStatus` and react to every state transition (the returned
  // function unsubscribes; React effects must call it on cleanup to
  // avoid stacking listeners across re-mounts).
  getPollerStatus: () => ipcRenderer.invoke('get-poller-status'),
  onPollerStatus: (cb: (status: unknown) => void) => {
    const handler = (_event: unknown, status: unknown) => cb(status)
    ipcRenderer.on('poller-status', handler)
    return () => ipcRenderer.removeListener('poller-status', handler)
  },

  // Local prerequisite scan — surfaces whether agent CLIs (claude, codex,
  // grok, gemini, cursor) are on PATH. The web app uses this
  // to render an "Install Claude" CTA instead of silently dispatching to
  // a missing binary.
  getInstalledCLIs: (): Promise<{
    agents: Record<string, boolean>;
  }> => ipcRenderer.invoke('get-installed-clis'),

  // Local /dev scan — walks ~/dev, ~/code, ~/Code, ~/Projects (overridable
  // via LOKI_DEV_ROOTS) for git repos. The web app uses this to
  // surface "we see your local repos, register them?" CTAs alongside the
  // GitHub-side suggestions on /control. Returns up to 50 most-recent.
  getLocalDevProjects: (): Promise<{
    projects: Array<{ name: string; path: string; mtimeMs: number; remoteUrl: string | null }>;
  }> => ipcRenderer.invoke('get-local-dev-projects'),

  // Peek tab — the retained output of the agent's owned terminal, without
  // requiring the user to switch their focused terminal. Returns plain
  // text with ANSI escapes stripped, ready to render in <pre>. v0.7.2+ —
  // older builds don't expose this, so callers must typeof-check.
  peekTab: (tab: string): Promise<{ ok: true; content: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('peek-tab', tab),

  // Reload the web shell from the offline page's retry button. Only
  // available on the offline page; the cloud /control surface doesn't
  // need this because it already has standard browser reload.
  reloadWebShell: (): Promise<boolean> => ipcRenderer.invoke('reload-web-shell'),

  // Auto-update state for the UpdateBanner: read once on mount, then
  // followed. quitAndInstall() installs what is downloaded and opens the app
  // again (on Ubuntu after the system's password window); false: it did not.
  getUpdateState: (): Promise<unknown> => ipcRenderer.invoke('get-update-state'),
  onUpdateState: (cb: (state: unknown) => void) => {
    const handler = (_event: unknown, state: unknown) => cb(state)
    ipcRenderer.on('update-state', handler)
    return () => ipcRenderer.removeListener('update-state', handler)
  },
  quitAndInstall: (): Promise<boolean> => ipcRenderer.invoke('quit-and-install'),

  // Workbench windows — a pane of Loki's own, or the project's site, beside
  // this window or on the other display. The web shell cannot window.open
  // here (every new window is sent to the default browser), so this is the
  // one way a second window exists; the main process places it from the
  // real display list (main/workbench-windows.ts). v0.8.63+.
  openWorkbenchWindow: (
    url: string,
    placement: 'beside' | 'other-screen'
  ): Promise<{ ok: true; displays: number } | { ok: false; error: string }> =>
    ipcRenderer.invoke('open-workbench-window', url, placement),

  // Native Electron 43 WebContentsView multi-tab browser inside the right pane.
  browserTabs: {
    list: () => ipcRenderer.invoke('desktop-tabs-list'),
    create: (url: string, activate = true) => ipcRenderer.invoke('desktop-tabs-create', url, activate),
    activate: (id: string | null) => ipcRenderer.invoke('desktop-tabs-activate', id),
    close: (id: string) => ipcRenderer.invoke('desktop-tabs-close', id),
    navigate: (id: string, url: string) => ipcRenderer.invoke('desktop-tabs-navigate', id, url),
    goBack: (id: string) => ipcRenderer.invoke('desktop-tabs-back', id),
    goForward: (id: string) => ipcRenderer.invoke('desktop-tabs-forward', id),
    reload: (id: string) => ipcRenderer.invoke('desktop-tabs-reload', id),
    toggleDevTools: (id: string) => ipcRenderer.invoke('desktop-tabs-devtools', id),
    setBounds: (bounds: { x: number; y: number; width: number; height: number }) =>
      ipcRenderer.invoke('desktop-tabs-bounds', bounds),
    setVisible: (visible: boolean) => ipcRenderer.invoke('desktop-tabs-visible', visible),
    pickElement: (id: string) => ipcRenderer.invoke('desktop-tabs-pick-element', id),
    inspect: (id: string) => ipcRenderer.invoke('desktop-tabs-inspect', id),
    onChanged: (cb: (snapshot: unknown) => void) => {
      const handler = (_e: unknown, snapshot: unknown) => cb(snapshot)
      ipcRenderer.on('desktop-tabs-changed', handler)
      return () => ipcRenderer.removeListener('desktop-tabs-changed', handler)
    },
  },

  // Per-domain browser permission vault (allow / read-only / ask / block).
  browserPermissions: {
    get: (urlOrHost: string) => ipcRenderer.invoke('browser-perm-get', urlOrHost),
    set: (urlOrHost: string, permission: 'allow' | 'read-only' | 'ask' | 'block') =>
      ipcRenderer.invoke('browser-perm-set', urlOrHost, permission),
    list: () => ipcRenderer.invoke('browser-perm-list'),
  },

  // Localhost dev-server auto-detector for the New Tab view.
  scanLocalDevPorts: () => ipcRenderer.invoke('scan-local-ports'),

  // Read-only local git diff & file browser for the right-pane Diff / Files tabs.
  localWorkspace: {
    gitDiff: (repoPath: string) => ipcRenderer.invoke('local-workspace-diff', repoPath),
    listFiles: (repoPath: string, relDir = '') =>
      ipcRenderer.invoke('local-workspace-files', repoPath, relDir),
    readFile: (repoPath: string, relPath: string) =>
      ipcRenderer.invoke('local-workspace-read-file', repoPath, relPath),
  },

  // Native keyboard commands forwarded even when focus is inside a WebContentsView.
  onDesktopCommand: (cb: (command: string) => void) => {
    const handler = (_e: unknown, command: string) => cb(command)
    ipcRenderer.on('desktop-command', handler)
    return () => ipcRenderer.removeListener('desktop-command', handler)
  },
}

// Canonical bridge name for Loki Desktop (`window.lokiDesktop`). Keep
// `window.fleetRunner` as a compatibility alias while older pages migrate.
contextBridge.exposeInMainWorld('lokiDesktop', desktopBridge)
contextBridge.exposeInMainWorld('fleetRunner', desktopBridge)
