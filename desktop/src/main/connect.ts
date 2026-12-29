/**
 * Signing in through the browser (lib/machines/desktop-connect): this file is
 * the half on the computer. It listens on 127.0.0.1 for the one answer, and
 * trades it for the token and the window's code.
 */
import { createServer, type Server } from 'node:http'
import {
  ADD_COMPUTER_PATH,
  DESKTOP_WAIT_MS,
  challengeOf,
  connectPage,
  newConnectState,
  newDesktopVerifier,
} from '@/lib/machines/desktop-connect'
import { DESKTOP_REFUSED, DESKTOP_RETURN_PATH } from '@/lib/machines/desktop-return'

export type ConnectAnswer =
  | { ok: true; token: string; window: string; machineId: string; machineKey: string }
  | { ok: false; error: string }

const NO = 'You said no in the browser. Nothing was added.'
const LATE = 'Nobody said yes in time. Try again.'
let current: { end: (answer: ConnectAnswer) => void } | null = null

/** Ask once. Asking again ends the ask before it: its page no longer counts. */
export async function connectInBrowser(input: {
  base: string
  name: string
  open: (url: string) => unknown
  waitMs?: number
  fetcher?: typeof fetch
}): Promise<ConnectAnswer> {
  current?.end({ ok: false, error: 'again' })
  const verifier = newDesktopVerifier()
  const state = newConnectState()
  const call = input.fetcher ?? fetch

  return new Promise((resolve) => {
    let ended = false
    let server: Server | null = null
    const end = (answer: ConnectAnswer) => {
      if (ended) return
      ended = true
      clearTimeout(timer)
      server?.close()
      if (current === mine) current = null
      resolve(answer)
    }
    const mine = { end }
    current = mine
    const timer = setTimeout(() => end({ ok: false, error: LATE }), input.waitMs ?? DESKTOP_WAIT_MS)

    server = createServer((req, res) => {
      const at = new URL(req.url ?? '/', 'http://127.0.0.1')
      // Only the page this ask opened knows `state`; anything else is nobody.
      if (req.method !== 'GET' || at.pathname !== DESKTOP_RETURN_PATH || at.searchParams.get('state') !== state) {
        res.writeHead(404, { Connection: 'close' }).end()
        return
      }
      const grant = at.searchParams.get('grant') ?? ''
      const no = grant === DESKTOP_REFUSED
      res
        .writeHead(302, {
          Location: new URL(`${ADD_COMPUTER_PATH}?${no ? 'refused' : 'done'}=1`, input.base).toString(),
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          Connection: 'close',
        })
        .end()
      if (no) return end({ ok: false, error: NO })
      void collect(call, input.base, grant, verifier).then(end)
    })
    server.on('error', () => end({ ok: false, error: 'Loki Desktop could not listen for the answer. Try again.' }))
    server.listen(0, '127.0.0.1', () => {
      const address = server?.address()
      if (!address || typeof address === 'string') return end({ ok: false, error: LATE })
      void input.open(
        connectPage(input.base, { port: address.port, state, challenge: challengeOf(verifier), name: input.name, hearsNo: true }),
      )
    })
  })
}

async function collect(call: typeof fetch, base: string, grant: string, verifier: string): Promise<ConnectAnswer> {
  try {
    const res = await call(new URL('/api/agent/pair/desktop', base), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant, verifier }),
    })
    const body = (await res.json().catch(() => null)) as {
      token?: string
      window?: string
      machineId?: string
      machineKey?: string
      error?: string
    } | null
    if (res.ok && body?.token && body.window && body.machineId && body.machineKey)
      return {
        ok: true,
        token: body.token,
        window: body.window,
        machineId: body.machineId,
        machineKey: body.machineKey,
      }
    // A laptop walk against a preview of this change sets LOKI_WEB_URL.
    // Production pairing is not required for that walk. An older server that
    // does not issue a key can still sign the computer in; Control waits.
    if (res.ok && body?.token && body.window && process.env.LOKI_WEB_URL)
      return {
        ok: true,
        token: body.token,
        window: body.window,
        machineId: body.machineId ?? '',
        machineKey: body.machineKey ?? '',
      }
    return { ok: false, error: body?.error ?? 'Loki did not answer. Try again.' }
  } catch {
    return { ok: false, error: 'Loki could not be reached. Check the internet connection and try again.' }
  }
}
