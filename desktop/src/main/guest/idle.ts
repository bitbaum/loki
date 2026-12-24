/**
 * Is nobody using this computer now? The rule "only while you are not using
 * it" rests on this answer, so it says yes only on proof: on wall power, little
 * load, no session of the owner's at work, and nobody at the keyboard for ten
 * minutes. What cannot be read counts as in use.
 */
import os from 'node:os'
import { quietExec } from '@/lib/quiet-exec'
import { isServerRunner } from '@/lib/machines/server-role'
import { readPowerSource, type PowerSource } from '../power-source'
import { isPtyBusy, listPtyTabs } from '../pty-runtime'

const AWAY_SECONDS = 10 * 60

export function isIdle(now: {
  power: PowerSource | null
  load: number
  cpus: number
  working: boolean
  away: boolean
}): boolean {
  return now.power === 'ac' && now.load < now.cpus * 0.25 && !now.working && now.away
}

/**
 * Has nobody touched it for a while? Loki Desktop knows on a Mac, on Windows
 * and under X11. Under Wayland the number it gets counts only some windows, so
 * there only the session's own word counts: locked, or idle.
 */
async function personAway(secondsAway: (() => number) | null): Promise<boolean> {
  if (isServerRunner()) return true
  if (process.platform === 'linux' && process.env.XDG_SESSION_TYPE !== 'x11') {
    const session = process.env.XDG_SESSION_ID
    if (!session) return false
    const said = await quietExec(
      'loginctl',
      ['show-session', session, '--property=LockedHint', '--property=IdleHint'],
      { timeout: 3_000 },
    )
    return said.ok && /=yes/.test(said.stdout)
  }
  return secondsAway !== null && secondsAway() >= AWAY_SECONDS
}

export async function computerIdle(secondsAway: (() => number) | null): Promise<boolean> {
  try {
    return isIdle({
      power: readPowerSource(),
      load: os.loadavg()[0] ?? Infinity,
      cpus: os.cpus().length,
      working: listPtyTabs().some((tab) => isPtyBusy(tab)),
      away: await personAway(secondsAway),
    })
  } catch {
    return false
  }
}
