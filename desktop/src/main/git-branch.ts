/**
 * The branch checked out in a folder, read from git's own file: a heartbeat
 * asks for every open session, and starting git for each one costs more than
 * the answer. Null for a folder that is no checkout, or on no branch.
 */
import { readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

export function branchOf(dir: string | null | undefined): string | null {
  if (!dir) return null
  try {
    const dot = join(dir, '.git')
    // A worktree has a file here that names its own git folder.
    const git = statSync(dot).isDirectory()
      ? dot
      : resolve(dir, readFileSync(dot, 'utf8').replace(/^gitdir:\s*/, '').trim())
    const head = readFileSync(join(git, 'HEAD'), 'utf8').trim()
    return head.startsWith('ref: refs/heads/') ? head.slice('ref: refs/heads/'.length) : null
  } catch {
    return null
  }
}
