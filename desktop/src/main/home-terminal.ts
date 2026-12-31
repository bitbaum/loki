/**
 * Builder side of the home terminal (src/lib/home-terminal.ts): one Claude
 * Code that belongs to no project, in a multiplexer session when the machine
 * has one, shown through a PTY this builder owns like every other tab — so
 * peek-stream draws it and the keystroke lane types into it, key for key.
 *
 * The PTY is a client of the session, not the session: closing the tab or
 * restarting the builder detaches, and the next open attaches again.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { executor } from '@/lib/agent-execution'
import {
  HOME_MUX_SESSION,
  HOME_TAB,
  existingAbducoCommand,
  existingTmuxCommand,
  existingZellijCommand,
  homeAttachCommand,
  homeInnerScriptFor,
  homeLaunchCommand,
  isHomeTab,
  parseAttachTarget,
  pickHomeMux,
  type HomeMux,
  type HomeTerminalInfo,
  type HomeTool,
} from '@/lib/home-terminal'
import { lokiUpdatesTools } from '@/lib/agents/tool-updates'
import { EXIT_SETTLE_MS, forgetTab, rememberTab } from './tab-memory'
import { runnerWorkspaceId } from './pty-runtime'

const exitWatch = new Map<string, () => void>()
let opened: { mux: HomeMux; session?: string; tool: HomeTool } | null = null

// A multiplexer uses the smallest attached client. End only our client
// when its last viewer leaves. A reconnect or a new launch cancels release.
let pendingRelease: ReturnType<typeof setTimeout> | undefined

let viewed = false

/**
 * The home terminal whose client was ended for lack of a viewer, and what it
 * was. It is still the person's open terminal: this computer goes on listing
 * it, and its client is attached again when a viewer returns. Without this a
 * phone that was locked for a minute came back to an empty screen, and the
 * page showing it never asked for it again.
 */
let letGo: { session?: string; tool: HomeTool; cols?: number; rows?: number } | null = null
let comingBack: Promise<boolean> | null = null
/** The size its last viewer drew it at: attached again, it is that size at once. */
let lastSize: { cols: number; rows: number } | null = null

export function setHomeViewed(active: boolean): void {
  viewed = active
  keepHomeClient()
  if (!active) releaseHomeClientSoon()
}

function keepHomeClient(): void {
  clearTimeout(pendingRelease)
  pendingRelease = undefined
}

function releaseHomeClientSoon(delay = 3000): void {
  const client = opened
  if (!client || client.mux === 'none' || pendingRelease) return
  pendingRelease = setTimeout(() => {
    pendingRelease = undefined
    if (opened !== client) return
    const id = runnerWorkspaceId(HOME_TAB)
    opened = null
    letGo = { session: client.session, tool: client.tool, ...(lastSize ?? {}) }
    void executor.terminate(id).catch(() => console.warn('[terminal] could not detach terminal client'))
  }, delay)
  pendingRelease.unref?.()
}

/** True while the home terminal is open and its client let go for lack of a viewer. */
export function homeLetGo(): boolean {
  return letGo !== null
}

/** The size a viewer draws the home terminal at, as the resize lane says it. */
export function noteHomeSize(tab: string, cols: number, rows: number): void {
  if (isHomeTab(tab) && cols > 0 && rows > 0) lastSize = { cols, rows }
}

/**
 * A viewer is back at a home terminal that was let go: attach its client
 * again. One attach, however many windows ask at once. False when there was
 * nothing to bring back, or it could not be attached.
 */
export function bringHomeBack(): Promise<boolean> {
  if (comingBack) return comingBack
  const was = letGo
  if (!was) return Promise.resolve(false)
  const attempt = openHomePty(HOME_TAB, {
    ...(was.session ? { zellijSession: was.session } : {}),
    tool: was.tool,
    ...(was.cols && was.rows ? { cols: was.cols, rows: was.rows } : {}),
  })
    .then(
      () => true,
      (error: unknown) => {
        console.warn('[home-terminal] could not attach again:', (error as Error)?.message ?? 'unknown error')
        return false
      },
    )
    .finally(() => {
      if (comingBack === attempt) comingBack = null
    })
  comingBack = attempt
  return attempt
}

