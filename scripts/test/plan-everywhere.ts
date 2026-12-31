// One plan per project, wherever it is kept (R47): a ROADMAP.md is read as the
// plan, a project without any file keeps its plan in Loki, what no plan knows
// of is named, and every job is told where the plan is. Pure: the mirror is a
// table of answers.
// Run: npx tsx scripts/test/plan-everywhere.ts
import assert from "node:assert/strict";
import { withLiveCheck } from "@/lib/live-check/rules";
import { asksForPicture } from "@/lib/awareness/next-step";
import { planFacts, projectNamedIn } from "@/lib/loki/plan-facts";
import { describePlan } from "@/lib/mcp/describe-plan";
import { renderDirectTask } from "@/lib/orchestration/renderers";
import { changePrdPrompt } from "@/lib/prd/create";
import { itemBrief } from "@/lib/prd/item-brief";
import { itemNamed, nextItemId, type KeptChange } from "@/lib/prd/item-layer";
import { ITEM_ID_SHAPE } from "@/lib/prd/item-limits";
import { clearPrdCache, listProjectPrds, loadPrdPage } from "@/lib/prd/load";
import { trailerItems, type BranchCommit } from "@/lib/prd/mirror";
import { outsideLine, outsidePlan } from "@/lib/prd/outside";
import { doneMark, OWN_PLAN_SLUG, withDone } from "@/lib/prd/own-plan";
import { parseRoadmapPlan } from "@/lib/prd/roadmap";
import { itemIdsIn } from "@/lib/prompts/item-ids";

const ROADMAP = `# Where the shop goes

## Now
### Pay on a phone {#pay}
Someone on the tram can pay in one minute.
- [x] A card is taken {#card}
- [ ] TWINT is taken. It opens the app, and
  comes back to the shop.
- [ ] A receipt arrives {#r7}

## Later
### Open a second shop
In another town.

## Shipped
### The shop itself
`;

const API = "https://git.orangecat.ch/api/v1/repos/acme/shop";
const RAW = "https://git.orangecat.ch/acme/shop/raw/branch/main";
const NOW = new Date("2027-01-10T10:00:00Z");
function mirror(table: Record<string, unknown>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    // The longest match: the commits of one file before the commits of a branch.
    const key = Object.keys(table)
      .filter((k) => url === k || url.startsWith(`${k}&`) || url.startsWith(`${k}?`))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) return new Response("not found", { status: 404 });
    const body = table[key];
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
}
const commit = (sha: string, message: string, date = "2027-01-09T10:00:00Z") => ({
  sha,
  html_url: `https://git.orangecat.ch/acme/shop/commit/${sha}`,
  commit: { message, committer: { date } },
});
const gitUrl = "https://github.com/acme/shop";
const itemsOf = (r: Awaited<ReturnType<typeof loadPrdPage>>) =>
  r.state === "ready" ? r.data.phases.flatMap((p) => p.items) : [];

