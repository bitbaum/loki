/**
 * Where a project's checks should run, and what holds it back (PRD
 * compute-continuity R926, R927, R935), and the one switching choice (R928).
 *
 * Run: npx tsx scripts/test/compute-adviser.ts
 */
import assert from "node:assert/strict";
import type { Finding, Report } from "@/lib/analyzer/model";
import { adviseProject } from "@/lib/compute/adviser";
import { loadPriceList } from "@/lib/compute/price-list";
import { waitEstimate } from "@/lib/queue-wait";
import { maySwitchAutomatically, presetOf, presetPolicy } from "@/lib/switch-policy";

const prices = loadPriceList();
const finding = (id: Finding["id"], lostSeconds: number | null): Finding => ({
  id,
  lostSeconds,
  headline: `${id} headline.`,
  detail: "",
  fix: `${id} fix.`,
  changes: [],
});
const advise = (
  isPrivate: boolean | null,
  findings: Finding[] = [],
  computers = [{ name: "atelier", online: true }],
) =>
  adviseProject({
    project: { id: "p1", repo: "a/b" },
    report: { isPrivate, findings, numbers: {} as Report["numbers"] },
    computers,
    servers: prices.hetzner_cloud,
    pricesReadAt: prices.read_at,
  });

// Open code: the code host's free machines. Closed code: its own machine first.
const open = advise(false);
assert.equal(open.best.id, "github");
assert.match(open.best.price, /^Free/);
const closed = advise(true);
assert.equal(closed.best.id, "own");
assert.equal(closed.best.title, "atelier");
assert.match(closed.others.find((p) => p.id === "github")!.price, /charges for each minute/);
assert.equal(
  advise(true, [], []).best.id,
  "github",
  "nothing of its own: what needs no setting up",
);
assert.doesNotMatch(
  advise(null)
    .others.concat(advise(null).best)
    .map((p) => p.price)
    .join(),
  /because this code is open/,
);

// Each place says its price, where, who sees it and what is worse; a press or "not open yet".
for (const p of [open.best, ...open.others, closed.best, ...closed.others]) {
  for (const said of [p.price, p.where, p.whoSees, p.downside]) assert.match(said, /\.$/);
  assert.ok(p.action ? p.action.href : /not open yet/.test(p.title), p.id);
}
// A server that can be had now and is big enough for a build, with the day of its price.
const rent = open.others.find((p) => p.id === "rent")!;
assert.match(rent.title, /CPX32, 4 cores, 8 GB/);
assert.match(rent.price, /30\.49 a month.*Read 10 Dec 2026/);
assert.deepEqual(
  closed.others.filter((p) => p.free).map((p) => p.id),
  [],
);

// What cost most is named, with its own fix; a wait for a machine is answered by the place.
const slow = advise(false, [finding("superseded", 60), finding("repeat-failure", 900)]);
assert.deepEqual([slow.bottleneck, slow.fix], ["repeat-failure headline.", "repeat-failure fix."]);
assert.match(advise(false, [finding("queue", null)]).fix, /GitHub's machines: free/);
assert.match(advise(false).bottleneck, /^Nothing held/);

// ── One choice for the whole switching policy ───────────────────────────────
const tools = ["claude", "codex", "grok"];
const auto = presetPolicy("automatic", tools);
assert.equal(presetOf(auto, tools), "automatic");
assert.equal(presetOf(presetPolicy("ask", tools), tools), "ask");
assert.equal(presetOf({ ...auto, tools: { claude: "ask" } }, tools), "own");
assert.ok(maySwitchAutomatically(auto, { machine: "cloud" }));
assert.ok(!maySwitchAutomatically(auto, { tool: "grok" }), "never by itself");
assert.ok(!maySwitchAutomatically(auto, { tool: "codex", billed: true }), "nothing is spent");

// ── When a held start may begin ─────────────────────────────────────────────
const min = 60_000;
assert.equal(waitEstimate([5 * min, 9 * min], 0), null, "two are too few");
assert.match(waitEstimate([5 * min, 9 * min, 30 * min], 2 * min)!, /in about 7 min/);
assert.match(waitEstimate([5 * min, 9 * min, 30 * min], 10 * min)!, /longer than the usual 9 min/);
console.log("compute-adviser: ok");
