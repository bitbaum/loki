/**
 * Native Electron 43 WebContentsView Multi-Tab Browser Manager for Loki Desktop.
 *
 * Mounts real 60 fps Chromium views inside `mainWindow.contentView`, synced to
 * the right pane's DOM rectangle via IPC. Uses a dedicated persistent cookie
 * partition (`persist:loki-browser`) so logins/passkeys stay local and isolated
 * from Loki's own session cookies, with zero `X-Frame-Options` / CSP blocks.
 */
import { app, BrowserWindow, WebContentsView } from 'electron'
import { canAgentPerform, getDomainPermission, type DomainPermission } from './browser-permissions'
import { attachContextMenu } from './context-menu'

const BROWSER_PARTITION = 'persist:loki-browser'
const MAX_CONSOLE_ERRORS = 15

export interface BrowserTabBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface BrowserTabInfo {
  id: string
  url: string
  title: string
  favicon: string | null
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  domain: string
  permission: DomainPermission
  consoleErrorCount: number
  agentActive: boolean
}

export interface ElementPickResult {
  url: string
  title: string
  selector: string
  tag: string
  text: string
  rect: { x: number; y: number; width: number; height: number }
  consoleErrors: string[]
  screenshotDataUrl?: string
}

export type AgentTabInspectResult =
  | {
      ok: true
      url: string
      title: string
      text: string
      elements: Array<{ n: number; tag: string; label: string; selector: string }>
      consoleErrors: string[]
      screenshotDataUrl: string
    }
  | {
      ok: false
      reason: 'not_found' | 'permission_required' | 'failed'
      domain?: string
      permission?: DomainPermission
      error: string
    }

