/**
 * Does this change say which plan item it belongs to? The PRD page checks an
 * item off when a merged change names it; one that names nothing leaves the
 * plan behind the work, and nobody sees it (26 Dec 2026: 21 of 22 merges).
 *
 * A squash merge keeps the commit messages and the title, never the pull
 * request's text, so the item is named where the page can read it:
 *   a commit line   PRD: R12            or   PRD: compute-continuity R941
 *   the title       [R12] What it does
 * A change that belongs to no item says so, in a commit or in the pull
 * request's text:   PRD: none, <why>
 *
 * Run: tsx scripts/ci/names-plan-item.ts <base> <head>
 *   PR_TITLE, PR_BODY and PR_BRANCH come from the pull request, when there is one.
 */
import { execFileSync } from "node:child_process";
import { trailerItems } from "@/lib/prd/mirror";
import { bracketIds } from "@/lib/prd/status";

/** The fleet's own version bumps: no person or agent writes their commits. */
const MACHINE = /^(?:dependabot|renovate|fleet)\//;
const NONE = /^[ \t]*(?:[*-][ \t]+)?PRD:[ \t]*none\b[ \t,:.;(—–-]*(\S.{4,})$/im;

export type Change = { commits: string[]; title?: string; body?: string; branch?: string };

export function planItemVerdict(change: Change): { ok: boolean; said: string } {
  if (change.branch && MACHINE.test(change.branch))
    return { ok: true, said: "a machine's version bump" };
  // With one commit, GitHub takes the commit's title and drops the pull request's.
  const title = change.commits.length === 1 ? "" : (change.title ?? "");
  const items = new Set([
    ...change.commits.flatMap((c) => [...trailerItems(c), ...bracketIds(c.split("\n")[0]!)]),
    ...bracketIds(title),
  ]);
  if (items.size > 0) return { ok: true, said: [...items].join(", ") };
  const why = [...change.commits, change.body ?? ""].map((t) => NONE.exec(t)?.[1]).find(Boolean);
  if (why) return { ok: true, said: `no item: ${why.trim()}` };
  return {
    ok: false,
    said: [
      "This change does not say which plan item it belongs to.",
      "Add one line to a commit message:",
      "  PRD: R12                 the item's id on the project's PRD page",
      "  PRD: none, <why>         when it belongs to no item (this one may also stand in the pull request's text)",
    ].join("\n"),
  };
}

function main(base: string, head: string): number {
  const log = execFileSync("git", ["log", "--no-merges", "--format=%B%x00", `${base}..${head}`], {
    encoding: "utf8",
  });
  const commits = log
    .split("\0")
    .map((c) => c.trim())
    .filter(Boolean);
  if (commits.length === 0) return 0;
  const { PR_TITLE: title, PR_BODY: body, PR_BRANCH: branch } = process.env;
  const verdict = planItemVerdict({ commits, title, body, branch });
  console.log(verdict.ok ? `✓ plan item: ${verdict.said}` : `✗ ${verdict.said}`);
  return verdict.ok ? 0 : 1;
}

if (process.argv[1]?.endsWith("names-plan-item.ts")) {
  const [base, head] = process.argv.slice(2);
  if (!base || !head) throw new Error("usage: names-plan-item.ts <base> <head>");
  process.exit(main(base, head));
}
