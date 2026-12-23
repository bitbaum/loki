/**
 * The project copies on this machine, read from disk, for the launch dialog's
 * "Existing worktree" (R134-14). The list used to be guessed from past session
 * records and was usually empty while the folders sat there.
 */
import { readdirSync, statSync, existsSync } from 'fs'
import os from 'os'
import path from 'path'
import type { KeptWorktree } from '@/lib/machine-info'
import { quietExec } from '@/lib/quiet-exec'

const ROOT = process.env.LOKI_WORKTREES_ROOT || path.join(os.homedir(), '.loki', 'worktrees')
const MAX = 60
const REREAD_MS = 60_000

let cache: { at: number; list: KeptWorktree[] } | null = null

function git(dir: string, args: string[]): Promise<string> {
  return quietExec('git', ['-C', dir, ...args], { timeout: 5_000 }).then((r) =>
    r.ok ? r.stdout.trim() : '',
  )
}

/** Folders under <root>/<project>[-<run>]/<run> that are git worktrees, newest first. */
export async function keptWorktrees(now = Date.now(), root = ROOT): Promise<KeptWorktree[]> {
  if (root === ROOT && cache && now - cache.at < REREAD_MS) return cache.list
  const found: { folder: string; dir: string; at: number }[] = []
  const list = (d: string) => {
    try {
      return readdirSync(d)
    } catch {
      return []
    }
  }
  for (const dir of list(root)) {
    for (const run of list(path.join(root, dir))) {
      const folder = path.join(root, dir, run)
      if (!existsSync(path.join(folder, '.git'))) continue
      try {
        found.push({ folder, dir, at: statSync(folder).mtimeMs })
      } catch {
        /* removed while looking */
      }
    }
  }
  const newest = found.sort((a, b) => b.at - a.at).slice(0, MAX)
  const out: KeptWorktree[] = []
  // One git at a time: this runs beside working agents.
  for (const w of newest) {
    const [branch, committed] = [
      await git(w.folder, ['rev-parse', '--abbrev-ref', 'HEAD']),
      await git(w.folder, ['log', '-1', '--format=%cI %h %s']),
    ]
    const [at = '', ...commit] = committed.split(' ')
    out.push({
      folder: w.folder,
      dir: w.dir,
      ...(branch ? { branch } : {}),
      ...(commit.length ? { commit: commit.join(' ').slice(0, 160) } : {}),
      changedAt: new Date(Math.max(w.at, Date.parse(at) || 0)).toISOString(),
    })
  }
  if (root === ROOT) cache = { at: now, list: out }
  return out
}
