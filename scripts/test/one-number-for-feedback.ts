/**
 * "N needs you" has ONE derivation.
 *
 * Measured on production 2026-09-22, on a single 1512px screen: the sidebar
 * badged Feedback **4** and /today's front-door verdict said "**5** feedback
 * reports to triage". Four inches apart, one payload, two numbers — the exact
 * defect the verdict had just been built to end, reappearing one component to
 * the left of it.
 *
 * Four derivations existed, in three spellings:
 *   use-control-inbox    Σ (s.newCount || s.openCount)
 *   ControlInbox         s.newCount > 0 ? s.newCount : s.openCount
 *   FeedbackNavCount     Σ s.newCount
 *
 * TWO RULES, both about honesty rather than tidiness:
 *
 *   1. ONE OWNER. What waits for a person is counted by the Inbox
 *      (lib/inbox/list). No page adds the per-project counts up for itself; it
 *      does not matter that all four were written by someone being careful.
 *   2. DISPATCHED IS NOT WAITING ON YOU. `newCount || openCount` is backwards:
 *      1 new + 4 dispatched contributes 1, but 0 new + 4 dispatched
 *      contributes 4, so progress INFLATES a number captioned "to triage".
 *
 * Run: npx tsx scripts/test/one-number-for-feedback.ts
 */
import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative } from "path";

const ROOT = process.cwd();
/** The producer. It may name the columns — it computes them. */
const PRODUCER = "src/db/queries/site-feedback.ts";

let failures = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures++;
    console.log(`  ✗ ${name}`);
    console.log(`    ${err instanceof Error ? err.message : String(err)}`);
  }
}
function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(p)) out.push(p);
  }
  return out;
}
/** Comments are stripped before scanning — the files that EXPLAIN the banned
 *  formula are the ones that quote it, and a gate that fails on its own
 *  documentation teaches you to delete the documentation. */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const files = walk(join(ROOT, "src")).map((p) => ({
  rel: relative(ROOT, p),
  src: strip(readFileSync(p, "utf8")),
}));

console.log("one-number-for-feedback:");

check("THE BUG: the backwards fallback exists nowhere", () => {
  // `newCount || openCount` and `newCount > 0 ? newCount : openCount` are the
  // same wrong rule in two spellings. Ban the RULE, both ways of writing it —
  // and everywhere, the owner included, because it is not right there either.
  const offenders = files.filter(
    (f) =>
      /newCount\s*\|\|\s*[\w.]*openCount/.test(f.src) ||
      /newCount\s*>\s*0\s*\?[^:]*:\s*[\w.]*openCount/.test(f.src),
  );
  assert(
    offenders.length === 0,
    `dispatched work counted as awaiting triage in: ${offenders.map((o) => o.rel).join(", ")}`,
  );
});

check("RULE 1: no page adds the counts up itself", () => {
  const offenders = files.filter(
    (f) =>
      f.rel !== PRODUCER && /reduce\s*\([^)]*\)?[\s\S]{0,120}?\b(newCount|openCount)\b/.test(f.src),
  );
  assert(
    offenders.length === 0,
    `a second derivation of the feedback count lives in: ${offenders.map((o) => o.rel).join(", ")} — read the Inbox count instead`,
  );
});

check("nothing re-declares the summary SHAPE either", () => {
  // NotificationPanel carried a structural copy of ProjectFeedbackSummary.
  // A second declaration does not break at runtime, which is why it survives:
  // it just quietly stops seeing any field the real type gains.
  const offenders = files.filter(
    (f) =>
      f.rel !== PRODUCER &&
      /type\s+\w*FeedbackSummary\s*=\s*\{[\s\S]{0,200}?\bnewCount\b[\s\S]{0,120}?\bopenCount\b/.test(
        f.src,
      ),
  );
  assert(
    offenders.length === 0,
    `a second declaration of the feedback summary shape lives in: ${offenders.map((o) => o.rel).join(", ")} — import it from ${PRODUCER}`,
  );
});

check("the producer still guarantees presence, so the list needs no fallback", () => {
  const src = files.find((f) => f.rel === PRODUCER)!.src;
  assert(
    /inArray\(\s*siteFeedback\.status,\s*\[\s*FEEDBACK_STATUS\.NEW,\s*FEEDBACK_STATUS\.DISPATCHED/.test(
      src,
    ),
    "listFeedbackSummary no longer filters to new+dispatched — a dispatched-only project may now be absent, and the reason the count needs no fallback is gone",
  );
});

console.log(failures === 0 ? "  all good" : `  ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
