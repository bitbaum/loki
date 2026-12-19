/**
 * Which work exists only on this machine — branches with commits no remote
 * has — for In flight (src/lib/in-flight/local-git.ts owns the shape).
 *
 * Cheap on purpose, because it rides the heartbeat: per project, one
 * `rev-list --branches --not --remotes` answers "is anything unpushed at
 * all?" (most repositories: no, done). Only when something is, one
 * for-each-ref lists the tips and one rev-list --count per unpushed tip
 * counts it. Read-only git, a time box per command, and the result is
 * reused for SCAN_EVERY_MS so a burst of event pushes costs nothing extra.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { LOCAL_GIT_LIMITS, type LocalGitRepo, type LocalGitState } from '@/lib/in-flight/local-git'

const run = promisify(execFile)
const SCAN_EVERY_MS = 5 * 60_000
const GIT_TIMEOUT_MS = 4_000

let cached: { at: number; state: LocalGitState } | null = null
let scan: Promise<void> | null = null

async function git(dir: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', ['-C', dir, ...args], {
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: 1024 * 1024,
    // Never inherit a hook's GIT_DIR: it would point every -C at one repo.
    env: { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_TERMINAL_PROMPT: '0' },
  })
  return stdout
}

async function scanRepo(repo: string, dir: string): Promise<LocalGitRepo | null> {
  if (!existsSync(join(dir, '.git'))) return null
  try {
    const unpushedShas = new Set(
      (await git(dir, ['rev-list', '--branches', '--not', '--remotes', '-n', '2000'])).split('\n').filter(Boolean),
    )
    let dirty = 0
    try {
      dirty = (await git(dir, ['status', '--porcelain', '--untracked-files=no'])).split('\n').filter(Boolean).length
    } catch { /* a huge tree may time out; dirtiness is secondary */ }
    if (unpushedShas.size === 0) return { repo, dirty, branches: [] }

    const tips = (await git(dir, ['for-each-ref', '--format=%(refname:short)%09%(objectname)%09%(committerdate:iso-strict)%09%(subject)', 'refs/heads']))
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split('\t'))
      .filter(([, sha]) => unpushedShas.has(sha))
      .slice(0, LOCAL_GIT_LIMITS.branchesPerRepo)
    const branches = []
    for (const [branch, , at, subject] of tips) {
      const n = Number((await git(dir, ['rev-list', '--count', `refs/heads/${branch}`, '--not', '--remotes'])).trim())
      if (n > 0) branches.push({ branch, unpushed: n, lastCommitAt: at || null, subject: subject || null })
    }
    return { repo, dirty, branches }
  } catch {
    return null
  }
}

/** Machine label: the short hostname. Never a path or a username. */
function machineLabel(): string {
  return (process.env.LOKI_RUNNER_LABEL || hostname().split('.')[0] || 'this computer').slice(0, 64)
}

async function scanProjects(projects: { tab: string; dir: string }[]): Promise<void> {
  const seen = new Set<string>()
  const repos: LocalGitRepo[] = []
  for (const p of projects.slice(0, LOCAL_GIT_LIMITS.repos)) {
    if (!p.dir || seen.has(p.dir)) continue
    seen.add(p.dir)
    const r = await scanRepo(p.tab, p.dir)
    if (r) repos.push(r)
  }
  const state: LocalGitState = { machine: machineLabel(), observedAt: new Date().toISOString(), repos }
  cached = { at: Date.now(), state }
}

/** Start a scan in the background so a slow checkout never delays a heartbeat. */
export function readLocalGitState(projects: { tab: string; dir: string }[]): LocalGitState | null {
  const age = cached ? Date.now() - cached.at : Infinity
  if (!scan && age >= SCAN_EVERY_MS) {
    scan = scanProjects(projects)
      .catch(() => { cached = null })
      .finally(() => { scan = null })
  }
  return age < 2 * SCAN_EVERY_MS ? cached?.state ?? null : null
}