interface ManagedTab {
  id: string
  view: WebContentsView
  url: string
  title: string
  favicon: string | null
  loading: boolean
  consoleErrors: string[]
  agentActive: boolean
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return 'about:blank'
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (/^localhost(:\d+)?(\/|$)/i.test(trimmed) || /^127\.0\.0\.1(:\d+)?(\/|$)/.test(trimmed)) {
    return `http://${trimmed}`
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) {
    return `https://${trimmed}`
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`
}

function isSafeBrowserUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export class DesktopTabManager {
  private host: BrowserWindow
  private tabs = new Map<string, ManagedTab>()
  private activeId: string | null = null
  private visible = false
  private bounds: BrowserTabBounds = { x: 0, y: 0, width: 0, height: 0 }
  private counter = 0
  private onChange: (snapshot: { tabs: BrowserTabInfo[]; activeId: string | null }) => void

  constructor(
    host: BrowserWindow,
    onChange: (snapshot: { tabs: BrowserTabInfo[]; activeId: string | null }) => void,
  ) {
    this.host = host
    this.onChange = onChange
    this.host.on('closed', () => this.destroyAll())
  }

  private emit(): void {
    if (this.host.isDestroyed()) return
    this.onChange({
      tabs: this.listTabs(),
      activeId: this.activeId,
    })
  }

  private toInfo(tab: ManagedTab): BrowserTabInfo {
    const wc = tab.view.webContents
    const url = wc.isDestroyed() ? tab.url : wc.getURL() || tab.url
    const perm = getDomainPermission(url)
    return {
      id: tab.id,
      url,
      title: tab.title || perm.domain || url,
      favicon: tab.favicon,
      loading: tab.loading,
      canGoBack: !wc.isDestroyed() && wc.navigationHistory.canGoBack(),
      canGoForward: !wc.isDestroyed() && wc.navigationHistory.canGoForward(),
      domain: perm.domain,
      permission: perm.permission,
      consoleErrorCount: tab.consoleErrors.length,
      agentActive: tab.agentActive,
    }
  }

  listTabs(): BrowserTabInfo[] {
    return Array.from(this.tabs.values()).map((t) => this.toInfo(t))
  }

  getActiveId(): string | null {
    return this.activeId
  }

  createTab(rawUrl: string, activate = true): BrowserTabInfo {
    const id = `tab-${++this.counter}`
    const url = normalizeUrl(rawUrl)
    const view = new WebContentsView({
      webPreferences: {
        partition: BROWSER_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })

    const tab: ManagedTab = {
      id,
      view,
      url,
      title: url.replace(/^https?:\/\//, ''),
      favicon: null,
      loading: true,
      consoleErrors: [],
      agentActive: false,
    }
    this.tabs.set(id, tab)

    const wc = view.webContents
    attachContextMenu(wc, { devTools: !app.isPackaged })
    wc.setWindowOpenHandler(({ url: popupUrl }) => {
      if (isSafeBrowserUrl(popupUrl)) {
        // Open target=_blank links as a real sibling tab right inside Loki Desktop.
        this.createTab(popupUrl, true)
      }
      return { action: 'deny' }
    })

    wc.on('did-start-loading', () => {
      tab.loading = true
      this.emit()
    })
    wc.on('did-stop-loading', () => {
      tab.loading = false
      tab.url = wc.getURL() || tab.url
      this.emit()
    })
    wc.on('did-navigate', (_e, nextUrl) => {
      tab.url = nextUrl
      tab.consoleErrors = []
      this.emit()
    })
    wc.on('did-navigate-in-page', (_e, nextUrl) => {
      tab.url = nextUrl
      this.emit()
    })
    wc.on('page-title-updated', (_e, title) => {
      tab.title = title
      this.emit()
    })
    wc.on('page-favicon-updated', (_e, favicons) => {
      tab.favicon = favicons[0] ?? null
      this.emit()
    })
    wc.on('console-message', (details) => {
      if (details.level === 'error') {
        tab.consoleErrors.push(details.message.slice(0, 300))
        if (tab.consoleErrors.length > MAX_CONSOLE_ERRORS) tab.consoleErrors.shift()
        this.emit()
      }
    })

    if (isSafeBrowserUrl(url)) {
      void wc.loadURL(url).catch(() => {})
    }

    if (activate) {
      this.activateTab(id)
    } else {
      this.emit()
    }
    return this.toInfo(tab)
  }

  activateTab(id: string | null): void {
    if (this.host.isDestroyed()) return
    if (this.activeId && this.activeId !== id) {
      const prev = this.tabs.get(this.activeId)
      if (prev) {
        try {
          this.host.contentView.removeChildView(prev.view)
        } catch {
          /* already detached */
        }
      }
    }
    this.activeId = id && this.tabs.has(id) ? id : null
    this.syncActiveView()
    this.emit()
  }

  closeTab(id: string): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    const wasActive = this.activeId === id
    try {
      this.host.contentView.removeChildView(tab.view)
    } catch {
      /* ignore */
    }
    if (!tab.view.webContents.isDestroyed()) {
      tab.view.webContents.close({ waitForBeforeUnload: false })
    }
    this.tabs.delete(id)
    if (wasActive) {
      const remaining = Array.from(this.tabs.keys())
      this.activeId = remaining.length > 0 ? remaining[remaining.length - 1] ?? null : null
      this.syncActiveView()
    }
    this.emit()
  }

  navigate(id: string, rawUrl: string): boolean {
    const tab = this.tabs.get(id)
    if (!tab || tab.view.webContents.isDestroyed()) return false
    const url = normalizeUrl(rawUrl)
    if (!isSafeBrowserUrl(url)) return false
    tab.url = url
    void tab.view.webContents.loadURL(url).catch(() => {})
    this.emit()
    return true
  }

  goBack(id: string): void {
    const wc = this.tabs.get(id)?.view.webContents
    if (wc && !wc.isDestroyed() && wc.navigationHistory.canGoBack()) {
      wc.navigationHistory.goBack()
    }
  }

  goForward(id: string): void {
    const wc = this.tabs.get(id)?.view.webContents
    if (wc && !wc.isDestroyed() && wc.navigationHistory.canGoForward()) {
      wc.navigationHistory.goForward()
    }
  }

  reload(id: string): void {
    const wc = this.tabs.get(id)?.view.webContents
    if (wc && !wc.isDestroyed()) wc.reload()
  }

  toggleDevTools(id: string): void {
    const wc = this.tabs.get(id)?.view.webContents
    if (!wc || wc.isDestroyed()) return
    if (wc.isDevToolsOpened()) wc.closeDevTools()
    else wc.openDevTools({ mode: 'detach' })
  }

  /** Sync bounds from React right-pane viewport ResizeObserver. */
  setBounds(bounds: BrowserTabBounds): void {
    this.bounds = {
      x: Math.max(0, Math.round(bounds.x)),
      y: Math.max(0, Math.round(bounds.y)),
      width: Math.max(0, Math.round(bounds.width)),
      height: Math.max(0, Math.round(bounds.height)),
    }
    this.syncActiveView()
  }

  /** Hide native WebContentsView whenever modals, dropdowns, or Cmd+K open. */
  setVisible(visible: boolean): void {
    if (this.visible === visible) return
    this.visible = visible
    this.syncActiveView()
  }

  /** Notify renderer after a domain permission changes so shields update immediately. */
  refreshPermissions(): void {
    this.emit()
  }

  private syncActiveView(): void {
    if (this.host.isDestroyed()) return
    const tab = this.activeId ? this.tabs.get(this.activeId) : null
    if (!tab) return
    const shouldMount = this.visible && this.bounds.width >= 40 && this.bounds.height >= 40
    const mounted = this.host.contentView.children.includes(tab.view)
    if (shouldMount) {
      if (!mounted) this.host.contentView.addChildView(tab.view)
      tab.view.setBounds(this.bounds)
    } else if (mounted) {
      this.host.contentView.removeChildView(tab.view)
    }
  }

  /**
   * Click-to-Fix Element Picker: lets the user click any element inside the
   * real right-pane browser tab to capture selector + text + console errors +
   * screenshot for the active agent.
   */
  async startElementPicker(id: string): Promise<ElementPickResult | null> {
    const tab = this.tabs.get(id)
    if (!tab || tab.view.webContents.isDestroyed()) return null
    const wc = tab.view.webContents
    const picked = (await wc.executeJavaScript(
      `new Promise((resolve) => {
        const box = document.createElement('div');
        box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #E06B3A;background:rgba(224,107,58,0.14);border-radius:4px;transition:all 60ms ease;';
        document.documentElement.appendChild(box);
        const cssPath = (el) => {
          if (!el || el.nodeType !== 1) return '';
          if (el.id) return '#' + CSS.escape(el.id);
          const parts = [];
          let cur = el;
          while (cur && cur.nodeType === 1 && parts.length < 4) {
            let sel = cur.tagName.toLowerCase();
            if (cur.classList && cur.classList.length) {
              sel += '.' + Array.from(cur.classList).slice(0, 2).map(c => CSS.escape(c)).join('.');
            }
            parts.unshift(sel);
            cur = cur.parentElement;
          }
          return parts.join(' > ');
        };
        const cleanup = () => {
          box.remove();
          window.removeEventListener('mousemove', onMove, true);
          window.removeEventListener('click', onClick, true);
          window.removeEventListener('keydown', onKey, true);
        };
        const onMove = (e) => {
          const el = document.elementFromPoint(e.clientX, e.clientY);
          if (!el) return;
          const r = el.getBoundingClientRect();
          box.style.left = r.left + 'px';
          box.style.top = r.top + 'px';
          box.style.width = r.width + 'px';
          box.style.height = r.height + 'px';
        };
        const onKey = (e) => {
          if (e.key === 'Escape') { cleanup(); resolve(null); }
        };
        const onClick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          const el = document.elementFromPoint(e.clientX, e.clientY);
          const r = el ? el.getBoundingClientRect() : { x: 0, y: 0, width: 0, height: 0 };
          cleanup();
          resolve(el ? {
            selector: cssPath(el),
            tag: el.tagName.toLowerCase(),
            text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 200),
            rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
          } : null);
        };
        window.addEventListener('mousemove', onMove, true);
        window.addEventListener('click', onClick, true);
        window.addEventListener('keydown', onKey, true);
      })`,
      true,
    )) as Omit<ElementPickResult, 'url' | 'title' | 'consoleErrors' | 'screenshotDataUrl'> | null

    if (!picked) return null
    let screenshotDataUrl: string | undefined
    try {
      const img = await wc.capturePage()
      screenshotDataUrl = img.toDataURL()
    } catch {
      /* optional screenshot */
    }
    return {
      ...picked,
      url: wc.getURL(),
      title: wc.getTitle(),
      consoleErrors: [...tab.consoleErrors],
      screenshotDataUrl,
    }
  }

  /** Permission-gated agent inspection of an active desktop browser tab. */
  async agentInspectTab(id: string): Promise<AgentTabInspectResult> {
    const tab = this.tabs.get(id)
    if (!tab || tab.view.webContents.isDestroyed()) {
      return { ok: false, reason: 'not_found', error: 'Browser tab not found.' }
    }
    const wc = tab.view.webContents
    const url = wc.getURL() || tab.url
    const check = canAgentPerform(url, 'read')
    if (!check.allowed) {
      return {
        ok: false,
        reason: 'permission_required',
        domain: check.domain,
        permission: check.permission,
        error: `Domain "${check.domain}" requires permission (${check.permission}) before an agent can read it.`,
      }
    }

    tab.agentActive = true
    this.emit()
    try {
      const snap = (await wc.executeJavaScript(
        `(() => {
          const text = (document.body?.innerText || '').trim().slice(0, 6000);
          const nodes = Array.from(document.querySelectorAll('a,button,input,textarea,select,[role="button"]')).slice(0, 40);
          const elements = nodes.map((el, idx) => ({
            n: idx + 1,
            tag: el.tagName.toLowerCase(),
            label: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || '').trim().slice(0, 80),
            selector: el.id ? '#' + CSS.escape(el.id) : el.tagName.toLowerCase(),
          }));
          return { text, elements };
        })()`,
        true,
      )) as { text: string; elements: Array<{ n: number; tag: string; label: string; selector: string }> }
      const img = await wc.capturePage()
      return {
        ok: true,
        url,
        title: wc.getTitle(),
        text: snap.text,
        elements: snap.elements,
        consoleErrors: [...tab.consoleErrors],
        screenshotDataUrl: img.toDataURL(),
      }
    } catch (e) {
      return { ok: false, reason: 'failed', error: (e as Error).message || 'inspect failed' }
    } finally {
      tab.agentActive = false
      this.emit()
    }
  }

  destroyAll(): void {
    for (const id of Array.from(this.tabs.keys())) {
      this.closeTab(id)
    }
  }
}
