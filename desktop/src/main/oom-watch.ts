/**
 * Whether the kernel ended something for memory just now (R137.7). The end of
 * the session itself says only "exit code 137"; the counter of the groups the
 * builder runs in says why. It counts every group below it too, so it is
 * asked only about a session that ended by itself moments ago.
 */
import fs from 'node:fs'
import path from 'node:path'

const LOOK_MS = 5_000
const JUST_NOW_MS = 20_000

/** The `oom_kill` count in a cgroup's memory.events; null when it has none. */
export function oomKillsIn(text: string): number | null {
  const n = Number(text.match(/^oom_kill (\d+)/m)?.[1] ?? NaN)
  return Number.isFinite(n) ? n : null
}

/** The highest count among the builder's group and the ones above it. */
function readOomKills(): number | null {
  let most: number | null = null
  try {
    const own = fs
      .readFileSync('/proc/self/cgroup', 'utf8')
      .split('\n')
      .find((l) => l.startsWith('0::'))
      ?.slice(3)
      .trim()
    for (let rel = own ?? '/'; rel !== '/' && rel !== '.'; rel = path.posix.dirname(rel)) {
      const n = oomKillsIn(readIf(path.join('/sys/fs/cgroup', rel, 'memory.events')))
      if (n !== null) most = Math.max(most ?? 0, n)
    }
  } catch {
    /* no cgroups here */
  }
  return most
}

function readIf(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

let count: number | null = null
let grewAt = 0

export function lookForOomKills(now = Date.now(), read: () => number | null = readOomKills): void {
  const seen = read()
  if (seen === null) return
  if (count !== null && seen > count) grewAt = now
  count = seen
}

/** True when the count grew in the last seconds. */
export function oomKilledJustNow(now = Date.now(), read: () => number | null = readOomKills): boolean {
  lookForOomKills(now, read)
  return grewAt > 0 && now - grewAt <= JUST_NOW_MS
}

export function startOomWatch(): void {
  lookForOomKills()
  setInterval(() => lookForOomKills(), LOOK_MS).unref?.()
}
