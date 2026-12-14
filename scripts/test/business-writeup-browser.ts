/**
 * The business model write-up in a real browser with the app's stylesheet
 * (redesign PRD 9.2 point 2). Loki's own, with nothing on the server.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R16 npx tsx scripts/test/business-writeup-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";
import { lokiWriteup } from "../../src/lib/admin/business-writeup";
import { deckFigures } from "../../src/lib/admin/deck-figures";

const finance = { state: "not-set" } as const;
const sections = lokiWriteup({
  figures: deckFigures({
    metrics: {
      users: { active_30d: 7, signups: 2 },
      revenue: { customers_by_plan: {}, mrr_gross: null },
    } as never,
    finance,
  }),
  finance,
  paymentsOpen: false,
});
const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stage = await openStage({
    label: "business-writeup",
    entry: `import{Writeup}from'./src/components/business/Writeup';
            window.stage={writeup:(p)=><div className="mx-auto max-w-3xl p-4"><Writeup {...p}/></div>};`,
    routes: {},
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "1280-dark", width: 1280, height: 900, theme: "dark" },
    ];
    for (const view of views) {
      const page = await stage.page(view);
      await stage.mount(page, "writeup", { sections });
      await page.locator(".ui-writeup-toc").waitFor();
      // The table of contents names the five sections and leads to each.
      const toc = await page.locator(".ui-writeup-toc a").allInnerTexts();
      assert.deepEqual(toc, [
        "What we charge for",
        "How we charge",
        "What it costs us",
        "Is it sustainable",
        "Who buys",
      ]);
      for (const link of await page.locator(".ui-writeup-toc a").all()) {
        const target = (await link.getAttribute("href"))!;
        assert.equal(await page.locator(target).count(), 1, `${target} is on the page`);
        if (view.width < 768)
          assert.ok(((await link.boundingBox())?.height ?? 0) >= 44, "a finger high");
      }
      for (const link of await page.locator(".ui-biz-source-link").all())
        assert.ok(
          ((await link.boundingBox())?.height ?? 0) >= 44,
          "a source that is a link is a finger high",
        );
      const text = (await page.locator("#app").innerText()).replace(/\s+/g, " ");
      assert.match(text, /Personal CHF \d+ a month The Pricing page/);
      assert.match(text, /Paying is switched off on this server/);
      assert.match(
        text,
        /Known costs a month Not recorded The financial model's inputs are not on this server\./,
      );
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
          path: path.join(WALK_DIR, `writeup-${view.name}.png`),
          fullPage: true,
        });
      }
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("business-writeup-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
