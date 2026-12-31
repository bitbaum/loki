/**
 * Loki's own consent card. A system message box can hide behind other windows
 * and does not say who is asking. This card stays on top, takes focus, and
 * closes when the countdown ends.
 */
import { REMOTE_CONSENT_TIMEOUT_MS } from '@/lib/remote-session'
import { consentCopy } from '@/lib/remote-consent-copy'

export type ConsentAsk = {
  machineName: string
  permission: 'view' | 'control'
  sameAccount: boolean
  requesterName?: string | null
  viewerPlace?: string | null
  viewerBrowser?: string | null
}

type ConsentAnswer = 'allow' | 'decline' | 'timed-out'
type ConsentForTests = ConsentAnswer | ((ask: ConsentAsk, withdrawn?: AbortSignal) => Promise<ConsentAnswer>)

let consentForTests: ConsentForTests | null = null

/**
 * The lifecycle test has no display. It answers the card without opening
 * one, at once or in its own time (to stand in for a person who has not
 * answered yet).
 */
export function setConsentForTests(answer: ConsentForTests | null): void {
  consentForTests = answer
}

/**
 * Ask the person at this computer. `withdrawn` ends the question when the one
 * who asked no longer waits: the card closes, and the answer reads as a no.
 */
export async function askConsent(ask: ConsentAsk, withdrawn?: AbortSignal): Promise<ConsentAnswer> {
  if (withdrawn?.aborted) return 'decline'
  if (typeof consentForTests === 'function') return consentForTests(ask, withdrawn)
  if (consentForTests) return consentForTests
  const { BrowserWindow } = await import('electron')
  const win = new BrowserWindow({
    width: 450,
    useContentSize: true,
    height: 490,
    show: false,
    alwaysOnTop: true,
    focusable: true,
    resizable: false,
    minimizable: false,
    fullscreenable: false,
    title: 'Loki',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  const control = ask.permission === 'control'
  const html = consentHtml(ask, control)

  return await new Promise((resolve) => {
    let done = false
    const finish = (answer: ConsentAnswer) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (!win.isDestroyed()) win.close()
      resolve(answer)
    }
    const timer = setTimeout(() => finish('timed-out'), REMOTE_CONSENT_TIMEOUT_MS)
    withdrawn?.addEventListener('abort', () => finish('decline'), { once: true })
    win.webContents.on('will-navigate', (event, url) => {
      event.preventDefault()
      finish(url === 'loki-consent:allow' ? 'allow' : 'decline')
    })
    win.on('closed', () => finish('decline'))
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).then(() => {
      if (done) return
      win.show()
      win.focus()
    }).catch(() => finish('decline'))
  })
}

export function consentHtml(ask: ConsentAsk, control: boolean): string {
  const copy = consentCopy({ ...ask, permission: control ? 'control' : 'view' })
  const title = copy.title
  const body = copy.body
  const rule = control
    ? 'You can both click and type on this desktop. Choose View only to take back the keyboard and mouse, or Stop to end sharing.'
    : 'They can see your screen, including notifications. You keep the keyboard and mouse. Stop sharing at any time from the banner.'
  const seconds = Math.round(REMOTE_CONSENT_TIMEOUT_MS / 1000)
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    :root { color-scheme:light dark; font:15px/1.45 system-ui,sans-serif; }
    * { box-sizing:border-box; }
    body { margin:0; background:Canvas; color:CanvasText; height:100vh; display:flex; flex-direction:column; }
    main { flex:1; overflow:auto; padding:24px 26px 4px; overflow-wrap:anywhere; }
    .kicker,#left { font-size:13px; opacity:.78; margin:0; }
    h1 { font-size:23px; line-height:1.2; margin:14px 0; letter-spacing:-.5px; }
    section { border-radius:16px; background:color-mix(in srgb,CanvasText 6%,Canvas); padding:14px; }
    strong { display:block; margin-bottom:5px; }
    footer { padding:12px 24px 20px; }
    .row { display:flex; gap:10px; margin-top:12px; }
    button { min-height:46px; flex:1; border-radius:999px; border:1px solid GrayText; background:Canvas; color:CanvasText; font:inherit; cursor:pointer; }
    button.allow { background:CanvasText; color:Canvas; border-color:CanvasText; }
  </style></head><body>
    <main>
      <p class="kicker">Loki · ${escapeHtml(ask.machineName)}</p>
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(body)}</p>
      <section><strong>${control ? 'Shared control' : 'View only'} · This session</strong>${escapeHtml(rule)}</section>
    </main>
    <footer>
      <p id="left">Closes in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} without approval.</p>
      <div class="row">
        <button type="button" id="no">Not now</button>
        <button type="button" class="allow" id="yes">${control ? 'Allow control' : 'Allow viewing'}</button>
      </div>
    </footer>
    <script>
      const ends = Date.now() + ${REMOTE_CONSENT_TIMEOUT_MS};
      const left = document.getElementById('left');
      setInterval(() => {
        const s = Math.max(0, Math.ceil((ends - Date.now()) / 1000));
        left.textContent = 'Closes in ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' without approval.';
      }, 250);
      document.getElementById('no').onclick = () => { location.href = 'loki-consent:decline' };
      document.getElementById('yes').onclick = () => { location.href = 'loki-consent:allow' };
    </script>
  </body></html>`
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch)
}
