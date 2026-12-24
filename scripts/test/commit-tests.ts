// Whether a commit's tests passed (src/lib/prompts/commit-checks.ts, R5.6.2):
// a green deploy is no test, a squash merge takes its pull request's result
// only when the files are the same, and "not read" is not "not run".
// Run: npx tsx scripts/test/commit-tests.ts
import assert from "node:assert/strict";
import { checksState, readCommitTests } from "@/lib/prompts/commit-checks";

const run = (name: string, conclusion: string | null) => ({
  name,
  status: conclusion ? "COMPLETED" : "IN_PROGRESS",
  conclusion,
});

assert.equal(checksState([]), "none");
// What a merge commit on main really carries when its files were tested before.
assert.equal(
  checksState([
    run("tree", "SUCCESS"),
    run("deploy", "SUCCESS"),
    run("Publish and verify downloads", "SUCCESS"),
    run("check", "SKIPPED"),
    run("unit", "SKIPPED"),
  ]),
  "none",
  "a green deploy with every test skipped is not a pass",
);
const passed = [run("check", "SUCCESS"), run("unit (1/3)", "SUCCESS"), run("ship", "SKIPPED")];
assert.equal(checksState(passed), "passed");
assert.equal(checksState([...passed, run("deploy", "FAILURE")]), "passed", "a deploy is no test");
assert.equal(checksState([...passed, run("unit (2/3)", null)]), "running");
assert.equal(checksState([...passed, run("unit (2/3)", "FAILURE")]), "failed");
assert.equal(checksState([...passed, run("unit (2/3)", "CANCELLED")]), "none", "incomplete");
assert.equal(checksState([{ context: "forge/verify", state: "SUCCESS" }]), "passed");
assert.equal(checksState([{ context: "forge/verify", state: "PENDING" }]), "running");

const sha = (c: string) => c.repeat(40);
type Answers = Record<string, unknown>;
/** Answers each alias of a query from a table keyed by the commit or number asked for. */
function github(table: Answers, queries: string[] = []) {
  return async (query: string) => {
    queries.push(query);
    const repository: Answers = {};
    for (const m of query.matchAll(
      /(c\d+): (?:object\(expression: "(\w+)"\)|pullRequest\(number: (\d+)\))/g,
    )) {
      repository[m[1]!] = table[m[2] ?? `#${m[3]}`] ?? null;
    }
    return Response.json({ data: { repository } });
  };
}
const checks = (nodes: unknown[]) => ({ contexts: { nodes } });
const deployed = checks([run("deploy", "SUCCESS"), run("check", "SKIPPED")]);
const pull = (merge: string, tree: string, nodes: unknown[]) => ({
  mergeCommit: { oid: merge },
  commits: { nodes: [{ commit: { tree: { oid: tree }, statusCheckRollup: checks(nodes) } }] },
});
const merge = (oid: string, tree: string, pulls: unknown[]) => ({
  oid,
  tree: { oid: tree },
  statusCheckRollup: deployed,
  associatedPullRequests: { nodes: pulls },
});
const verdict = (on: string) => ({
  context: "forge/verify",
  state: "SUCCESS",
  description: `GitHub check passed on merge ${on}`,
});

async function main() {
  const table: Answers = {
    // Tested on the commit itself.
    [sha("a")]: { oid: sha("a"), tree: { oid: "t" }, statusCheckRollup: checks(passed) },
    // The pull request had the same files.
    [sha("b")]: merge(sha("b"), "t1", [pull(sha("b"), "t1", passed)]),
    // Main moved after the check: these files were never tested together.
    [sha("c")]: merge(sha("c"), "t2", [pull(sha("c"), "t1", passed)]),
    // The branch was behind, and its verdict names the test merge that ran.
    [sha("d")]: merge(sha("d"), "t3", [pull(sha("d"), "t1", [...passed, verdict("123456789abc")])]),
    "123456789abc": { tree: { oid: "t3" } },
    // The same, and that test merge had other files.
    [sha("e")]: merge(sha("e"), "t4", [pull(sha("e"), "t1", [...passed, verdict("cba987654321")])]),
    cba987654321: { tree: { oid: "t9" } },
    // GitHub links no pull request; the merge's title named #7.
    [sha("f")]: merge(sha("f"), "t5", []),
    "#7": pull(sha("f"), "t5", passed),
    // The number it names merged something else.
    [sha("1")]: merge(sha("1"), "t6", []),
    "#8": pull(sha("9"), "t6", passed),
  };
  const queries: string[] = [];
  const ask = github(table, queries);
  const commits = [
    ...["a", "b", "c", "d", "e"].map((c) => ({ sha: sha(c) })),
    { sha: sha("f"), pull: 7 },
    { sha: sha("1"), pull: 8 },
    { sha: sha("2") },
    { sha: 'x") { evil }' },
  ];
  const read = await readCommitTests(ask, "acme/shop", commits);
  assert.deepEqual(read.get(sha("a")), { state: "passed", on: "commit" });
  assert.deepEqual(read.get(sha("b")), { state: "passed", on: "pull-request" });
  assert.equal(read.get(sha("c"))?.state, "none");
  assert.deepEqual(read.get(sha("d")), { state: "passed", on: "pull-request" });
  assert.equal(read.get(sha("e"))?.state, "none");
  assert.deepEqual(read.get(sha("f")), { state: "passed", on: "pull-request" });
  assert.equal(
    read.get(sha("1"))?.state,
    "none",
    "a number that merged another commit proves nothing",
  );
  assert.equal(read.has(sha("2")), false, "a commit GitHub does not know is not read");
  assert.ok(!queries.some((q) => q.includes("evil")), "only a commit's name enters the query");

  const before = queries.length;
  await readCommitTests(ask, "acme/shop", [{ sha: sha("a") }, { sha: sha("c") }]);
  assert.equal(queries.length, before, "a result that was just read is not asked for again");

  const down = async () => new Response(null, { status: 500 });
  assert.equal((await readCommitTests(down, "acme/shop", [{ sha: sha("3") }])).size, 0);
  assert.equal((await readCommitTests(null, "acme/shop", [{ sha: sha("4") }])).size, 0);
  console.log("commit-tests: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
