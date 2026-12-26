// A branch's whole history (src/lib/prd/history.ts, mirror.ts; R5.6.2, R119):
// every page is read, new commits are added on top, `PRD:` lines name items,
// and work that came in with a merge is proven on that merge.
// Run: npx tsx scripts/test/prd-history.ts
import "./lib/state-dir";
import assert from "node:assert/strict";
import { clearHistory, historyKept, readHistory } from "@/lib/prd/history";
import { landings, mergedFrom, trailerItems, type BranchCommit } from "@/lib/prd/mirror";

// ── The lines a squash merge keeps ──────────────────────────────────────────
assert.deepEqual(
  trailerItems(
    "[R9] Everything (#12)\n\n* feat: one\n\nPRD: R47, R54\nPrompt: 1a2b\n\n* fix: two\n\nPRD: R47 R137.7\nPRD: R134-13.2\nPRD: 7.5\nThe PRD: R99 is mentioned",
  ),
  ["R47", "R54", "R137.7"],
  "a finding under an item, a section number and prose are not items",
);

// ── A merge of several commits ──────────────────────────────────────────────
const c = (sha: string, title: string, parents: string[], items: string[] = []): BranchCommit => ({
  sha,
  title,
  items,
  parents,
  date: `2027-01-0${parents.length}T00:00:00Z`,
  url: null,
});
const commits = [
  c("m3", "chore: later (#22)", ["m2"]),
  c("m2", "The batch, released (#21)", ["m1", "w2"]),
  c("w2", "[R7] two", ["w1"]),
  c("w1", "feat: one", ["m1"], ["R8"]),
  c("m1", "[R1] first (#20)", []),
];
assert.deepEqual([...landings(commits)].map(([sha, on]) => [sha, on.sha]).sort(), [
  ["w1", "m2"],
  ["w2", "m2"],
]);
assert.deepEqual(
  mergedFrom(commits, "main").map((m) => [m.number, m.mergeCommit, m.carries ?? []]),
  [
    [21, "m2", []],
    [21, "m2", ["R8"]],
    [20, "m1", []],
  ],
);

// ── Every page, then only what is new ───────────────────────────────────────
async function main() {
  const all = Array.from({ length: 730 }, (_, i) => `sha${String(730 - i).padStart(4, "0")}`);
  let asked = 0;
  const mirror = (async (input: string | URL | Request) => {
    asked++;
    const url = new URL(String(input));
    const page = Number(url.searchParams.get("page"));
    const limit = Number(url.searchParams.get("limit"));
    return Response.json(
      all
        .slice((page - 1) * limit, page * limit)
        .map((sha) => ({ sha, commit: { message: `work ${sha}` } })),
    );
  }) as typeof fetch;

  clearHistory();
  const first = await readHistory("acme/shop", "main", mirror);
  assert.ok(first && first.commits.length >= 400, "the newest pages are there at once");
  assert.equal(first.complete, false, "and it is said that older ones are not");
  let whole = first;
  for (let i = 0; i < 50 && !whole.complete; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    whole = (await readHistory("acme/shop", "main", mirror))!;
  }
  assert.equal(whole.complete, true);
  assert.deepEqual(
    whole.commits.map((k) => k.sha),
    all,
    "every commit once, in order",
  );

  all.unshift("sha9001", "sha9000");
  asked = 0;
  const later = await readHistory("acme/shop", "main", mirror);
  assert.equal(asked, 1, "one page answers for what is new");
  assert.deepEqual(
    later?.commits.map((k) => k.sha),
    all,
  );

  // A release starts a new process with an empty memory: the whole history is
  // there at once, from the disk, and only what is new is asked for.
  await historyKept();
  clearHistory();
  all.unshift("sha9002");
  asked = 0;
  const released = await readHistory("acme/shop", "main", mirror);
  assert.equal(released?.complete, true, "nothing looks unbuilt after a release");
  assert.equal(asked, 1);
  assert.deepEqual(
    released?.commits.map((k) => k.sha),
    all,
  );
  clearHistory();
  const other = await readHistory("acme/shop", "main", mirror, "someone-else ");
  assert.equal(other?.complete, false, "what one account read is not shown to another");

  // One answer that gets lost does not end the reading.
  let lost = false;
  const flaky = (async (input: string | URL | Request) => {
    if (!lost && new URL(String(input)).searchParams.get("page") === "3") {
      lost = true;
      return new Response(null, { status: 502 });
    }
    return mirror(input);
  }) as typeof fetch;
  clearHistory();
  const again = await readHistory("acme/lossy", "main", flaky);
  assert.ok(lost && again && again.commits.length >= 400);

  const down = (async () => new Response(null, { status: 502 })) as typeof fetch;
  assert.equal(await readHistory("acme/shop", "main", down), null, "no answer is not no commits");
  console.log("prd-history: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