/** A tab was closed by the person. If it is the home terminal, nothing is left to bring back. */
export function forgetHomeLetGo(tab: string): void {
  if (isHomeTab(tab)) letGo = null
}

/** System dirs looked in besides PATH and the user's own bin dirs. */
export const SYSTEM_PROGRAM_DIRS: readonly string[] = ['/usr/local/bin']

/** Whether `bin` can be run: on PATH, or where a user's own installs go (a
 *  builder started by systemd does not load the login profile's PATH).
 *  `systemDirs` defaults to the real ones; a test passes its own so the
 *  answer does not depend on what this machine has installed. */
export function hasProgram(
  bin: string,
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
  systemDirs: readonly string[] = SYSTEM_PROGRAM_DIRS,
): boolean {
  const dirs = [
    ...(env.PATH ?? '').split(path.delimiter),
    path.join(home, '.local', 'bin'),
    path.join(home, 'bin'),
    path.join(home, '.cargo', 'bin'),
    ...systemDirs,
  ].filter(Boolean)
  return dirs.some((dir) => {
    try {
      fs.accessSync(path.join(dir, bin), fs.constants.X_OK)
      return true
    } catch {
      return false
    }
  })
}

/** Write what runs first in the session, and return where it is. */
export function ensureHomeInnerScript(home = os.homedir(), tool: HomeTool = 'claude'): string {
  const suffix = tool === 'claude' ? '' : `-${tool}`
  const file = path.join(home, '.loki', 'bin', `loki-home-shell${suffix}`)
  const script = homeInnerScriptFor(tool)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  let current = ''
  try {
    current = fs.readFileSync(file, 'utf8')
  } catch {
    // first time
  }
  if (current !== script) fs.writeFileSync(file, script, { mode: 0o755 })
  fs.chmodSync(file, 0o755)
  return file
}

/** The name this machine is reached by: LOKI_HOME_SSH_HOST, else its hostname. */
function sshHost(): string {
  return (process.env.LOKI_HOME_SSH_HOST ?? '').trim() || os.hostname()
}

const SEALED = process.env.LOKI_EXECUTOR === 'sandbox'
const existingSession = SEALED ? undefined : process.env.LOKI_HOME_ZELLIJ_SESSION?.trim() || undefined
const run = promisify(execFile)

async function existingSessionCommand(sessionSpec: string): Promise<string> {
  const target = parseAttachTarget(sessionSpec)
  if (target.kind === 'abduco') {
    const stateBase = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state')
    const sock = path.join(stateBase, 'tlonix', 'pty', `${target.name}.sock`)
    let st: fs.Stats
    try {
      st = fs.statSync(sock)
    } catch {
      throw new Error(`Tlonix PTY session "${target.name}" is not running on this builder.`)
    }
    if (!st.isSocket()) {
      throw new Error(`Tlonix PTY session "${target.name}" is not a live socket.`)
    }
    if (typeof process.getuid === 'function' && st.uid !== process.getuid()) {
      throw new Error(`Tlonix PTY session "${target.name}" is not owned by this user.`)
    }
    return existingAbducoCommand(target.name, sock)
  }
  if (target.kind === 'tmux') {
    const command = existingTmuxCommand(target.name)
    await run('tmux', ['has-session', '-t', target.name], { timeout: 3000 }).catch(() => {
      throw new Error(`tmux session "${target.name}" is not running on this builder.`)
    })
    return command
  }
  const command = existingZellijCommand(target.name)
  const { stdout } = await run('bash', ['-lc', 'zellij list-sessions --no-formatting'], {
    timeout: 5000,
  }).catch(() => {
    throw new Error('Could not list Zellij sessions on this builder.')
  })
  const active = stdout.split('\n').some((line) =>
    line.split(/\s+/, 1)[0] === target.name && !line.includes('(EXITED'),
  )
  if (!active) throw new Error(`Zellij session "${target.name}" is not running on this builder.`)
  return command
}