async function main() {
  // ── A roadmap is a plan ───────────────────────────────────────────────────
  const plan = parseRoadmapPlan(ROADMAP);
  assert.deepEqual(
    plan.items.map((i) => [i.title, i.phase, Boolean(i.doneBy)]),
    [
      ["A card is taken", "now", true],
      ["TWINT is taken", "now", false],
      ["A receipt arrives", "now", false],
      ["Open a second shop", "later", false],
      ["The shop itself", "done", true],
    ],
  );
  const [card, twint, receipt] = plan.items;
  assert.match(twint!.body!, /comes back to the shop/, "the whole line is in its text");
  assert.match(twint!.body!, /Part of “Pay on a phone”/);
  assert.equal(receipt!.id, "R7", "a number the author gave is kept");
  assert.ok(plan.items.every((i) => ITEM_ID_SHAPE.test(i.id)));
  assert.deepEqual(trailerItems(`x\n\nPRD: ${twint!.id}`), [twint!.id], "a commit can name it");
  assert.deepEqual(itemIdsIn(`do ${twint!.id} now`), [twint!.id], "and so can a sentence");

  // Ticked, marked and moved: still the same item.
  const later = parseRoadmapPlan(
    ROADMAP.replace("- [x] A card is taken {#card}\n", "").replace(
      "- [ ] A receipt arrives {#r7}",
      "- [ ] A receipt arrives {#r7}\n- [x] A card is taken",
    ),
  );
  assert.ok(itemNamed(later.items, card!.id), "its number does not hang on its place or its mark");
  const many = parseRoadmapPlan(
    `## Now\n### All\n${Array.from({ length: 400 }, (_, i) => `- [ ] Line ${i} of the list`).join("\n")}\n- [ ] Line 1 of the list`,
  );
  assert.equal(new Set(many.items.map((i) => i.id)).size, 401, "no two items share a number");
  assert.equal(nextItemId(plan.items, []), "R8", "numbers from words are not counted on from");

  // ── Loaded from a repository that has no docs/prd ─────────────────────────
  const base = {
    [API]: { default_branch: "main" },
    [`${API}/branches?limit=100`]: [{ name: "main" }],
    [`${RAW}/ROADMAP.md`]: ROADMAP,
    [`${API}/commits?sha=main`]: [
      commit("aaa", `feat: pay with TWINT (#12)\n\nPRD: ${twint!.id}`),
      commit("bbb", "feat: a new front page (#11)"),
      commit("ccc", "feat: the card is taken (#10)"),
      commit("ddd", "docs: a word (#9)"),
      commit("eee", "fix: a typo on the bill (#8)\n\nPRD: none, a typo"),
      commit("fff", "feat: long ago (#1)", "2026-10-01T10:00:00Z"),
    ],
    [`${API}/commits?sha=main&path=ROADMAP.md`]: [commit("ccc", "feat: the card is taken (#10)")],
  };
  clearPrdCache();
  assert.deepEqual(await listProjectPrds(gitUrl, mirror(base)), ["roadmap"]);
  const read = await loadPrdPage({ gitUrl, fetcher: mirror(base), now: NOW });
  assert.equal(read.state, "ready");
  if (read.state !== "ready") return;
  const status = Object.fromEntries(itemsOf(read).map((i) => [i.title, i.status]));
  assert.equal(status["TWINT is taken"], "built", "a merge that names it builds it");
  assert.equal(status["A card is taken"], "built", "so does the tick");
  assert.equal(read.data.nextItemId, "R7");
  assert.deepEqual(
    read.data.outside?.outside.map((c) => c.number),
    [11],
    "one change is in no plan: not the one that changed the plan, nor upkeep, nor the one that says why",
  );
  assert.equal(read.data.outside?.changes, 4);

  // A plan of its own is the plan; the roadmap beside it is not a second one.
  clearPrdCache();
  const both = {
    ...base,
    [`${API}/contents/docs/prd?ref=main`]: [{ name: "shop", type: "dir", sha: "p" }],
    [`${API}/contents/docs/prd/shop?ref=main`]: [{ name: "PRD.md", type: "file", sha: "f" }],
    [`${RAW}/docs/prd/shop/PRD.md`]: "# Shop\n",
  };
  assert.deepEqual(await listProjectPrds(gitUrl, mirror(both)), ["shop", "roadmap"]);
  const beside = await loadPrdPage({ gitUrl, slug: "roadmap", fetcher: mirror(both), now: NOW });
  assert.equal(beside.state === "ready" && beside.data.slug, "roadmap", "opened when chosen");

  // ── What a plan's own line says counts, after evidence and before nothing ─
  const SAID = `# Shop: PRD

## 3. Items
- **R1** Pay by card
  - Now: built. in the menu
- **R2** Book a table
  - Now: not-started. —
- **R3** Send a bill
  - Now: in-progress. the form exists
- **R4** A letter each week
  - Now: held. email cost

## Appendix D. Item index
| ID | Phase | Item |
| --- | --- | --- |
| R1 | 1 | Pay by card |
| R2 | 1 | Book a table |
| R3 | 1 | Send a bill |
| R4 | 1 | A letter each week |
`;
  clearPrdCache();
  const said = await loadPrdPage({
    gitUrl,
    fetcher: mirror({ ...both, [`${RAW}/docs/prd/shop/PRD.md`]: SAID }),
    now: NOW,
  });
  assert.deepEqual(
    itemsOf(said).map((i) => i.status),
    ["built", "not-started", "in-progress", "held"],
    JSON.stringify(said.state === "ready" && said.data.problems),
  );
  assert.match(itemsOf(said)[3]!.reason, /email cost/);
  if (said.state === "ready") {
    assert.equal(said.data.nextItemId, "R3", "what was left half done comes first");
    assert.match(said.data.queue[0]!.reason, /nobody is on it/);
    assert.equal(said.data.outside?.changes, 4);
    assert.ok(
      !said.data.outside?.outside.some((c) => c.number === 10),
      "a change to the roadmap was planned",
    );
  }

  // ── No file, no repository: the plan is kept in Loki ──────────────────────
  const at = (n: number) => new Date(NOW.getTime() - n * 60_000);
  const add: KeptChange = {
    itemId: "R1",
    kind: "add",
    comment: "x",
    title: "People can book a table",
    body: "They pick a time.",
    place: { phase: "now", after: null },
    createdAt: at(9),
  };
  const keptFor = (rows: KeptChange[]) => async (slug: string) =>
    slug === OWN_PLAN_SLUG ? rows : [];
  assert.deepEqual(await loadPrdPage({ gitUrl: null, keptFor: keptFor([]) }), {
    state: "no-repository",
  });
  const own = await loadPrdPage({ gitUrl: null, keptFor: keptFor([add]), now: NOW });
  assert.equal(own.state === "ready" && own.data.slug, OWN_PLAN_SLUG);
  assert.equal(own.state === "ready" && own.data.nextItemId, "R1");
  assert.equal(own.state === "ready" && own.data.ownForFile, undefined, "there is no file");

  const body = withDone(add.body, "10 Jan 2027", "by Claude. I booked one");
  assert.equal(doneMark(body), "Marked done 10 Jan 2027: by Claude. I booked one");
  assert.equal(withDone(body, "11 Jan 2027", "again").match(/\*\*Done/g)?.length, 1);
  const done: KeptChange = { ...add, kind: "reword", body, place: null, createdAt: at(1) };
  const finished = itemsOf(
    await loadPrdPage({ gitUrl: null, keptFor: keptFor([done, add]), now: NOW }),
  )[0]!;
  assert.equal(finished.status, "built");
  assert.match(finished.reason, /Marked done 10 Jan 2027/);
  const tried = withLiveCheck(finished, [
    {
      id: "1",
      item: "R1",
      ok: true,
      seenBy: "person",
      notes: [],
      commit: null,
      pictures: [],
      at: NOW.toISOString(),
    },
  ]);
  assert.equal(tried.status, "live", "done and tried by a person");
  // The plan's own word counts in a text written through the plan tool too.
  const begun: KeptChange = {
    ...add,
    kind: "reword",
    body: `${add.body}\n\n- Now: in-progress. Part 1 waits in a pull request.`,
    place: null,
    createdAt: at(1),
  };
  const started = itemsOf(
    await loadPrdPage({ gitUrl: null, keptFor: keptFor([begun, add]), now: NOW }),
  )[0]!;
  assert.equal(started.status, "in-progress");
  assert.match(started.reason, /The plan says it is started: Part 1 waits in a pull request\./);
  // Taken out of the text again: it is not started.
  const plain: KeptChange = { ...begun, body: add.body, createdAt: at(0) };
  assert.equal(
    itemsOf(
      await loadPrdPage({ gitUrl: null, keptFor: keptFor([plain, begun, add]), now: NOW }),
    )[0]!.status,
    "not-started",
  );
  // Taken out again: the page offers to start, instead of an empty list.
  const gone: KeptChange = { ...add, kind: "remove", createdAt: at(1) };
  assert.equal(
    (await loadPrdPage({ gitUrl: null, slug: OWN_PLAN_SLUG, keptFor: keptFor([gone, add]) })).state,
    "no-repository",
  );
  // A repository without any plan file shows the same plan, and merges count.
  clearPrdCache();
  const bare = {
    ...base,
    [`${API}/commits?sha=main`]: [commit("abc", "feat: book (#3)\n\nPRD: R1")],
  };
  delete (bare as Record<string, unknown>)[`${RAW}/ROADMAP.md`];
  assert.equal((await loadPrdPage({ gitUrl, fetcher: mirror(bare) })).state, "no-prd");
  const withCode = await loadPrdPage({
    gitUrl,
    fetcher: mirror(bare),
    keptFor: keptFor([add]),
    now: NOW,
  });
  assert.equal(itemsOf(withCode)[0]?.status, "built");

  // ── What no plan knows of ─────────────────────────────────────────────────
  const c = (sha: string, title: string, more: Partial<BranchCommit> = {}): BranchCommit => ({
    sha,
    title,
    date: "2027-01-09T10:00:00Z",
    url: null,
    ...more,
  });
  const found = outsidePlan(
    [
      c("m", "Merge pull request #5", { parents: ["z", "y"] }),
      c("y", "feat: in two commits", { items: ["R1"] }),
      c("x", "chore(deps): bump"),
      c("w", "fix: seen (#4)"),
      c("z", "A change without a kind (#2)"),
    ],
    { linked: new Set([4]), planCommits: [], now: NOW },
  );
  assert.deepEqual(
    found?.outside.map((o) => o.number),
    [2],
  );
  assert.equal(outsidePlan(null, { linked: new Set(), planCommits: [], now: NOW }), null);
  assert.equal(outsideLine([{ project: "a", read: { days: 14, changes: 3, outside: [] } }]), null);
  assert.equal(
    outsideLine([{ project: "Shop", read: found! }])?.title,
    `1 of ${found!.changes} changes on Shop are in no plan`,
  );

  // ── Every job knows of the plan, once ─────────────────────────────────────
  assert.match(renderDirectTask("Fix the header"), /^## Task\nFix the header\n\n## The plan\n/);
  const named = 'Build it.\nEnd every commit message with the line "PRD: shop R1"';
  assert.equal(renderDirectTask(named), `## Task\n${named}`);
  assert.match(itemBrief({}, false, "roadmap"), /Tick the item's line/);
  assert.equal(itemBrief({ added: true }, false, OWN_PLAN_SLUG), "");
  const asked = { version: null, section: null, saidAt: NOW, batchBranch: "main" };
  assert.match(
    changePrdPrompt({ ...asked, slug: "roadmap", words: "Add tea" }),
    /Change ROADMAP\.md/,
  );

  // ── What a connected AI reads ─────────────────────────────────────────────
  const asRead = {
    project: "shop",
    state: read.state,
    plans: ["roadmap"],
    data: read.data,
    decisions: [
      { id: "abc", title: "The shop opens on Sundays", by: "Claude", at: NOW.toISOString() },
    ],
  };
  const words = describePlan(asRead);
  assert.match(words, /Next: R7\./);
  assert.match(words, /in no plan yet\n- The shop opens on Sundays \(by Claude, id abc\)/);
  assert.match(words, /in no plan\n- #11 A new front page/);
  assert.match(describePlan(asRead, "r7"), /R7: A receipt arrives[\s\S]*PRD: roadmap R7/);
  assert.match(
    describePlan({ ...asRead, state: "no-repository", data: null, plans: [], decisions: [] }),
    /no plan yet[\s\S]*loki_plan_write/,
  );
  // ── What Loki's own chat reads: the same plan, without tools it has not ───
  const chat = describePlan(asRead, undefined, false);
  assert.match(chat, /Next: R7\./);
  assert.doesNotMatch(chat, /loki_plan|`|, id abc/);
  for (const q of [
    "What is built and what comes next for the shop?",
    "what comes next?",
    "how far along are we",
    "what's left on the shop",
    "What is planned?",
  ])
    assert.ok(asksForPicture(q), q);
  for (const q of ["Write a poem", "Plan my birthday party", "What year was the tower finished?"])
    assert.ok(!asksForPicture(q), q);
  assert.match(planFacts("shop", asRead), /Next: R7\./);
  assert.match(planFacts("shop", null), /still being read/);
  const mine = [
    { name: "Liberorbis", gitUrl: "https://github.com/acme/libhaven" },
    { name: "shop", gitUrl: null },
  ];
  assert.equal(projectNamedIn("How far along is Libhaven?", mine), "Liberorbis");
  assert.equal(projectNamedIn("What comes next for the shop?", mine), "shop");
  assert.equal(projectNamedIn("What comes next?", mine), null);
  console.log("plan-everywhere: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
