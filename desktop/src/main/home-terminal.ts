/**
 * Builder side of the home terminal (src/lib/home-terminal.ts): one Claude
 * Code that belongs to no project, in a multiplexer session when the machine
 * has one, shown through a PTY this builder owns like every other tab — so
 * peek-stream draws it and the keystroke lane types into it, key for key.
 *
 * The PTY is a client of the session, not the session: closing the tab or
 * restarting the builder detaches, and the next open attaches again.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import { executor } from '@/lib/agent-execution'
import {
  HOME_INNER_SCRIPT,
  HOME_SEALED_LINE,
  HOME_TAB,
  homeAttachCommand,
  homeLaunchCommand,
  isHomeTab,
  pickHomeMux,
  type HomeMux,
  type HomeTerminalInfo,
} from '@/lib/home-terminal'
import { EXIT_SETTLE_MS, forgetTab, rememberTab } from './tab-memory'
import { runnerWorkspaceId } from './pty-runtime'

const exitWatch = new Map<string, () => void>()
let opened: HomeMux | null = null

/** Whether `bin` can be run: on PATH, or where a user's own installs go (a
 *  builder started by systemd does not load the login profile's PATH). */
export function hasProgram(
  bin: string,
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
): boolean {
  const dirs = [
    ...(env.PATH ?? '').split(path.delimiter),
    path.join(home, '.local', 'bin'),
    path.join(home, 'bin'),
    path.join(home, '.cargo', 'bin'),
    '/usr/local/bin',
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
export function ensureHomeInnerScript(home = os.homedir()): string {
  const file = path.join(home, '.loki', 'bin', 'loki-home-shell')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  let current = ''
  try {
    current = fs.readFileSync(file, 'utf8')
  } catch {
    // first time
  }
  if (current !== HOME_INNER_SCRIPT) fs.writeFileSync(file, HOME_INNER_SCRIPT, { mode: 0o755 })
  fs.chmodSync(file, 0o755)
  return file
}

/** The name this machine is reached by: LOKI_HOME_SSH_HOST, else its hostname. */
function sshHost(): string {
  return (process.env.LOKI_HOME_SSH_HOST ?? '').trim() || os.hostname()
}

function info(mux: HomeMux): HomeTerminalInfo {
  return { tab: HOME_TAB, mux, attach: homeAttachCommand(mux, os.userInfo().username, sshHost()) }
}

/**
 * Open the home terminal, or say what is already open. Idempotent: the page
 * asks every time it is shown.
 */
export async function openHomePty(
  tab: string,
  opts: { cols?: number; rows?: number } = {},
): Promise<HomeTerminalInfo> {
  if (!isHomeTab(tab)) throw new Error('not the home terminal')
  // A sealed builder starts everything inside a sandbox, and a terminal in a
  // sandbox is not the machine's: no ssh attach, not the same list. Opening
  // one on the machine itself from a sealed builder is a way out of the seal,
  // which a sealed builder's shell is refused for too (lib/shell-session):
  // the owner's decision, not made here. Said in words the page can show.
  if (process.env.LOKI_EXECUTOR === 'sandbox') {
    throw new Error(HOME_SEALED_LINE)
  }
  const id = runnerWorkspaceId(HOME_TAB)
  const live = executor.get(id)
  if (live && live.status !== 'exited' && opened) return info(opened)
  const mux = pickHomeMux((bin) => hasProgram(bin))
  const inner = ensureHomeInnerScript()
  await executor.provision({
    id,
    cwd: os.homedir(),
    command: 'bash',
    // A login shell, so PATH is the person's (~/.local/bin, nvm): the same
    // `claude` and the same multiplexer they get over ssh.
    args: ['-lc', homeLaunchCommand(mux, inner)],
    cols: opts.cols,
    rows: opts.rows,
  })
  opened = mux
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
  console.log(`[home-terminal] open (${mux === 'none' ? 'plain claude, no multiplexer' : mux})`)
  return info(mux)
}
