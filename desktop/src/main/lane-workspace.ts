import fs from 'fs'
import { baseProjectKey, isDerivedRunTab, runLaneOfTab } from '@/lib/run-tab'
import { saysRepoMissing } from '@/lib/git-repo-missing'
import { redactedErrorText } from '@/lib/secret-redact'
import { existingWorktree } from '@/lib/agent-execution/worktree-workspace'

/**
 * Where a second session of a project runs when a person starts it by hand —
 * the terminal's "+" on a project that already has a session.
 *
 * Such a session is a lane tab, `<project>~<id8>`, the same identity parallel
 * dispatch mints. Dispatch already forces a worktree for lanes; `launch_agent`
 * did not, so two hand-started agents would have shared one checkout — the
 * `git add -A` swallow of 2026-07-17 that lanes exist to prevent. This gives
 * the lane its own worktree of the project's checkout, and REFUSES when it
 * cannot: a second session in the same checkout is worse than none.
 *
 * Pure apart from its two injected steps, so the rules are tested without git.
 */
export type LaneDirDeps = {
  /** The project's own checkout on this builder (the box clones on demand). */
  baseDir: (projectKey: string, requestedDir: string) => Promise<string>
  /** A worktree of `primaryDir` for this lane; returns `primaryDir` on failure. */
  worktree: (tab: string, primaryDir: string, runKey: string, baseBranch?: string | null) => string
}

export type LaneDir =
  | { kind: 'plain'; dir: string }
  | { kind: 'lane'; dir: string; primaryDir: string }
  | { kind: 'refused'; error: string }

export async function laneLaunchDir(
  tab: string,
  dir: string,
  deps: LaneDirDeps,
  baseBranch?: string | null,
): Promise<LaneDir> {
  const lane = runLaneOfTab(tab)
  if (!lane) return { kind: 'plain', dir }
  const primaryDir = await deps.baseDir(lane.project, dir)
  const wt = deps.worktree(tab, primaryDir, lane.runPrefix, baseBranch)
  if (!wt || wt === primaryDir) {
    return {
      kind: 'refused',
      error: `could not give the second "${lane.project}" session its own copy of the project (no git worktree at ${primaryDir}); nothing was launched, so the first session is untouched`,
    }
  }
  return { kind: 'lane', dir: wt, primaryDir }
}

/**
 * Where a DISPATCH that has to start an agent runs on this builder.
 *
 * A dispatch carries the directory the project has on the machine that
 * registered it (`/home/g/dev/orangecat`). The cloud builder keeps its own
 * checkout under its own dev root, found by the PROJECT's name. A parallel
 * run's tab is `<project>~<run>`, and the runner used to look the checkout up
 * by that tab: no such project, nothing to clone, and the laptop path went on
 * to the sandbox ("Sandbox cwd does not exist: /home/g/dev/orangecat",
 * 2026-11-12). The worktree step before it had already given up quietly,
 * because the laptop path is not a repository on the box.
 *
 * So the order is fixed here: the project's own checkout on THIS builder
 * first, by project name; then the run's worktree of that checkout. A lane
 * that cannot get its own worktree is refused, as for the terminal's "+": two
 * agents in one checkout is what lanes exist to prevent. A checkout that
 * cannot be found or made is refused with the reason, so a path from another
 * machine is never handed to the agent.
 */
export type DispatchDirDeps = LaneDirDeps & {
  /** Every run gets a worktree, not only lanes (LOKI_WORKTREE_DISPATCH). */
  worktreeEveryRun: boolean
  /** Whether a folder is on this machine (tests pass their own). */
  exists?: (dir: string) => boolean
}

export type DispatchDir =
  | { kind: 'ready'; dir: string; primaryDir: string; isolated: boolean }
  | { kind: 'refused'; error: string }

export async function dispatchLaunchDir(
  tab: string,
  dir: string,
  runId: string | null | undefined,
  deps: DispatchDirDeps,
  /** A resume: the folder the ended session ran in, as this builder reported it. */
  resumeIn?: string | null,
): Promise<DispatchDir> {
  const project = baseProjectKey(tab)
  const lane = isDerivedRunTab(tab)
  let primaryDir: string
  try {
    primaryDir = await deps.baseDir(project, dir)
  } catch (e) {
    // The reason is git's words when a clone failed: redacted, like every
    // runner error (docs/security/secret-redaction.md).
    const reason = redactedErrorText(e)
    // A repository that is not there says so, with the fix, and already ends
    // in "nothing was launched here" (Dev Nerd, bitbaum/nerd).
    if (saysRepoMissing(reason)) return { kind: 'refused', error: reason }
    return {
      kind: 'refused',
      // "nothing was launched here" is what auto-reimplement-policy reads as
      // a workspace problem: a retry on this builder cannot help.
      error: `no checkout of "${project}" on this builder: ${reason}; nothing was launched here`,
    }
  }
  // A laptop runner works in the folder it was given; when that folder is not
  // on this machine, say so in the words the retry policy knows, rather than
  // as a worktree failure it would retry.
  if (lane && !(deps.exists ?? fs.existsSync)(primaryDir)) {
    return {
      kind: 'refused',
      error: `workspace ${primaryDir} does not exist on this machine — the project lives on another builder; nothing was launched here`,
    }
  }
  // A resume goes back to the folder the session ran in. A terminal lane's
  // copy is named after the tab's eight characters, not the run that resumes
  // it, so naming it from the run id missed it and reopened the session in the
  // main checkout, on another conversation (R134-14, 22 Dec).
  const kept = resumeIn ? existingWorktree(resumeIn, tab) : null
  if (kept) return { kind: 'ready', dir: kept, primaryDir, isolated: true }
  const runKey = runId || runLaneOfTab(tab)?.runPrefix || ''
  if (!(lane || deps.worktreeEveryRun) || !runKey) {
    if (lane) {
      return {
        kind: 'refused',
        error: `the parallel "${project}" run has no run id to name its own copy of the project; nothing was launched, so the session already open is untouched`,
      }
    }
    return { kind: 'ready', dir: primaryDir, primaryDir, isolated: false }
  }
  const wt = deps.worktree(tab, primaryDir, runKey)
  const isolated = Boolean(wt) && wt !== primaryDir
  if (lane && !isolated) {
    return {
      kind: 'refused',
      error: `could not give the parallel "${project}" run its own copy of the project (no git worktree at ${primaryDir}); nothing was launched, so the session already open is untouched`,
    }
  }
  return { kind: 'ready', dir: isolated ? wt : primaryDir, primaryDir, isolated }
}