function info(mux: HomeMux, session?: string, tool: HomeTool = 'claude'): HomeTerminalInfo {
  const activeSession = session ?? existingSession ?? HOME_MUX_SESSION
  return {
    tab: HOME_TAB,
    mux,
    attach: SEALED ? null : homeAttachCommand(mux, os.userInfo().username, sshHost(), activeSession),
    ...(SEALED ? { sealed: true } : {}),
    ...(!SEALED && mux === 'zellij' ? { zellijSession: activeSession } : {}),
    tool,
  }
}

/**
 * Open the home terminal, or say what is already open. Idempotent when the
 * requested Zellij session and tool match what is already attached; otherwise
 * detaches the old PTY client (leaving any Zellij session running) and attaches
 * to the newly requested Zellij session or tool.
 */
export async function openHomePty(
  tab: string,
  opts: { cols?: number; rows?: number; zellijSession?: string; tool?: HomeTool } = {},
): Promise<HomeTerminalInfo> {
  if (!isHomeTab(tab)) throw new Error('not the home terminal')
  keepHomeClient()
  // Asked for again, by a page or by a returning viewer: what was let go is
  // either attached below or no longer there.
  letGo = null
  if (opts.cols && opts.rows) lastSize = { cols: opts.cols, rows: opts.rows }
  const requestedSession = SEALED ? undefined : (opts.zellijSession?.trim() || existingSession)
  const requestedTool: HomeTool = opts.tool ?? 'claude'
  const id = runnerWorkspaceId(HOME_TAB)
  const live = executor.get(id)
  if (
    live &&
    live.status !== 'exited' &&
    opened &&
    opened.session === requestedSession &&
    (requestedSession || opened.tool === requestedTool)
  ) {
    if (!viewed) releaseHomeClientSoon(45000)
    return info(opened.mux, opened.session, opened.tool)
  }
  if (live && live.status !== 'exited') {
    // Detach the previous PTY client before attaching to the new Zellij session
    // or starting the newly chosen tool. The underlying Zellij session stays alive.
    await executor.terminate(id).catch(() => {})
  }
  const mux = SEALED ? 'none' : pickHomeMux((bin) => (bin === 'zellij' && Boolean(requestedSession)) || hasProgram(bin))
  const command = requestedSession
    ? await existingSessionCommand(requestedSession)
    : homeLaunchCommand(mux, ensureHomeInnerScript(os.homedir(), requestedTool))
  await executor.provision({
    id,
    cwd: os.homedir(),
    command: 'bash',
    // A login shell, so PATH is the person's (~/.local/bin, nvm): the same
    // tool and multiplexer they get over ssh.
    args: ['-lc', command],
    // Its Claude Code once updated itself in here and kept the new file open,
    // so that no new session could start (R137.9). Loki updates it instead.
    ...(lokiUpdatesTools() ? { env: { DISABLE_AUTOUPDATER: '1' } } : {}),
    cols: opts.cols,
    rows: opts.rows,
  })
  opened = { mux, session: requestedSession, tool: requestedTool }
  // A page may close before it subscribes, or a builder may restore an idle tab.
  keepHomeClient()
  if (!viewed) releaseHomeClientSoon(45000)
  // Written down so a builder restart attaches again (tab-memory).
  const gen = rememberTab({ tab: HOME_TAB, dir: os.homedir(), agent: 'home' })
  exitWatch.get(HOME_TAB)?.()
  exitWatch.set(
    HOME_TAB,
    executor.subscribe(id, 0, (e) => {
      if (e.kind !== 'exit') return
      opened = null
      setTimeout(() => forgetTab(HOME_TAB, gen), EXIT_SETTLE_MS).unref()
    }),
  )
  console.log(`[home-terminal] open (${SEALED ? 'sealed, plain claude' : mux === 'none' ? 'plain claude, no multiplexer' : mux})`)
  return info(mux, requestedSession, requestedTool)
}
