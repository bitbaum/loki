/**
 * The top of the Business page in a real browser with the app's stylesheet
 * (redesign PRD 9.2, item R16), and that only the owner's account can open
 * the page at all.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R16 npx tsx scripts/test/business-overview-browser.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildExport } from "../../src/lib/admin-metrics/export";
import { businessFigures, nowCards } from "../../src/lib/admin/overview";
import { openStage, smallTapTargets, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;

// Only the owner: the page answers "not found" to everyone else, before it
// reads anything (PRD 9.2: "a non-owner gets 404 on /admin").
{
  const page = readFileSync(
    path.join(__dirname, "../../src/app/(app)/admin/[[...screen]]/page.tsx"),
    "utf8",
  );
  const gate = page.indexOf("if (!lokiBusiness.mayOpen(viewer)) notFound();");
  assert.match(
    readFileSync(path.join(__dirname, "../../src/lib/admin/adapter.ts"), "utf8"),
    /mayOpen: \(viewer\) => isOperatorUser\(viewer\)/,
    "and that gate is the operator check",
  );
  assert.ok(gate > 0, "the page refuses anyone who is not the operator");
  for (const read of [
    "lokiBusiness.finance(",
    "lokiBusiness.waitlist(",
    "<RevenueCard",
    "<PlansCard",
  ]) {
    assert.ok(page.indexOf(read) > gate, `${read} comes after the gate`);
  }
  assert.doesNotMatch(page, /process\.env\.[A-Z_]+\s*\}/, "no value of the environment is drawn");
}

// The facts the stage is given go through the real rules.
const metrics = buildExport({
  now: new Date("2026-12-11T00:00:00Z"),
  from: new Date("2026-11-11T00:00:00Z"),
  to: new Date("2026-12-11T00:00:00Z"),
  active: { d1: 2, d7: 5, d30: 9 },
  signups: 4,
  signupsPaying: 0,
  customersByPlan: {},
  mrrGross: null,
  currency: "CHF",
  callsByProvider: null,
});
const props = {
  cards: nowCards({
    metrics,
    signupsOpen: false,
    waitlist: { waiting: 7, confirmed: 5 },
    finance: { state: "not-set" },
  }),
  figures: businessFigures(metrics),
};

async function main() {
  const stage = await openStage({
    label: "business-overview",
    entry: `import{BusinessOverview}from'./src/components/admin/BusinessOverview';
            window.stage={overview:(p)=><BusinessOverview cards={p.cards} figures={p.figures}/>};`,
  });
  if (!stage) return;
  try {
    for (const view of [
      { name: "390-dark", width: 390, height: 844, theme: "dark" as const },
      { name: "390-light", width: 390, height: 844, theme: "light" as const },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" as const },
    ]) {
      const page = await stage.page(view);
      await stage.mount(page, "overview", props);
      await page.getByRole("heading", { name: "Now" }).waitFor();
      const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
      // The cards: a fact, why, a status, at most one next step each.
      assert.match(
        text,
        /Decide Sign-ups are paused Nobody new can make an account\. 5 people have confirmed/,
      );
      assert.match(text, /Watch No account pays yet/);
      assert.equal(await page.locator(".ui-biz-card").count(), props.cards.length);
      for (const card of await page.locator(".ui-biz-card").all()) {
        assert.ok((await card.getByRole("link").count()) <= 1, "one next step at most");
      }
      // The figures: a reading, or the words for none; each with its source.
      assert.match(text, /Active in 30 days 9 Accounts that sent a prompt/);
      assert.match(text, /Paying accounts 0 Accounts with a settled pass in force/);
      assert.match(text, /Monthly revenue Not live yet The monthly price/);
      assert.equal(await page.locator(".ui-biz-source").count(), props.figures.length);
      assert.deepEqual(await smallTapTargets(page, ".ui-biz-card a"), []);
      assert.ok(
        (await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )) <= 0,
        `${view.name}: no sideways scroll`,
      );
      assert.deepEqual(stageErrors(page), []);
      if (WALK_DIR)
        await page.screenshot({
          path: path.join(WALK_DIR, `business-${view.name}.png`),
          fullPage: true,
        });
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("business-overview-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
