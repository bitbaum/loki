/**
 * Creating and changing a PRD from the PRD tab, in a real browser with the
 * app's stylesheet (redesign PRD 9A.2; items R5.4, R5.7): the empty tab's
 * button, the form, and what is sent to the project's session.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R5.4 npx tsx scripts/test/prd-compose-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";
import { PRD_WORDS_MAX } from "../../src/lib/prd/create";

const WALK_DIR = process.env.WALK_DIR;
const shot = async (page: Page, name: string) => {
  if (!WALK_DIR) return;
  fs.mkdirSync(WALK_DIR, { recursive: true });
  // A button that just became usable is still fading in: a picture taken at
  // once shows it half grey, which reads as disabled.
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(WALK_DIR, name) });
};

async function main() {
  const stage = await openStage({
    label: "prd-compose",
    entry: `import{PrdTab}from'./src/components/prd/PrdTab';
            import{PrdCompose}from'./src/components/prd/PrdCompose';
            window.stage={tab:(p)=><PrdTab projectId={p.id} startIn={p.startIn}/>,
              change:(p)=><PrdCompose mode={p.mode} tab="corner-shop" batchBranch="next" onClose={()=>{}}/>};`,
    routes: {
      "/api/v1/projects/none/prd": { ok: true, prd: { state: "no-prd", batchBranch: "next" } },
      "/api/control/tab-inject": {
        ok: true,
        mode: "queued",
        openUrl: "/terminal?source=cloud&tab=corner-shop",
      },
    },
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" },
    ];
    for (const view of views) {
      // ── Someone who may not start work is offered nothing ──────────────────
      {
        const page = await stage.page(view);
        await stage.mount(page, "tab", { id: "none", startIn: null });
        await page.getByText("No PRD yet").waitFor();
        assert.equal(await page.getByRole("button", { name: "Create a PRD" }).count(), 0);
        await page.close();
      }
      // ── Create ────────────────────────────────────────────────────────────
      const page = await stage.page(view);
      const sent: string[] = [];
      page.on("request", (r) => {
        if (r.url().endsWith("/api/control/tab-inject")) sent.push(r.postData() ?? "");
      });
      await stage.mount(page, "tab", { id: "none", startIn: "corner-shop" });
      await page.getByRole("button", { name: "Create a PRD" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      const start = dialog.getByRole("button", { name: "Start writing it" });
      assert.equal(await start.isDisabled(), true, "nothing to send yet");
      await dialog.getByLabel("What the PRD is for").fill("A checkout that takes one tap");
      assert.equal(await start.isDisabled(), true, "a title alone is not the person's words");
      const words = "People should pay in one tap.\nNo account. It must work on a phone.";
      await dialog.getByLabel("In your own words").fill(words);
      assert.equal(await start.isDisabled(), false);
      // What it means is said before the button: a draft, nothing merged, nothing built.
      assert.match(
        (await dialog.innerText()).replace(/\s+/g, " "),
        /Your words go into the PRD as you wrote them, with the time\. .*It arrives as a draft pull request into next; nothing is merged, and nothing is built\./,
      );
      // The field takes no more than is sent whole.
      assert.equal(
        await dialog.getByLabel("In your own words").getAttribute("maxlength"),
        String(PRD_WORDS_MAX),
      );
      if (view.width < 768)
        for (const control of await dialog.locator("button, input").all()) {
          const box = await control.boundingBox();
          assert.ok(
            box && box.height >= 44,
            `${view.name}: a control in the form is under 44 px high`,
          );
        }
      assert.equal(
        await page.evaluate(
          "document.documentElement.scrollWidth > document.documentElement.clientWidth",
        ),
        false,
        `${view.name}: no sideways scroll`,
      );
      await shot(page, `create-${view.name}.png`);
      await start.click();
      await dialog.getByText("A session is writing the PRD.").waitFor();
      assert.equal(
        await dialog.getByRole("link", { name: "Watch it in the Terminal" }).getAttribute("href"),
        "/terminal?source=cloud&tab=corner-shop",
      );
      const body = JSON.parse(sent[0]!) as {
        tab: string;
        prompt: string;
        title: string;
        prd?: unknown;
      };
      assert.equal(body.tab, "corner-shop");
      assert.equal(body.title, "PRD: A checkout that takes one tap");
      assert.equal(
        body.prd,
        undefined,
        "writing a PRD is not the build of an item: the watchdog does not resume it",
      );
      assert.ok(
        body.prompt.includes(
          "> People should pay in one tap.\n> No account. It must work on a phone.",
        ),
      );
      assert.match(body.prompt, /Save it as docs\/prd\/a-checkout-that-takes-one-tap\/PRD\.md/);
      assert.ok(body.prompt.length <= 4000);
      await shot(page, `create-sent-${view.name}.png`);
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();

      // ── Change, from the section being read ───────────────────────────────
      const change = await stage.page(view);
      const changed: string[] = [];
      change.on("request", (r) => {
        if (r.url().endsWith("/api/control/tab-inject")) changed.push(r.postData() ?? "");
      });
      await stage.mount(change, "change", {
        mode: { kind: "change", slug: "corner-shop", version: "1.2", section: "12. Decisions" },
      });
      const sheet = change.getByRole("dialog");
      await sheet.waitFor();
      assert.match(
        (await sheet.innerText()).replace(/\s+/g, " "),
        /Change the PRD In or around: 12\. Decisions/,
      );
      assert.equal(
        await sheet.getByLabel("What the PRD is for").count(),
        0,
        "a change needs no title",
      );
      await sheet
        .getByLabel("What should change, in your own words")
        .fill("Cash only until spring.");
      await shot(change, `change-${view.name}.png`);
      await sheet.getByRole("button", { name: "Start the change" }).click();
      await sheet.getByText("A session is making the change.").waitFor();
      const sentChange = JSON.parse(changed[0]!) as { prompt: string; title: string };
      assert.equal(sentChange.title, "PRD change: corner-shop");
      assert.match(
        sentChange.prompt,
        /^Change the PRD "corner-shop" \(now version 1\.2\), in or around its section "12\. Decisions"\./,
      );
      assert.ok(sentChange.prompt.includes("> Cash only until spring."));
      assert.deepEqual(stageErrors(change), [], `${view.name}: no errors on the page`);
      await change.close();
    }
  } finally {
    await stage.close();
  }
  console.log("prd-compose-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
