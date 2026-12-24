// A PRD version that waits for its owner's yes (lib/prd/proposals, R5.6.6),
// against a GitHub that is a table of answers; and what a person answered to
// the build's suggestions (lib/prd/suggestions, R5.5).
// Run: npx tsx scripts/test/prd-proposals.ts
import assert from "node:assert/strict";
import {
  acceptProposal,
  changedLines,
  declineProposal,
  planOfFiles,
  readProposals,
  type GithubCall,
} from "../../src/lib/prd/proposals";
import { acceptWords, suggestionKey, withoutAnswered } from "../../src/lib/prd/suggestions";

const f = (filename: string, over = {}) => ({ filename, status: "modified", ...over });
assert.equal(
  planOfFiles([f("docs/prd/shop/PRD.md"), f("docs/prd/shop/versions/PRD.v1.md")]),
  "shop",
);
assert.equal(planOfFiles([f("docs/prd/shop/PRD.md"), f("src/index.ts")]), null);
assert.equal(planOfFiles([f("docs/prd/shop/PRD.md"), f("docs/prd/other/PRD.md")]), null);
assert.equal(planOfFiles([f("docs/prd/../../x")]), null);
assert.equal(
  planOfFiles([f("docs/prd/shop/a.md", { previous_filename: "AGENTS.md" })]),
  null,
  "a file moved in from elsewhere is a change elsewhere",
);
assert.deepEqual(changedLines("@@ -1,2 +1,2 @@\n # Shop\n-old\n+new\n+"), [
  { kind: "removed", text: "old" },
  { kind: "added", text: "new" },
]);

const HEAD = "a".repeat(40);
const pull = (number: number, title: string, over = {}) => ({
  number,
  title,
  html_url: `https://github.com/acme/shop/pull/${number}`,
  state: "open",
  draft: true,
  node_id: `n${number}`,
  created_at: "2027-01-04T10:00:00Z",
  head: { sha: HEAD },
  base: { ref: "main" },
  ...over,
});
const prdFiles = [f("docs/prd/shop/SHOP-PRD.md", { patch: "@@\n-1.0\n+1.1" })];
function github(over: Record<string, unknown> = {}) {
  const wrote: string[] = [];
  const table: Record<string, unknown> = {
    "/repos/acme/shop/pulls?state=open&per_page=100": [
      pull(1, "[PRD] shop: cash too"),
      pull(2, "feat: a thing"),
      pull(3, "[PRD] sneaks code in"),
    ],
    "/repos/acme/shop/pulls/1": pull(1, "[PRD] shop: cash too"),
    "/repos/acme/shop/pulls/1/files?per_page=100": prdFiles,
    "/repos/acme/shop/pulls/3/files?per_page=100": [...prdFiles, f("src/index.ts")],
    [`/repos/acme/shop/commits/${HEAD}/check-runs?per_page=100`]: {
      check_runs: [{ status: "completed", conclusion: "success" }],
    },
    [`/repos/acme/shop/commits/${HEAD}/status`]: { statuses: [] },
    "/graphql": { data: {} },
    "/repos/acme/shop/pulls/1/merge": { merged: true },
    ...over,
  };
  const call: GithubCall = async (path, init) => {
    if (init) wrote.push(`${init.method} ${path}`);
    return path in table ? { status: 200, json: table[path] } : { status: 404, json: null };
  };
  return { call, wrote };
}
const seen = { number: 1, head: HEAD };

async function main() {
  const listed = await readProposals(github().call, "acme/shop");
  assert.deepEqual(
    listed?.map((p) => [p.number, p.title, p.slug, p.into, p.isNew, p.lines.length]),
    [[1, "shop: cash too", "shop", "main", false, 2]],
    "only what is titled as a PRD and touches nothing else",
  );
  const wider = github({
    "/repos/acme/shop/pulls/1/files?per_page=100": [...prdFiles, f("docs/prd/shop/adr/1.md")],
  });
  assert.deepEqual(
    (await readProposals(wider.call, "acme/shop"))?.[0]?.also,
    ["adr/1.md"],
    "a change that is not shown is named",
  );
  assert.equal(await readProposals(async () => ({ status: 500, json: null }), "acme/shop"), null);

  // Accept: made ready, then merged at the commit that was read.
  const good = github();
  assert.deepEqual(await acceptProposal(good.call, "acme/shop", seen), { ok: true });
  assert.deepEqual(good.wrote, ["POST /graphql", "PUT /repos/acme/shop/pulls/1/merge"]);

  // Never round a check, nor past what the person saw.
  const checks = `/repos/acme/shop/commits/${HEAD}/check-runs?per_page=100`;
  for (const [over, why] of [
    [{ [checks]: { check_runs: [{ status: "in_progress" }] } }, /still running/],
    [
      { [checks]: { check_runs: [{ status: "completed", conclusion: "failure" }] } },
      /A check failed/,
    ],
    [
      { "/repos/acme/shop/pulls/1": pull(1, "[PRD] x", { head: { sha: "b".repeat(40) } }) },
      /changed since you looked/,
    ],
    [
      { "/repos/acme/shop/pulls/1/files?per_page=100": [...prdFiles, f("src/a.ts")] },
      /not a waiting PRD version/,
    ],
  ] as const) {
    const gh = github(over);
    const answer = await acceptProposal(gh.call, "acme/shop", seen);
    assert.match(answer.ok ? "" : answer.why, why);
    assert.deepEqual(gh.wrote, [], "nothing is written");
  }
  const no = github();
  assert.deepEqual(await declineProposal(no.call, "acme/shop", seen), { ok: true });
  assert.deepEqual(no.wrote, ["PATCH /repos/acme/shop/pulls/1"]);

  // ── Suggestions: an answer is kept under the words ─────────────────────────
  const s = { n: 1, title: "Say what a walk is", text: "R3 has none.", items: ["R3"] };
  assert.equal(suggestionKey(s), suggestionKey({ ...s, title: "say what a  walk is" }));
  const again = { ...s, text: "R3 has none, and R4 neither." };
  const left = withoutAnswered([{ suggestions: [s, again] }], new Set([suggestionKey(s)]));
  assert.deepEqual(left[0]!.suggestions, [again], "a new reason is asked again");
  assert.match(suggestionKey(s), /^[0-9a-z]{1,40}$/, "what the route takes");
  assert.equal(acceptWords({ title: "T", text: "w".repeat(3000) }, 1500).length, 1500);
  console.log("prd-proposals: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
