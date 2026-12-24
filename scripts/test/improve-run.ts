/** R16.3: one run per app, on the owner's own AI plan, that never ships by itself. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { improveBrief, improveOn, type ImproveApp } from "../../src/lib/improve/brief";
import { improveOnce, type ImproveParts } from "../../src/lib/improve/run";

const app: ImproveApp = {
  app: "Invented Shop",
  project: "shop",
  liveUrl: "https://shop.example",
  changesAtMost: 3,
};
let started = 0;
let last: { href: string; open: boolean } | null = null;
const parts = (over: Partial<ImproveParts> = {}): ImproveParts => ({
  latest: async () => last,
  ownPlan: async () => true,
  start: async () => {
    started += 1;
    return { runId: "r1", href: "/terminal?project=shop-1" };
  },
  record: async (run) => {
    last = { href: run.href, open: true };
  },
  ...over,
});

async function main() {
  const [a, b] = await Promise.all([improveOnce(app, parts()), improveOnce(app, parts())]);
  assert.deepEqual(a, { ok: true, href: "/terminal?project=shop-1", started: true });
  assert.deepEqual(b, { ok: true, href: "/terminal?project=shop-1", started: false });
  assert.equal(started, 1, "two presses at once start one run");
  assert.equal((await improveOnce(app, parts())).ok, true);
  assert.equal(started, 1, "a later press opens the one that is going");
  last = { href: "/terminal?project=shop-1", open: false };
  await improveOnce(app, parts());
  assert.equal(started, 2, "after it ended, a press starts the next");

  last = null;
  const paid = await improveOnce(app, parts({ ownPlan: async () => false }));
  assert.equal(paid.ok, false);
  assert.equal(started, 2, "never on Loki's own key");
  const off = await improveOnce(app, parts({ start: async () => ({ error: "No machine." }) }));
  assert.deepEqual(off, { ok: false, error: "No machine." });

  const brief = improveBrief(app);
  assert.ok(brief.length < 4000);
  assert.match(brief, /at most 3 changes/);
  assert.match(brief, /as a DRAFT/, "a ready one would be merged by itself once green");
  for (const never of ["merge", "deploy", "delete data", "spend money"])
    assert.ok(brief.split("never does:")[1]!.includes(never), never);

  assert.equal(improveOn({}), false, "off until the owner turns it on");
  assert.equal(improveOn({ LOKI_IMPROVE_APP: "1" }), true);
  const route = readFileSync("src/app/api/admin/improve/route.ts", "utf8");
  assert.match(route, /!isOperatorId\(userId\) \|\| !improveOn\(\)/);
  assert.match(route, /allowHostedFallback: false/);
  console.log("improve-run: ok");
}
void main();
