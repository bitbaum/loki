// When an agent's process ends with work left in its workspace, Loki ships it
// itself: commit what is uncommitted, push the branch, open a draft PR. The
// fix ledger then follows that PR like any other. Plan: src/lib/salvage-plan.ts.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
  commandFailure,
  openedDuringRun,
  pushIsBlocked,
  salvagePlan,
  salvagePushBranch,
  shippedPr,
  type SalvageOutcome,
} from '@/lib/salvage-plan'
import { fetchWorkspaceSource } from './workspace-source'

const run = promisify(execFile)

/** The open PR the agent itself shipped from this workspace, if it is done. */
/**
 * The open or merged pull request of the branch the agent is on, at exactly
 * what it has checked out, or null. `sinceMs`: only one opened after this run
 * began. A session that carries on from an earlier run sits on that run's
 * branch, whose pull request is the earlier run's, and taking it closed a
 * read-only probe as Done with another run's pull request (and stopped the
 * shared session).
 */
export async function findShippedPr(tab: string, dir: string, sinceMs?: number): Promise<string | null> {
  const source = await fetchWorkspaceSource(tab).catch(() => null)
  const token = source?.token ?? process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? ''
  const env = { ...process.env, ...(token ? { GH_TOKEN: token, GITHUB_TOKEN: token } : {}), GIT_TERMINAL_PROMPT: '0' }
  const git = async (...args: string[]) =>
    (await run('git', ['-C', dir, ...args], { env, timeout: 30_000 })).stdout.trim()
  try {
    const dirty = (await git('status', '--porcelain', '--', '.', ':(exclude).claude')).length > 0
    const branch = (await git('branch', '--show-current')) || null
    const def =
      (await git('symbolic-ref', '--short', 'refs/remotes/origin/HEAD').catch(() => 'origin/main')).replace(
        /^origin\//,
        '',
      ) || 'main'
    if (dirty || !branch || branch === def) return null
    const headSha = await git('rev-parse', 'HEAD')
    const out = await run('gh', ['pr', 'view', branch, '--json', 'url,state,headRefOid,createdAt'], {
      cwd: dir,
      env,
      timeout: 30_000,
    }).catch(() => ({ stdout: '' }))
    const pr = out.stdout.trim()
      ? (JSON.parse(out.stdout) as { url: string; state: string; headRefOid: string; createdAt?: string })
      : null
    if (pr && sinceMs !== undefined && !openedDuringRun(pr.createdAt, sinceMs)) return null
    return shippedPr({ dirty, branch, defaultBranch: def, headSha, pr })
  } catch {
    return null
  }
}

/**
 * Ship what a dead agent left behind. Returns the pull request, or where the
 * work is when it could not leave the builder, or null when there was nothing
 * to ship.
 *
 * Every failure is written to the journal with what git or gh said (stderr).
 * It used to log the first line of Node's error, "Command failed: git -C …
 * push -u origin HEAD:dle11-work", which names the command and not the cause:
 * on 2026-12-05 the push was refused by a frozen remote and nothing said so.
 */
export async function salvageShip(tab: string, dir: string, runId: string): Promise<SalvageOutcome | null> {
  const source = await fetchWorkspaceSource(tab).catch(() => null)
  const token = source?.token ?? process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? ''
  const env = {
    ...process.env,
    ...(token ? { GH_TOKEN: token, GITHUB_TOKEN: token } : {}),
    GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME || 'Loki builder',
    GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL || 'loki-builder@users.noreply.github.com',
    GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME || 'Loki builder',
    GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL || 'loki-builder@users.noreply.github.com',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'credential.https://github.com.helper',
    GIT_CONFIG_VALUE_0:
      '!f() { test "$1" = get || exit 0; echo username=x-access-token; echo "password=${GH_TOKEN:-$GITHUB_TOKEN}"; }; f',
    GIT_TERMINAL_PROMPT: '0',
  }
  const git = async (...args: string[]) =>
    (await run('git', ['-C', dir, ...args], { env, timeout: 60_000 })).stdout.trim()
  const who = `[salvage] ${tab} run ${runId}`
  // What is known of the work so far, for the line that says where it is.
  let head: string | null = null
  let doing = 'reading the work folder'
  const kept = async (why: string): Promise<SalvageOutcome> => {
    const sha = await git('rev-parse', '--short', 'HEAD').catch(() => null)
    const branch = (await git('branch', '--show-current').catch(() => '')) || null
    console.warn(`${who}: ${doing} failed; the work stays on the builder (${branch ?? 'no branch'} ${sha ?? ''}): ${why}`)
    return { url: null, kept: { branch, sha, why } }
  }
  try {
    const status = await git('status', '--porcelain', '--', '.', ':(exclude).claude')
    const branch = (await git('branch', '--show-current')) || null
    const def =
      (await git('symbolic-ref', '--short', 'refs/remotes/origin/HEAD').catch(() => 'origin/main')).replace(
        /^origin\//,
        '',
      ) || 'main'
    const ahead = Number(await git('rev-list', '--count', `origin/${def}..HEAD`).catch(() => '0')) || 0
    // The branch this checkout ships as: its upstream when it names one. Read
    // from the configuration, not `@{upstream}`: a lane that has not pushed
    // yet names a remote branch that does not exist, and git then answers
    // with an error instead of the name.
    const merge = branch ? await git('config', '--get', `branch.${branch}.merge`).catch(() => '') : ''
    const remoteBranch = salvagePushBranch({
      branch,
      upstream: merge.replace(/^refs\/heads\//, '') || null,
      defaultBranch: def,
    })
    let hasOpenPr = false
    if (remoteBranch) {
      const out = await run(
        'gh',
        ['pr', 'view', remoteBranch, '--json', 'state,url', '-q', 'select(.state=="OPEN").url'],
        { cwd: dir, env, timeout: 30_000 },
      ).catch(() => ({ stdout: '' }))
      hasOpenPr = out.stdout.trim().length > 0
      if (hasOpenPr && !status && ahead === 0) return null
    }
    const steps = salvagePlan({ dirty: status.length > 0, branch, defaultBranch: def, ahead, hasOpenPr })
    if (steps.length === 0) return null
    head = remoteBranch
    for (const step of steps) {
      if (step === 'branch') {
        doing = 'making a branch'
        head = `loki/run-${runId.slice(0, 8)}`
        await git('checkout', '-B', head)
      } else if (step === 'commit') {
        doing = 'committing'
        await git('add', '-A', '--', '.', ':(exclude).claude')
        await git('commit', '-m', `Loki: the agent's changes for run ${runId.slice(0, 8)} (it stopped before committing)`)
      } else if (step === 'push') {
        doing = `pushing ${head}`
        // A remote whose push address is a stop sign (a freeze) is obeyed:
        // the work is committed above and stays here, and the journal and
        // the run's reason say where.
        const pushUrl = await git('remote', 'get-url', '--push', 'origin').catch(() => '')
        if (pushIsBlocked(pushUrl)) return await kept(`pushes to this repository are switched off (${pushUrl})`)
        await git('push', '-u', 'origin', `HEAD:refs/heads/${head}`)
      } else if (step === 'open_pr') {
        doing = `opening a pull request for ${head}`
        const out = await run(
          'gh',
          ['pr', 'create', '--draft', '--fill', '--head', head!, '--base', def],
          { cwd: dir, env, timeout: 60_000 },
        )
        const url = out.stdout.trim().split('\n').pop() ?? ''
        console.log(`${who}: opened ${url}`)
        return url ? { url } : null
      }
    }
    return null
  } catch (e) {
    return await kept(commandFailure(e, doing))
  }
}
