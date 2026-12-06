/**
 * Whether a session on this builder may be closed by Loki itself, asked with
 * what only the builder can see: the heavy-step lock, who waits for it, the
 * session's own record of the commands it is running, and its own work
 * folder (lib/session-keep is the rule).
 *
 * The lock and its waiters are files, so this works for a sealed session the
 * host sees no process of. The folder is asked through git, which is slow on
 * a large checkout, so its answer is kept for a minute.
 */
import { isSessionWorktree, worktreeWork } from '@/lib/agent-execution/worktree-workspace'
import type { HeavyLockOwner } from '@/lib/heavy-lock'
import { sessionKeepReason, type SessionKeepFacts, type SessionKeepReason } from '@/lib/session-keep'
import {
  parseSessionCommands,
  sessionCommandRunning,
  sessionWatchName,
  type SessionCommands,
} from '@/lib/session-watch'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { sessionLiveness } from './session-liveness'

const WORK_CACHE_MS = 60_000
const workCache = new Map<string, { at: number; work: ReturnType<typeof worktreeWork> }>()

/** The uncommitted and unpushed work in a session's own folder. A shared
 *  checkout is not asked: what lies in it is not this session's alone. */
export function sessionFolderWork(
  dir: string | null,
  opts: { now?: number; worktreesRoot?: string; read?: typeof worktreeWork } = {},
): { uncommitted: number; unpushed: number } | null {
  if (!dir || !isSessionWorktree(dir, opts.worktreesRoot)) return null
  const now = opts.now ?? Date.now()
  const hit = workCache.get(dir)
  if (hit && now - hit.at < WORK_CACHE_MS) return hit.work
  const work = (opts.read ?? worktreeWork)(dir)
  workCache.set(dir, { at: now, work })
  return work
}

export function forgetSessionFolderWork(dir?: string | null): void {
  if (dir) workCache.delete(dir)
  else workCache.clear()
}

export const sessionWatchDir = (home = os.homedir()) => path.join(home, '.loki', 'session-live')

/** Where a session's own watcher writes what it is running (lib/session-watch). */
export const sessionWatchFile = (tab: string, home = os.homedir()) =>
  path.join(sessionWatchDir(home), sessionWatchName(tab))

/** What the session's watcher last said, or null when nothing is known. */
export function readSessionCommands(tab: string, home = os.homedir(), now = Date.now()): SessionCommands | null {
  const file = sessionWatchFile(tab, home)
  try {
    return parseSessionCommands(fs.readFileSync(file, 'utf8'), fs.statSync(file).mtimeMs, now)
  } catch {
    return null
  }
}

/** The facts for one session. `withWork: false` skips git (the heartbeat). */
export function sessionKeepFacts(input: {
  tab: string
  dir: string | null
  lock: HeavyLockOwner | null
  waiters: readonly HeavyLockOwner[]
  withWork?: boolean
  worktreesRoot?: string
  read?: typeof worktreeWork
  now?: number
  /** The home the watcher's record is under (tests). */
  home?: string
}): SessionKeepFacts {
  const live = sessionLiveness(input.tab, 0, new Map(), input.lock, input.waiters)
  const work =
    input.withWork === false
      ? null
      : sessionFolderWork(input.dir, { now: input.now, worktreesRoot: input.worktreesRoot, read: input.read })
  return {
    holdsLock: Boolean(live.heavyLockSince),
    waitingForLock: Boolean(live.heavyLockWaitSince),
    commandRunning: sessionCommandRunning(readSessionCommands(input.tab, input.home, input.now), input.now),
    uncommitted: work?.uncommitted ?? 0,
    unpushed: work?.unpushed ?? 0,
  }
}

/** Why this session must stay open, or null when Loki may close it. */
export function sessionKeep(input: Parameters<typeof sessionKeepFacts>[0]): SessionKeepReason | null {
  return sessionKeepReason(sessionKeepFacts(input))
}
