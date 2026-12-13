/**
 * The heavy work that takes turns on this machine, for the Machines page
 * (src/lib/machine-info MachineWork). On George's laptop every repo's checks —
 * the forge's merge checks and sessions' own — run one at a time through
 * forge-ops' fair-lock on ~/forge-verify.lock, queued in ~/forge-verify.lock.q:
 *
 *   .run.<pid>          the job running now; its content is the job's label
 *   <enqueue-ns>.<pid>  a job waiting; oldest first by the number
 *
 * "When it says we have to wait hours, it's not normal" (G, 8 Dec 2026): the
 * page shows what runs and what waits, so a wait is never a mystery. Only
 * labels and times leave this file. A job whose process is gone is left out.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { MachineWork, WorkItem } from '@/lib/machine-info'

export const WORK_QUEUE_DIR = path.join(os.homedir(), 'forge-verify.lock.q')

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    // EPERM: it exists but belongs to someone else — still alive.
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function item(dir: string, name: string): WorkItem | null {
  try {
    const file = path.join(dir, name)
    const label = fs.readFileSync(file, 'utf8').trim().slice(0, 120)
    if (!label) return null
    return { label, since: fs.statSync(file).mtime.toISOString() }
  } catch {
    return null
  }
}

/** The queue as it stands, or undefined where this machine has none. */
export function readWorkQueue(dir = WORK_QUEUE_DIR, isAlive = alive): MachineWork | undefined {
  let names: string[]
  try {
    names = fs.readdirSync(dir)
  } catch {
    return undefined
  }
  const pidOf = (name: string) => Number(name.slice(name.lastIndexOf('.') + 1))
  const run = names.find((n) => n.startsWith('.run.') && isAlive(pidOf(n)))
  const waiting = names
    .filter((n) => /^\d+\.\d+$/.test(n) && isAlive(pidOf(n)))
    .sort((a, b) => (BigInt(a.split('.')[0]) < BigInt(b.split('.')[0]) ? -1 : 1))
    .map((n) => item(dir, n))
    .filter((w): w is WorkItem => w !== null)
  return { running: run ? item(dir, run) : null, waiting }
}

/** Call `onChange` (debounced) whenever the queue changes; returns a stop. */
export function watchWorkQueue(onChange: () => void, dir = WORK_QUEUE_DIR): () => void {
  let timer: NodeJS.Timeout | null = null
  let watcher: fs.FSWatcher | null = null
  try {
    watcher = fs.watch(dir, () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(onChange, 2_000)
    })
  } catch {
    return () => {}
  }
  return () => {
    if (timer) clearTimeout(timer)
    watcher?.close()
  }
}
