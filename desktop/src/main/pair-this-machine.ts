/**
 * A computer that was already on the account gets its machine key after the
 * person at that computer says yes. Auto-mint does the same from the
 * signed-in window.
 */
import { hostname } from 'node:os'
import { machineId, machineKey, rememberPairedIdentity } from './machine-id'

let asked = false

export async function pairThisMachine(input: {
  base: string
  token: string
  ask: () => Promise<boolean>
}): Promise<{ ok: boolean; error?: string }> {
  if (machineKey()) return { ok: true }
  if (asked) return { ok: false, error: 'Pairing was already asked.' }
  asked = true
  if (!(await input.ask())) return { ok: false, error: 'Not paired.' }
  const res = await fetch(new URL('/api/agent/pair/key', input.base), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ machineId: machineId(), name: hostname() }),
  }).catch(() => null)
  const body = (await res?.json().catch(() => null)) as {
    machineId?: string
    machineKey?: string
    error?: string
  } | null
  if (!res?.ok || !body?.machineId || !body.machineKey)
    return { ok: false, error: body?.error ?? 'Loki did not issue a machine key.' }
  rememberPairedIdentity(body.machineId, body.machineKey)
  return { ok: true }
}

export async function askPairLocally(): Promise<boolean> {
  const { dialog } = await import('electron')
  const answer = await dialog.showMessageBox({
    type: 'question',
    buttons: ['Not now', 'Pair this machine'],
    defaultId: 0,
    cancelId: 0,
    message: 'Pair this machine with Loki?',
    detail:
      'This lets Loki tell this computer from another sign-in. Watching and control need it. Nothing is paired until you say yes.',
  })
  return answer.response === 1
}
