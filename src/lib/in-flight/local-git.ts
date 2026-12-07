/**
 * The runner's report of work that exists ONLY on its machine: branches with
 * commits no remote has. The one lane of In flight where work can be lost —
 * and the one no forge can see, so the machine has to say it.
 *
 * Shared by the runner (desktop/src/main/git-state.ts builds it) and the
 * control plane (runtime-state route stores it), so both sides agree on the
 * shape and the bounds. Bounded hard: a runner is the user's own process, but
 * the payload still lands in our database on every heartbeat.
 */
export type LocalGitBranch = {
  branch: string;
  /** Commits on this branch that are on no remote. */
  unpushed: number;
  /** ISO of the branch tip's commit. */
  lastCommitAt: string | null;
  subject: string | null;
};

export type LocalGitRepo = {
  /** Project / tab name as the runner knows it. */
  repo: string;
  /** Uncommitted tracked changes in the main checkout (not worktrees). */
  dirty: number;
  branches: LocalGitBranch[];
};

export type LocalGitState = {
  /** A label for the machine — never a path or a username. */
  machine: string;
  observedAt: string;
  repos: LocalGitRepo[];
};

export const LOCAL_GIT_LIMITS = { repos: 60, branchesPerRepo: 25, text: 160 } as const;

const clip = (v: unknown, n: number = LOCAL_GIT_LIMITS.text): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null;
const count = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), 100_000) : 0;
const iso = (v: unknown): string | null =>
  typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;

/** Pure: whatever the runner sent → a bounded, typed state, or null. */
export function sanitizeLocalGitState(raw: unknown): LocalGitState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const machine = clip(r.machine, 64);
  if (!machine || !Array.isArray(r.repos)) return null;
  const repos: LocalGitRepo[] = [];
  for (const x of r.repos.slice(0, LOCAL_GIT_LIMITS.repos)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const repo = clip(o.repo, 120);
    if (!repo) continue;
    const branches: LocalGitBranch[] = [];
    for (const b of Array.isArray(o.branches)
      ? o.branches.slice(0, LOCAL_GIT_LIMITS.branchesPerRepo)
      : []) {
      if (!b || typeof b !== "object") continue;
      const bb = b as Record<string, unknown>;
      const branch = clip(bb.branch, 200);
      const unpushed = count(bb.unpushed);
      if (!branch || unpushed === 0) continue;
      branches.push({
        branch,
        unpushed,
        lastCommitAt: iso(bb.lastCommitAt),
        subject: clip(bb.subject),
      });
    }
    repos.push({ repo, dirty: count(o.dirty), branches });
  }
  return { machine, observedAt: iso(r.observedAt) ?? new Date().toISOString(), repos };
}
