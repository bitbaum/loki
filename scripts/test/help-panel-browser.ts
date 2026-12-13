/**
 * Help and report a problem, in a real browser with the app's stylesheet
 * (redesign PRD 6.2, sheets u-help-*).
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R7 npx tsx scripts/test/help-panel-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stage = await openStage({
    label: "help-panel",
    entry: `import{HelpPanel}from'./src/components/shell/HelpPanel';
            window.stage={help:()=><HelpPanel onClose={()=>{window.closed=true}} onReport={()=>{window.reported=true}}/>};`,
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
      await stage.mount(page, "help");
      const sheet = page.getByRole("dialog");
      await sheet.waitFor();
      const text = (await sheet.innerText()).replace(/\s+/g, " ");
      assert.match(text, /^Help Help and report a problem/);
      // The sheet's three guides first, with its words.
      const guides = await sheet.locator(".ui-help-guide").allInnerTexts();
      assert.deepEqual(
        guides.slice(0, 3).map((g) => g.replace(/\s+/g, " ")),
        [
          "Quickstart From a new account to a site",
          "Install Loki Desktop Linux, Windows, Apple Silicon",
          "Feedback widget A feedback button on your site",
        ],
        view.name,
      );
      assert.equal(
        await sheet.locator(".ui-help-guide").first().getAttribute("href"),
        "/docs/quickstart",
      );
      // Everything a finger presses is a finger high (on the widths a finger is used).
      const pressed =
        view.width < 768 ? ".ui-help-guide, .ui-help-search, button" : ".ui-help-nothing";
      for (const target of await sheet.locator(pressed).all()) {
        const box = await target.boundingBox();
        assert.ok(
          box && box.height >= 44,
          `${view.name}: ${await target.innerText()} is 44 px high`,
        );
      }
      // The button stays inside its card (it stuck out to the right at first).
      const card = await sheet.locator(".ui-help-report").boundingBox();
      const button = await sheet.getByRole("button", { name: "Report a problem" }).boundingBox();
      assert.ok(
        card && button && button.x >= card.x && button.x + button.width <= card.x + card.width,
        `${view.name}: the report button is inside its card`,
      );
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({ path: path.join(WALK_DIR, `help-${view.name}.png`) });
      }
      // The search narrows the guides, and says so when none matches.
      await sheet.getByRole("searchbox", { name: "Search the docs" }).fill("desktop");
      assert.equal(await sheet.locator(".ui-help-guide").count(), 1);
      await sheet.getByRole("searchbox", { name: "Search the docs" }).fill("pricing");
      await sheet.getByText(/No guide says that\. All 5 are on the/).waitFor();
      await sheet.getByRole("searchbox", { name: "Search the docs" }).fill("");
      assert.equal(await sheet.locator(".ui-help-guide").count(), 5);
      // Report a problem hands over to the one feedback sheet.
      await sheet.getByRole("button", { name: "Report a problem" }).click();
      assert.equal(await page.evaluate("window.reported === true"), true);
      assert.equal(
        await page.evaluate(
          "document.documentElement.scrollWidth > document.documentElement.clientWidth",
        ),
        false,
        `${view.name}: no sideways scroll`,
      );
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("help-panel-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
