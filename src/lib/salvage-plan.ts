import { redactSecrets } from "@/lib/secret-redact";
import { isTokenRefusal, tokenRefusedText } from "@/lib/git-token-refused";

/**
 * Pure: what Loki does with an agent's work when the agent's process ends
 * before it shipped. Substrata on Antigravity, 2026-10-21: the fix was staged
 * in the worktree and lost to the run when the agent died — no commit, no PR.
 * Committed or uncommitted, work the agent left behind becomes a draft PR.
 */
export type SalvageState = {
  dirty: boolean;
  branch: string | null;
  defaultBranch: string;
  /** Commits on HEAD (after any salvage commit) that the default branch lacks. */
  ahead: number;
  hasOpenPr: boolean;
};

export type SalvageStep = "commit" | "branch" | "push" | "open_pr";

export function salvagePlan(s: SalvageState): SalvageStep[] {
  const steps: SalvageStep[] = [];
  if (s.dirty) steps.push("commit");
  const ahead = s.ahead + (s.dirty ? 1 : 0);
  if (ahead === 0) return [];
  if (!s.branch || s.branch === s.defaultBranch) steps.unshift("branch");
  steps.push("push");
  if (!s.hasOpenPr) steps.push("open_pr");
  return steps;
}

/**
 * Pure: the agent finished its job — everything is committed, its branch is
 * not the default one, and an open PR's head is exactly what is checked out.
 * Returns that PR's URL (the run closes Done with it), else null.
 * Substrata c7d57dc0, 2026-10-22: the agent opened #190 and then sat at its
 * prompt for 20+ minutes with the run still "Working".
 */
export function shippedPr(s: {
  dirty: boolean;
  branch: string | null;
  defaultBranch: string;
  headSha: string;
  pr: { url: string; state: string; headRefOid: string } | null;
}): string | null {
  if (s.dirty || !s.branch || s.branch === s.defaultBranch || !s.pr) return null;
  // MERGED counts too: auto-merge usually lands the PR within minutes, before
  // the agent has been quiet long enough (Substrata #193/#194, 2026-10-22).
  if (s.pr.state !== "OPEN" && s.pr.state !== "MERGED") return null;
  if (!s.headSha || s.pr.headRefOid !== s.headSha) return null;
  return /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(s.pr.url) ? s.pr.url : null;
}

/** A minute of clock difference between this builder and GitHub is allowed. */
const SHIPPED_CLOCK_SLACK_MS = 60_000;

/** Was the pull request opened after the run began? Unknown is no. Pure. */
export function openedDuringRun(createdAt: string | undefined, sinceMs: number): boolean {
  const at = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isFinite(at) && at >= sinceMs - SHIPPED_CLOCK_SLACK_MS;
}

/**
 * The remote branch the salvage pushes to: the one the checkout is set to
 * push to when it has one, else the branch it is on.
 *
 * A lane's local branch is often not its remote one (a second worktree cannot
 * check out a name another holds, so the lane works on `dle11-work` and
 * ships `dle11/terminal-redesign`). Pushing the local name made a second
 * branch nobody was looking at. An upstream that is the default branch is the
 * branch's base, not its destination: never pushed to. Pure.
 */
export function salvagePushBranch(s: {
  branch: string | null;
  upstream: string | null;
  defaultBranch: string;
}): string | null {
  const upstream = s.upstream?.trim() || null;
  if (upstream && upstream !== s.defaultBranch) return upstream;
  return s.branch && s.branch !== s.defaultBranch ? s.branch : null;
}

/**
 * Whether a remote's push address is a deliberate stop, not an address: one
 * whose scheme git has no transport for (`no-push://github-freeze-…`). The
 * owner froze pushes by setting it; the salvage does not go round it by
 * another address. It commits, keeps the work on the builder and says so.
 * Pure.
 */
export function pushIsBlocked(pushUrl: string | null | undefined): boolean {
  const url = pushUrl?.trim();
  if (!url) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(url)?.[1]?.toLowerCase();
  // No scheme: a path, or the scp form (git@github.com:owner/repo.git).
  if (!scheme) return false;
  return !["http", "https", "ssh", "git", "git+ssh", "ssh+git", "file", "ftp", "ftps"].includes(
    scheme,
  );
}

/** The longest error text the journal and a run's reason carry. */
export const SALVAGE_ERROR_MAX_CHARS = 600;

/**
 * What git or gh said when it failed, for the journal: its stderr, not the
 * "Command failed: git -C … push" line Node puts in the message, which names
 * the command and never the cause. Tokens in an address are removed. Pure.
 */
export function commandFailure(e: unknown, doing = "pushing the work"): string {
  const err = e as { stderr?: unknown; message?: unknown } | null;
  const stderr = typeof err?.stderr === "string" ? err.stderr.trim() : "";
  const message = typeof err?.message === "string" ? err.message.trim() : String(e);
  // A refused token is named as such, not left as git's raw words.
  if (isTokenRefusal(stderr) || isTokenRefusal(message)) return tokenRefusedText(doing);
  const text = redactSecrets(stderr || message)
    .replace(/(https?:\/\/)[^/@\s]+@/gi, "$1")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" | ");
  return text.slice(0, SALVAGE_ERROR_MAX_CHARS) || "no error text";
}

/** How a salvage ended: the pull request, or where the work is and why. */
export type SalvageOutcome = {
  /** The draft pull request Loki opened, when it got that far. */
  url: string | null;
  /** Set when the work did not leave the builder: where it is, and why. */
  kept?: { branch: string | null; sha: string | null; why: string };
};

/**
 * The end of a run's closing reason after a salvage. A push that failed used
 * to leave only "the agent process was killed": the work sat committed on
 * the builder and nothing said so (2026-12-05). Pure.
 */
export function salvageSentence(why: string, outcome: SalvageOutcome | null): string {
  if (outcome?.url) return `${why}; Loki opened ${outcome.url} with its changes`;
  if (!outcome?.kept) return why;
  const where = outcome.kept.branch
    ? `on branch ${outcome.kept.branch}${outcome.kept.sha ? ` (${outcome.kept.sha})` : ""}`
    : "in its work folder";
  // A run's reason is cut at 300 characters: the place first, then the cause.
  return `${why}; its changes are kept on the builder ${where}, not pushed: ${outcome.kept.why.slice(0, 160)}`;
}
