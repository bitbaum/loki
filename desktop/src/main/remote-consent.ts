/**
 * Loki's own consent card. A system message box can hide behind other windows
 * and does not say who is asking. This card stays on top, takes focus, and
 * closes when the countdown ends.
 */
import { REMOTE_CONSENT_TIMEOUT_MS } from '@/lib/remote-session'

export type ConsentAsk = {
  machineName: string
  requester: string
  permission: 'view' | 'control'
}

let consentForTests: 'allow' | 'decline' | 'timed-out' | null = null

/** The lifecycle test has no display. It answers the card without opening one. */
export function setConsentForTests(answer: 'allow' | 'decline' | 'timed-out' | null): void {
  consentForTests = answer
}

export async function askConsent(ask: ConsentAsk): Promise<'allow' | 'decline' | 'timed-out'> {
  if (consentForTests) return consentForTests
  const { BrowserWindow, ipcMain } = await import('electron')
  const win = new BrowserWindow({
    width: 420,
    height: 520,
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
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  win.show()
  win.focus()

  return await new Promise((resolve) => {
    let done = false
    const finish = (answer: 'allow' | 'decline' | 'timed-out') => {
      if (done) return
      done = true
      clearTimeout(timer)
      ipcMain.removeListener('remote-consent-answer', onAnswer)
      if (!win.isDestroyed()) win.close()
      resolve(answer)
    }
    const onAnswer = (_event: unknown, answer: unknown) => {
      finish(answer === 'allow' ? 'allow' : 'decline')
    }
    const timer = setTimeout(() => finish('timed-out'), REMOTE_CONSENT_TIMEOUT_MS)
    ipcMain.on('remote-consent-answer', onAnswer)
    win.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith('loki-consent:')) return
      event.preventDefault()
      finish(url.endsWith('allow') ? 'allow' : 'decline')
    })
    win.on('closed', () => finish('decline'))
  })
}

export function consentHtml(ask: ConsentAsk, control: boolean): string {
  const title = control
    ? `Let ${ask.requester} control this computer?`
    : `Let ${ask.requester} see this screen?`
  const body = control
    ? `${ask.requester}, signed in to your Loki account, is asking to control this computer, ${ask.machineName}.`
    : `${ask.requester}, signed in to your Loki account, is asking to see this computer, ${ask.machineName}.`
  const rule = control
    ? 'Control. They can see this screen and use its keyboard and mouse. This lasts only for this session.'
    : 'View only. They can see this screen. They can’t use the keyboard or mouse. This lasts only for this session.'
  const seconds = Math.round(REMOTE_CONSENT_TIMEOUT_MS / 1000)
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    :root { color-scheme: dark; }
    body { margin:0; min-height:100vh; background:#121212; color:#f4f4f4; font:16px/1.4 system-ui,sans-serif; padding:24px; box-sizing:border-box; }
    .kicker { color:#b3b3b3; font-size:13px; }
    h1 { font-size:22px; margin:12px 0; }
    p { color:#c8c8c8; }
    .row { display:flex; gap:8px; margin-top:24px; }
    button { min-height:44px; flex:1; border-radius:999px; border:1px solid #666; background:transparent; color:#f4f4f4; font:inherit; }
    button.allow { background:#f4f4f4; color:#111; border-color:#f4f4f4; }
  </style></head><body>
    <p class="kicker">Loki · ${escapeHtml(ask.machineName)}</p>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(body)}</p>
    <p>${escapeHtml(rule)}</p>
    <p id="left">Closes in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}. If nobody answers, it counts as Not now and nothing is shared.</p>
    <div class="row">
      <button type="button" id="no">Not now</button>
      <button type="button" class="allow" id="yes">Allow</button>
    </div>
    <script>
      const ends = Date.now() + ${REMOTE_CONSENT_TIMEOUT_MS};
      const left = document.getElementById('left');
      setInterval(() => {
        const s = Math.max(0, Math.ceil((ends - Date.now()) / 1000));
        left.textContent = 'Closes in ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + '. If nobody answers, it counts as Not now and nothing is shared.';
      }, 250);
      document.getElementById('no').onclick = () => { location.href = 'loki-consent:decline' };
      document.getElementById('yes').onclick = () => { location.href = 'loki-consent:allow' };
    </script>
  </body></html>`
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch)
}
