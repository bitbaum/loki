/**
 * Finds the programs a stopped job left behind (lib/machines/forgotten), and
 * closes one. Linux only: /proc says who started a program and what is
 * connected to it. What a program was started with is read here and stays here.
 */
import { readFileSync, readdirSync, readlinkSync, statSync } from 'node:fs'
import {
  FORGOTTEN_AFTER_MS,
  argsOf,
  isConnected,
  isHiddenBrowser,
  summariseForgotten,
  type Forgotten,
} from '@/lib/machines/forgotten'
import { programName } from '@/lib/machines/strain'

export type HiddenProgram = {
  pid: number
  /** The process and when it began: a number used again is another program. */
  key: string
  name: string
  startedAt: number
  /** When something was last seen connected; its start when never. */
  lastUsedAt: number
  /** Undefined: not known. */
  starterGone?: boolean
  connected?: boolean
  memoryMb: number
  cpuHours: number
}

const TICKS = 100
const read = (p: string): string => {
  try {
    return readFileSync(p, 'utf8')
  } catch {
    return ''
  }
}
const linkOf = (p: string): string => {
  try {
    return readlinkSync(p)
  } catch {
    return ''
  }
}
const pids = () => readdirSync('/proc').filter((n) => /^\d+$/.test(n)).map(Number)

/** Parent, processor time and start of a process; its name may hold spaces and brackets. */
function statOf(pid: number): { parent: number; ticks: number; start: number } | null {
  const line = read(`/proc/${pid}/stat`)
  const f = line.slice(line.lastIndexOf(')') + 2).split(' ')
  const [parent, user, system, start] = [f[1], f[11], f[12], f[19]].map(Number)
  if (!line || start === undefined || !Number.isFinite(start)) return null
  return { parent: parent!, ticks: user! + system!, start }
}

function socketsOf(pid: number): Set<string> {
  try {
    return new Set(
      readdirSync(`/proc/${pid}/fd`).flatMap(
        (fd) => linkOf(`/proc/${pid}/fd/${fd}`).match(/^socket:\[(\d+)\]$/)?.[1] ?? [],
      ),
    )
  } catch {
    return new Set()
  }
}

/** What a program holds alone, in memory and in swap. */
function memoryOf(pid: number): number {
  const status = read(`/proc/${pid}/status`)
  const kb = (key: string) => Number(status.match(new RegExp(`^${key}:\\s+(\\d+) kB`, 'm'))?.[1] ?? 0)
  return (kb('RssAnon') + kb('VmSwap')) / 1024
}

/**
 * Whether the program that started it has ended: Linux then hands it to the
 * first process, or to the person's own service manager. That manager also
 * starts services itself, and those are wanted: a program in one is not judged.
 */
function starterGone(pid: number, parent: number): boolean | undefined {
  if (parent !== 1 && read(`/proc/${parent}/comm`).trim() !== 'systemd') return false
  const group = read(`/proc/${pid}/cgroup`).trim()
  return !group || group.endsWith('.service') ? undefined : true
}

const lastUsed = new Map<string, number>()

/** Every browser without a window that belongs to this person. */
export function hiddenPrograms(now = Date.now()): HiddenProgram[] {
  if (process.platform !== 'linux') return []
  const boot = Number(read('/proc/stat').match(/^btime (\d+)$/m)?.[1]) * 1000
  const me = process.getuid?.()
  const mine = pids().filter((pid) => {
    try {
      return statSync(`/proc/${pid}`).uid === me
    } catch {
      return false
    }
  })
  const found = mine.filter((pid) =>
    isHiddenBrowser(linkOf(`/proc/${pid}/exe`), argsOf(read(`/proc/${pid}/cmdline`))),
  )
  if (found.length === 0 || !boot) {
    lastUsed.clear()
    return []
  }
  const stats = new Map(mine.flatMap((pid) => {
    const s = statOf(pid)
    return s ? [[pid, s] as const] : []
  }))
  const parts = (pid: number): number[] => [
    pid,
    ...[...stats].filter(([, s]) => s.parent === pid).flatMap(([child]) => parts(child)),
  ]
  const tables = read('/proc/net/tcp') + read('/proc/net/tcp6')
  const programs = found.flatMap((pid): HiddenProgram[] => {
    const stat = stats.get(pid)
    if (!stat) return []
    const key = `${pid}:${stat.start}`
    const startedAt = boot + (stat.start / TICKS) * 1000
    const connected = isConnected(tables, socketsOf(pid)) ?? undefined
    if (connected) lastUsed.set(key, now)
    const all = parts(pid)
    return [
      {
        pid,
        key,
        name: programName(read(`/proc/${pid}/comm`).trim(), linkOf(`/proc/${pid}/exe`)) ?? 'A browser',
        startedAt,
        lastUsedAt: lastUsed.get(key) ?? startedAt,
        starterGone: starterGone(pid, stat.parent),
        connected,
        memoryMb: all.reduce((mb, p) => mb + memoryOf(p), 0),
        cpuHours: all.reduce((t, p) => t + (stats.get(p)?.ticks ?? 0), 0) / TICKS / 3600,
      },
    ]
  })
  for (const key of lastUsed.keys()) if (!programs.some((p) => p.key === key)) lastUsed.delete(key)
  return programs
}

export const isForgotten = (p: HiddenProgram, now: number): boolean =>
  p.starterGone === true && p.connected === false && now - p.lastUsedAt >= FORGOTTEN_AFTER_MS

const EVERY_MS = 5 * 60_000
let seen: { at: number; found: Forgotten | undefined } | null = null

/** For the heartbeat; looked at every five minutes. */
export function forgottenPrograms(now = Date.now()): Forgotten | undefined {
  if (!seen || now < seen.at || now - seen.at >= EVERY_MS) {
    seen = { at: now, found: summariseForgotten(hiddenPrograms(now).filter((p) => isForgotten(p, now))) }
  }
  return seen.found
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** Ends exactly this program: asked first, then made to after five seconds. */
export async function closeProgram(key: string): Promise<boolean> {
  const pid = Number(key.split(':')[0])
  const here = () => {
    const s = statOf(pid)
    return s !== null && `${pid}:${s.start}` === key && !/^State:\s+Z/m.test(read(`/proc/${pid}/status`))
  }
  for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
    if (!here()) break
    try {
      process.kill(pid, signal)
    } catch {
      break
    }
    for (let i = 0; i < 25 && here(); i++) await pause(200)
  }
  seen = null
  return !here()
}
