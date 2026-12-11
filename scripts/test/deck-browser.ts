/**
 * A presentation in a real browser with the app's stylesheet (redesign PRD
 * 9.2 point 5, sheets n-share-deck-*): Loki's investors deck, with figures
 * as they are when nothing is on the server and when the model is.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R16 npx tsx scripts/test/deck-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";
import { presentation } from "../../src/config/presentations";
import { resolveDeck } from "../../src/lib/business/deck";
import { deckFigures } from "../../src/lib/admin/deck-figures";

const figures = deckFigures({
  metrics: {
    users: { active_30d: 7, signups: 2 },
    revenue: { customers_by_plan: {}, mrr_gross: null },
  } as never,
  finance: { state: "not-set" },
});
const deck = resolveDeck(presentation("investors")!, figures);
const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stage = await openStage({
    label: "deck",
    entry: `import{Deck}from'./src/components/business/Deck';
            window.stage={deck:(p)=><Deck {...p}/>};`,
    routes: {},
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" },
    ];
    for (const view of views) {
      const page = await stage.page(view);
      await stage.mount(page, "deck", {
        deck,
        product: "Loki",
        notice: "Private, for Anna Keller. Please don't forward.",
        contactHref: "mailto:founder@example.com",
      });
      const slide = page.locator(".ui-deck-slide");
      await slide.waitFor();
      const text = () =>
        page
          .locator(".ui-deck")
          .innerText()
          .then((t) => t.replace(/\s+/g, " "));
      // The opening slide: whose view it is, where one is, the mission, Next.
      assert.match(
        await text(),
        /^Loki 1 of 9 Private, for Anna Keller\. Please don't forward\. Every number in this deck names its source\./,
      );
      assert.match(
        await text(),
        /LOKI · FOR INVESTORS Make everything you can imagine, with someone on your side\./i,
      );
      assert.equal(await page.locator(".ui-deck-slide-cover").count(), 1);
      assert.equal(
        await page.getByRole("button", { name: "Back", exact: true }).count(),
        0,
        "no Back on the first slide",
      );
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({ path: path.join(WALK_DIR, `deck-cover-${view.name}.png`) });
      }
      // Next turns the slide; the right arrow does too; the dots jump.
      await page.getByRole("button", { name: "Next" }).click();
      assert.match(await text(), /^Loki 2 of 9/);
      await page.keyboard.press("ArrowRight");
      assert.match(await text(), /^Loki 3 of 9/);
      await page.keyboard.press("ArrowLeft");
      assert.match(await text(), /^Loki 2 of 9/);
      // Prices: from Pricing, with the link to it.
      await page.getByRole("button", { name: /^Slide 6:/ }).click();
      assert.match(await text(), /Personal CHF \d+ a month The Pricing page/);
      assert.equal(
        await slide.getByRole("link", { name: "The Pricing page" }).first().getAttribute("href"),
        "/pricing",
      );
      // Where it stands: a figure with no reading says so, and is never zero.
      await page.getByRole("button", { name: /^Slide 7:/ }).click();
      assert.match(await text(), /Active in 30 days 7 /);
      assert.match(await text(), /Monthly revenue Not recorded /);
      // The model's figures when its inputs are not on the server.
      await page.getByRole("button", { name: /^Slide 8:/ }).click();
      assert.match(
        await text(),
        /Known costs a month Not recorded The financial model's inputs are not on this server\./,
      );
      if (WALK_DIR)
        await page.screenshot({
          path: path.join(WALK_DIR, `deck-figures-${view.name}.png`),
          fullPage: true,
        });
      // The last slide ends the deck: back to the start, and the founder.
      await page.getByRole("button", { name: /^Slide 9:/ }).click();
      assert.equal(await page.getByRole("button", { name: "Next" }).count(), 0);
      await page.getByRole("button", { name: "Back to the start" }).waitFor();
      assert.equal(
        await page.getByRole("link", { name: "Contact the founder" }).getAttribute("href"),
        "mailto:founder@example.com",
      );
      // Every slide fits: nothing off the side, and on a phone every control is a finger high.
      for (let i = 1; i <= 9; i++) {
        await page.getByRole("button", { name: new RegExp(`^Slide ${i}:`) }).click();
        assert.equal(
          await page.evaluate(
            "document.documentElement.scrollWidth > document.documentElement.clientWidth",
          ),
          false,
          `${view.name}: slide ${i} does not scroll sideways`,
        );
      }
      if (view.width < 768)
        for (const control of await page.locator(".ui-deck button, .ui-deck a").all()) {
          const box = await control.boundingBox();
          assert.ok(box && box.height >= 44, `${view.name}: a control is under 44 px high`);
        }
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("deck-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
