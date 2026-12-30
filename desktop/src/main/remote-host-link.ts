/**
 * The host's signalling link and heartbeat. A reset stream reconnects.
 * A refused heartbeat, or none that succeeds before the idle limit, ends
 * the session locally. No Electron: the lifecycle test drives this file.
 */
import { REMOTE_IDLE_MS, REMOTE_TTL_MS } from '@/lib/remote-session'

export type HostLink = {
  stop: () => void
}

export async function listenHostSignals(input: {
  base: string
  headers: Record<string, string>
  sessionId: string
  signal: AbortSignal
  onSignal: (signal: { type?: string }) => void
  onEnded: () => void
}): Promise<void> {
  while (!input.signal.aborted) {
    const res = await fetch(`${input.base}/api/remote/sessions/${input.sessionId}/signal?role=host`, {
      headers: { ...input.headers, Accept: 'text/event-stream' },
      signal: input.signal,
    }).catch(() => null)
    if (res && (res.status === 404 || res.status === 410)) {
      input.onEnded()
      return
    }
    if (!res?.ok || !res.body) {
      if (input.signal.aborted) return
      await new Promise((r) => setTimeout(r, 200))
      continue
    }
    const reader = res.body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    try {
      while (!input.signal.aborted) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        const parts = buf.split('\n\n')
        buf = parts.pop() ?? ''
        for (const part of parts) {
          const line = part.split('\n').find((l) => l.startsWith('data: '))
          if (!line) continue
          try {
            const signal = JSON.parse(line.slice(6)) as { type?: string }
            input.onSignal(signal)
            if (signal?.type === 'hangup') {
              input.onEnded()
              return
            }
          } catch {
            /* ignore a bad line */
          }
        }
      }
    } catch {
      // A reset stream reconnects. It does not kill the listener.
    }
    if (!input.signal.aborted) await new Promise((r) => setTimeout(r, 200))
  }
}

export function watchHostDeadline(input: {
  startedAt: number
  lastBeatOk: () => number
  onExpired: () => void
  everyMs?: number
}): HostLink {
  const timer = setInterval(() => {
    const now = Date.now()
    if (now - input.lastBeatOk() > REMOTE_IDLE_MS || now - input.startedAt > REMOTE_TTL_MS) {
      input.onExpired()
    }
  }, input.everyMs ?? 5_000)
  return { stop: () => clearInterval(timer) }
}

export async function postHostBeat(input: {
  base: string
  headers: Record<string, string>
  sessionId: string
}): Promise<boolean> {
  const res = await fetch(`${input.base}/api/remote/sessions/${input.sessionId}`, {
    method: 'POST',
    headers: input.headers,
    body: JSON.stringify({ beat: true, role: 'host' }),
  }).catch(() => null)
  return Boolean(res?.ok)
}
