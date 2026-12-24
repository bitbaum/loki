/**
 * From a PRD item back to its reasons, and from a prompt on to what came of
 * it (R138.4, R138.6).
 *
 * Run: npx tsx scripts/test/prompt-trace.ts
 */
import assert from "node:assert/strict";
import { itemOrigin } from "@/lib/prd/sources";
import { checksState, readCommitChecks } from "@/lib/prompts/commit-checks";
import { askedAgain, gradePrompt, outcomeLine, shippedOf } from "@/lib/prompts/outcome";

const PRD = `# A plan

## 1. Goals

- **R5** **Show the time (G 23:15, looking at the page).** G: "It doesn't show the time. It would help."
  - **Seen (21 Dec 2026):** the page of the shop had only a date on it.
  - Goes with R9 and R5.1.
- **R6** **Plain.** Nothing said of why.

## 2. More

### R138 Trace the work (G 22 Dec 23:26) — HIGH
- G's words (02:27): "I would like to have a record of those prompts" "and track everything"

### R138-1 (22 Dec 22:40, found by a tester): something else
- **R138.1** part
`;
const five = itemOrigin(PRD, "R5");
assert.deepEqual(five.sources, [
  { kind: "words", who: "G", when: "23:15", quote: "It doesn't show the time. It would help." },
  { kind: "asked", who: "G", when: "23:15, looking at the page" },
  { kind: "found", when: "21 Dec 2026", text: "the page of the shop had only a date on it." },
]);
assert.deepEqual(five.named, ["R9"], "its own parts are not another item");
assert.deepEqual(five.section, { index: 1, title: "1. Goals" });
assert.deepEqual(itemOrigin(PRD, "R6").sources, [], "no source is said to be none");
const trace = itemOrigin(PRD, "R138");
assert.deepEqual(trace.sources[0], {
  kind: "words",
  who: "G",
  when: "02:27",
  quote: "I would like to have a record of those prompts … and track everything",
});
assert.equal(trace.section?.title, "2. More");
assert.equal(itemOrigin(PRD, "R99").section, null);

// ── What came of a prompt ─────────────────────────────────────────────────
const min = 60_000;
const o = {
  at: 0,
  lastAt: 42 * min,
  outputTokens: 18_200,
  commits: [{ items: ["R74"], checks: "passed" as const }],
  askedAgain: false,
  now: 10 * 60 * min,
};
assert.equal(gradePrompt(o), "delivered");
assert.equal(outcomeLine(o), "1 commit, checks passed · 42 min · 18k tokens written");
assert.equal(gradePrompt({ ...o, commits: [{ items: [], checks: null }] }), "committed");
assert.equal(gradePrompt({ ...o, commits: [{ items: [], checks: "running" }] }), "checking");
assert.equal(gradePrompt({ ...o, commits: [{ items: [], checks: "failed" }] }), "needs-more");
assert.equal(gradePrompt({ ...o, askedAgain: true }), "needs-more");
assert.equal(gradePrompt({ ...o, commits: [] }), "no-commit");
assert.equal(gradePrompt({ ...o, commits: [], lastAt: null }), "unknown");
assert.equal(gradePrompt({ ...o, now: 43 * min }), "working");
// Forward to what went live, where Loki followed the change.
assert.equal(shippedOf("deployed"), "live");
assert.equal(shippedOf("deploying"), "going-live");
assert.equal(shippedOf("merged"), "merged");
assert.equal(shippedOf("pr_open"), null);
assert.equal(gradePrompt({ ...o, commits: [], shipped: "live" }), "delivered");
assert.equal(gradePrompt({ ...o, shipped: "not-live" }), "needs-more");
assert.match(outcomeLine({ ...o, shipped: "merged" }), /checks passed · merged · 42/);
const ask = (at: number, items: string[], sender = "person") => ({ at, items, sender });
assert.equal(askedAgain(ask(0, ["R74"]), [ask(0, ["R74"]), ask(60 * min, ["R74"])]), true);
assert.equal(askedAgain(ask(0, ["R74"]), [ask(60 * min, ["R74"], "agent")]), false);
assert.equal(askedAgain(ask(0, ["R74"]), [ask(25 * 60 * min, ["R74"])]), false);

// ── A commit's checks ─────────────────────────────────────────────────────
const done = (conclusion: string) => ({ status: "completed", conclusion });
assert.equal(checksState([]), "none");
assert.equal(checksState([done("success"), done("skipped")]), "passed");
assert.equal(checksState([done("success"), { status: "in_progress" }]), "running");
assert.equal(checksState([done("failure"), { status: "in_progress" }]), "failed");
assert.equal(checksState([done("cancelled")]), "none");
void (async () => {
  let asked = 0;
  const github = async () => {
    asked++;
    return Response.json({ check_runs: [done("success")] });
  };
  assert.equal((await readCommitChecks(github, "a/b", ["s1", "s1"])).get("s1"), "passed");
  await readCommitChecks(github, "a/b", ["s1"]);
  assert.equal(asked, 1, "a finished result is read once");
  const down = async () => new Response(null, { status: 500 });
  assert.equal((await readCommitChecks(down, "a/b", ["s2"])).has("s2"), false);
  assert.equal((await readCommitChecks(null, "a/b", ["s3"])).size, 0);
  console.log("prompt-trace: ok");
})();
