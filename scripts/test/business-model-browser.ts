/**
 * The financial model in a real browser with the app's stylesheet (redesign
 * PRD 9.2 point 4, R16). A sample product with sample numbers.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R16 npx tsx scripts/test/business-model-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";
import { buildModel, checkModel, type ModelInputs } from "../../src/lib/business/model";

const inputs: ModelInputs = {
  asOf: "2026-12-01",
  fx: { usdChf: 0.8, eurChf: 0.9 },
  rules: { aiCapPct: 0.3, saleCostCeilingPct: 0.55, hostingShareUsers: 20 },
  fee: { pct: 0.03, fixed: 0.3, source: "sample", status: "assumption" },
  hostingCostId: "server",
  costs: [
    {
      id: "server",
      vendor: "Host",
      item: "Server",
      amount: 40,
      currency: "EUR",
      cycle: "monthly",
      status: "fact",
      source: "Invoice of 1 Dec (sample)",
    },
    {
      id: "ai",
      vendor: "Model maker",
      item: "AI plan",
      amount: 100,
      currency: "USD",
      cycle: "monthly",
      status: "fact",
      source: "Invoice (sample)",
    },
    {
      id: "insurance",
      vendor: "Not chosen",
      item: "Insurance",
      amount: null,
      currency: "CHF",
      cycle: "yearly",
      status: "unknown",
      source: "Not asked yet",
    },
  ],
  plans: [
    { id: "solo", name: "Solo", price: 20, periodDays: 30, ai: true, status: "fact" },
    { id: "own_key", name: "Own key", price: 10, periodDays: 30, ai: false, status: "assumption" },
  ],
};
const model = buildModel(inputs);
const checks = checkModel(inputs, model);
const failing = [
  ...checks,
  { ok: false, message: "solo: no sale loses money (all-in 21 under the price 20)" },
];
const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stage = await openStage({
    label: "business-model",
    entry: `import{FinancialModel}from'./src/components/business/FinancialModel';
            window.stage={model:(p)=><div className="mx-auto max-w-3xl p-4"><FinancialModel {...p}/></div>};`,
    routes: {},
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "1280-dark", width: 1280, height: 900, theme: "dark" },
    ];
    for (const view of views) {
      const page = await stage.page(view);
      await stage.mount(page, "model", {
        model,
        checks,
        downloads: { ledger: "/l.csv", plans: "/p.csv" },
      });
      await page.locator(".ui-fin-table").first().waitFor();
      const text = (await page.locator("#app").innerText()).replace(/\s+/g, " ");
      assert.match(text, /All \d+ checks pass: no plan is sold at a loss/);
      // The burn, and what was left out of it, said beside it.
      assert.match(text, /CHF 116\.00 a month in known costs\./);
      assert.match(text, /Not in that total, because the amount is not known: Insurance\./);
      // Every cost line: its amount or "unknown", its status, its source.
      assert.match(text, /Server Host CHF 36\.00 Fact Invoice of 1 Dec \(sample\)/);
      assert.match(text, /Insurance Not chosen unknown Unknown Not asked yet/);
      assert.doesNotMatch(text, /Insurance Not chosen CHF 0/);
      // A plan: price, fee, AI at cap, server share, all-in, what is left, break-even.
      assert.match(
        text,
        /Solo Fact CHF 20\.00 CHF 0\.90 CHF 6\.00 CHF 1\.80 CHF 8\.70 43\.5% CHF 13\.10 9 sales/,
      );
      // The what-if answers on the page.
      await page.getByLabel("Solo").fill("4");
      await page.getByLabel("Cash in CHF (optional)").fill("1000");
      const result = (await page.locator(".ui-fin-result").innerText()).replace(/\s+/g, " ");
      assert.match(result, /Customers 4 Revenue a month CHF 80\.00/);
      assert.match(result, /Short each month CHF 63\.60 Runway 15\.7 months/);
      await page.getByLabel("Cash in CHF (optional)").fill("");
      assert.match(
        await page.locator(".ui-fin-result").innerText(),
        /Not shown: no cash was given/,
      );
      if (view.width < 768) {
        // On a phone nothing is behind a sideways scroll: every figure of a
        // row is on the screen with its label, the source too.
        const hidden = await page.locator(".ui-fin-table td").evaluateAll(
          (cells) =>
            cells.filter((c) => {
              const r = c.getBoundingClientRect();
              return r.right > window.innerWidth + 1 || r.left < -1;
            }).length,
        );
        assert.equal(hidden, 0, `${view.name}: no figure is off the side of the screen`);
        assert.equal(
          await page
            .locator(".ui-fin-scroll")
            .evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length),
          0,
          `${view.name}: no table scrolls sideways`,
        );
      }
      // The page itself never scrolls sideways.
      assert.equal(
        await page.evaluate(
          "document.documentElement.scrollWidth > document.documentElement.clientWidth",
        ),
        false,
        `${view.name}: no sideways scroll`,
      );
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({
          path: path.join(WALK_DIR, `model-${view.name}.png`),
          fullPage: true,
        });
      }
      // A failing check is named, in red, at the top.
      await stage.mount(page, "model", { model, checks: failing });
      await page.getByRole("alert").waitFor();
      assert.match(
        (await page.locator("#app").innerText()).replace(/\s+/g, " "),
        new RegExp(`1 of ${failing.length} checks fail\\. solo: no sale loses money`),
      );
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("business-model-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
