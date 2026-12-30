import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export type LockState = 'locked' | 'unlocked' | 'unknown'
type Query = (args: string[]) => Promise<string>

const run = promisify(execFile)
// At most five calls per check. Keep even the full fallback within the polling interval.
const queryBus: Query = async (args) => {
  const { stdout } = await run('dbus-send', ['--print-reply', '--reply-timeout=125', ...args], {
    encoding: 'utf8',
    timeout: 175,
  })
  return stdout
}

const login1 = 'org.freedesktop.login1'
const sessionPath = '/org/freedesktop/login1/session/'

export async function readLinuxLockState(
  query: Query = queryBus,
  sessionId = process.env.XDG_SESSION_ID,
  pid = process.pid,
): Promise<LockState> {
  const reply = async (args: string[]) => {
    try {
      return await query(args)
    } catch {
      return ''
    }
  }
  const readBoolean = async (args: string[]): Promise<LockState> => {
    const value = (await reply(args)).match(/^\s*(?:variant\s+)?boolean (true|false)\s*$/m)?.[1]
    if (value === 'true') return 'locked'
    if (value === 'false') return 'unlocked'
    return 'unknown'
  }
  const readHint = (path: string) => readBoolean([
    '--system', `--dest=${login1}`, path, 'org.freedesktop.DBus.Properties.Get',
    `string:${login1}.Session`, 'string:LockedHint',
  ])

  for (const path of ['/ScreenSaver', '/org/freedesktop/ScreenSaver']) {
    const state = await readBoolean([
      '--session', '--dest=org.freedesktop.ScreenSaver', path, 'org.freedesktop.ScreenSaver.GetActive',
    ])
    if (state !== 'unknown') return state
  }
  if (sessionId && /^[a-z0-9]+$/i.test(sessionId)) {
    // logind escapes a leading digit in an object path component.
    const component = sessionId.replace(/^\d/, (digit) => `_${digit.charCodeAt(0).toString(16)}`)
    const state = await readHint(sessionPath + component)
    if (state !== 'unknown') return state
  }
  const session = await reply([
    '--system', `--dest=${login1}`, '/org/freedesktop/login1', `${login1}.Manager.GetSessionByPID`,
    `uint32:${pid}`,
  ])
  const path = session.match(/^\s*object path "(\/org\/freedesktop\/login1\/session\/[a-zA-Z0-9_]+)"\s*$/m)?.[1]
  return path ? readHint(path) : 'unknown'
}

export function createLockMonitor(read: () => Promise<LockState>, onUnknown: () => void) {
  let loggedUnknown = false
  const check = async (signal?: AbortSignal): Promise<LockState> => {
    const state = await read()
    if (!signal?.aborted && state === 'unknown' && !loggedUnknown) {
      loggedUnknown = true
      onUnknown()
    }
    return state
  }
  return {
    check,
    watch(allowAway: boolean, signal: AbortSignal, end: () => void, intervalMs = 1000): void {
      if (signal.aborted) return
      let checking = false
      const timer = setInterval(async () => {
        if (checking) return
        checking = true
        const state = await check(signal)
        checking = false
        if (signal.aborted) return
        if (state === 'locked' || (state === 'unknown' && allowAway)) {
          clearInterval(timer)
          end()
        }
      }, intervalMs)
      signal.addEventListener('abort', () => clearInterval(timer), { once: true })
    },
  }
}
