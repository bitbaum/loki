/**
 * Whether a session on this builder may be closed by Loki itself, asked with
 * what only the builder can see: the heavy-step lock, who waits for it, and
 * the session's own work folder (lib/session-keep is the rule).
 *
 * The lock and its waiters are files, so this works for a sealed session the
 * host sees no process of. The folder is asked through git, which is slow on
 * a large checkout, so its answer is kept for a minute.
 */
import { isSessionWorktree, worktreeWork } from '@/lib/agent-execution/worktree-workspace'
import type { HeavyLockOwner } from '@/lib/heavy-lock'
import { sessionKeepReason, type SessionKeepFacts, type SessionKeepReason } from '@/lib/session-keep'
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
}): SessionKeepFacts {
  const live = sessionLiveness(input.tab, 0, new Map(), input.lock, input.waiters)
  const work =
    input.withWork === false
      ? null
      : sessionFolderWork(input.dir, { now: input.now, worktreesRoot: input.worktreesRoot, read: input.read })
  return {
    holdsLock: Boolean(live.heavyLockSince),
    waitingForLock: Boolean(live.heavyLockWaitSince),
    uncommitted: work?.uncommitted ?? 0,
    unpushed: work?.unpushed ?? 0,
  }
}

/** Why this session must stay open, or null when Loki may close it. */
export function sessionKeep(input: Parameters<typeof sessionKeepFacts>[0]): SessionKeepReason | null {
  return sessionKeepReason(sessionKeepFacts(input))
}
