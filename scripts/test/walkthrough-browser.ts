/**
 * The walkthrough page in a real browser with the app's stylesheet: the
 * committed Compute walkthrough is drawn, fits a phone, and a comment redraws
 * the screen in place with an Undo that puts it back.
 *
 *   WALK_DIR=/some/dir npx tsx scripts/test/walkthrough-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WalkthroughSchema, type WalkPath } from "../../src/lib/walkthrough/model";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;
const base = WalkthroughSchema.parse(
  JSON.parse(fs.readFileSync("docs/prd/compute-continuity/WALKTHROUGH.json", "utf8")),
);
const ok = (paths: WalkPath[], changed: Record<string, string[]>) => ({
  ok: true,
  walkthrough: {
    state: "ok",
    repoPath: "corner/shop",
    slug: "compute-continuity",
    slugs: ["compute-continuity"],
    walkthrough: { ...base, paths },
    changed,
  },
});

async function main() {
  const stage = await openStage({
    label: "walkthrough",
    entry: `import{WalkthroughView}from'./src/components/walkthrough/WalkthroughView';
            import{ItemScreen}from'./src/components/walkthrough/ItemScreen';
            import{ItemChange}from'./src/components/prd/ItemChange';
            window.stage={
              change:(p)=><ItemChange projectId="p1" slug="compute-continuity" item="R935" yourChanges={p.yours} onChanged={()=>{document.body.dataset.reloaded="1"}}/>,
              item:(p)=><ItemScreen projectId="p1" slug="compute-continuity" item={p.item}/>,
              page:(p)=><WalkthroughView projectId="p1" projectName="shop" startIn={p.startIn}/>};`,
    routes: {},
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "1280-light", width: 1280, height: 800, theme: "light" },
    ];
    for (const view of views) {
      const page = await stage.page(view);
      const first = base.paths[0]!;
      const revised: WalkPath = {
        ...first,
        phone: {
          blocks: [{ kind: "title", text: "Your machines" }, ...first.phone.blocks.slice(1)],
        },
      };
      let kept = false;
      let posted: unknown = null;
      let empty = false;
      await page.route("**/api/v1/projects/p1/walkthrough*", async (route) => {
        const method = route.request().method();
        const json = (body: unknown) =>
          route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
        if (method === "POST") {
          posted = route.request().postDataJSON();
          kept = true;
          return json({ ok: true, path: revised, changed: ["the phone screen"], kept: true });
        }
        if (method === "DELETE") kept = false;
        if (empty)
          return json({
            ok: true,
            walkthrough: {
              state: "none",
              repoPath: "corner/shop",
              slug: "shop-prd",
              slugs: ["shop-prd"],
            },
          });
        return json(
          kept
            ? ok([revised, ...base.paths.slice(1)], { [first.id]: ["Call it Your machines"] })
            : ok(base.paths, {}),
        );
      });

      await stage.mount(page, "page", { startIn: "shop" });
      await page.waitForSelector("[data-walkthrough]");
      assert.equal(await page.locator("[data-walk-path]").count(), base.paths.length);
      assert.match(
        (await page.locator("[data-walk-tally]").textContent()) ?? "",
        /4 of 14 work today · 1 built and switched off · 9 not built/,
      );
      // Nothing is wider than the screen.
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.ok(overflow <= 1, `${view.name}: the page is ${overflow}px wider than the screen`);
      // Every mock-up's text stays inside its frame.
      const spill = await page.evaluate(
        () =>
          [...document.querySelectorAll("[data-mock]")].filter(
            (m) => m.scrollWidth > m.clientWidth + 1,
          ).length,
      );
      assert.equal(spill, 0, `${view.name}: ${spill} mock-up(s) spill sideways`);

      const one = page.locator(`[data-walk-path="${first.id}"]`);
      assert.match((await one.locator("[data-mock]").textContent()) ?? "", /^Compute/);
      // A live path is not offered for building; a proposal is.
      assert.equal(await one.locator("[data-walk-build]").count(), 0);
      assert.equal(
        await page.locator('[data-walk-path="be-told-what-i-need"] [data-walk-build]').count(),
        1,
      );
      // The computer view draws the other screen.
      await one.getByRole("button", { name: "Computer" }).click();
      assert.equal(await one.locator('[data-mock="wide"]').count(), 1);
      await one.getByRole("button", { name: "Phone" }).click();

      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({
          path: path.join(WALK_DIR, `walkthrough-${view.name}.png`),
          fullPage: false,
        });
        await page
          .locator('[data-walk-path="be-told-what-i-need"]')
          .screenshot({ path: path.join(WALK_DIR, `walkthrough-path-${view.name}.png`) });
      }

      // Pointing at one part sends that part with the comment; pressing it again lets go.
      await one.locator('[data-mock-part="1"]').click();
      assert.match(
        (await one.locator("label").first().textContent()) ?? "",
        /Change part 2 of the phone screen/,
      );
      await one.locator("textarea").fill("Make this shorter");
      await one.getByRole("button", { name: "Change it" }).click();
      await one.locator("[data-walk-undo]").waitFor();
      assert.deepEqual((posted as { target?: unknown }).target, { screen: "phone", block: 1 });
      await one.locator("[data-walk-undo]").click();
      await page.waitForFunction(
        (id) => !document.querySelector(`[data-walk-path="${id}"] [data-walk-undo]`),
        first.id,
      );
      assert.equal(await one.locator('[aria-pressed="true"][data-mock-part]').count(), 0);

      // A comment redraws the screen in place, and can be undone.
      assert.equal(await one.locator("[data-walk-undo]").count(), 0);
      await one.locator("textarea").fill("Call it Your machines");
      await one.getByRole("button", { name: "Change it" }).click();
      await one.locator("[data-walk-undo]").waitFor();
      assert.deepEqual(posted, {
        slug: "compute-continuity",
        pathId: first.id,
        comment: "Call it Your machines",
      });
      assert.match((await one.locator("[data-mock]").textContent()) ?? "", /^Your machines/);
      assert.equal(await one.locator("textarea").inputValue(), "");
      assert.match((await one.textContent()) ?? "", /1 change of yours/);
      if (WALK_DIR)
        await one.screenshot({ path: path.join(WALK_DIR, `walkthrough-changed-${view.name}.png`) });
      await one.locator("[data-walk-undo]").click();
      await page.waitForFunction(
        (id) => !document.querySelector(`[data-walk-path="${id}"] [data-walk-undo]`),
        first.id,
      );
      assert.match((await one.locator("[data-mock]").textContent()) ?? "", /^Compute/);

      // Someone who may only read sees the screens and no way to change them.
      await stage.mount(page, "page", { startIn: null });
      await page.waitForFunction(() => !document.querySelector("textarea"));
      assert.equal(await page.locator("[data-walk-build]").count(), 0);

      // Inside a PRD item: the screen of the path that delivers it, and nothing for an item no path names.
      await stage.mount(page, "item", { item: "R935" });
      await page.waitForSelector('[data-item-screen="R935"] [data-mock]');
      assert.match(
        (await page.locator('[data-item-screen="R935"]').textContent()) ?? "",
        /Your changes wait for a machine/,
      );
      await stage.mount(page, "item", { item: "R1" });
      await page.waitForFunction(() => !document.querySelector("[data-item-screen]"));

      // A PRD item is reworded by a comment: the words are sent, the PRD is reloaded, Undo is offered after.
      let itemPosted: unknown = null;
      await page.route("**/api/v1/projects/p1/prd/item", (route) => {
        itemPosted = route.request().postDataJSON();
        return route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({ ok: true, title: "t", body: "b", kept: true }),
        });
      });
      await stage.mount(page, "change", { yours: [] });
      await page.waitForSelector('[data-item-change="R935"]');
      assert.equal(await page.locator("[data-item-undo]").count(), 0);
      await page.locator('[data-item-change="R935"] textarea').fill("Say it in one sentence");
      await page.getByRole("button", { name: "Change it" }).click();
      await page.waitForFunction(() => document.body.dataset.reloaded === "1");
      assert.deepEqual(itemPosted, {
        slug: "compute-continuity",
        item: "R935",
        comment: "Say it in one sentence",
      });
      await stage.mount(page, "change", { yours: ["Say it in one sentence"] });
      await page.locator("[data-item-undo]").waitFor();

      // No walkthrough yet: one button to have it drawn.
      empty = true;
      const fresh = await stage.page(view);
      await fresh.route("**/api/v1/projects/p1/walkthrough*", (route) =>
        route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            walkthrough: {
              state: "none",
              repoPath: "corner/shop",
              slug: "shop-prd",
              slugs: ["shop-prd"],
            },
          }),
        }),
      );
      await stage.mount(fresh, "page", { startIn: "shop" });
      await fresh.waitForSelector('[data-walk-empty="none"]');
      assert.equal(await fresh.getByRole("button", { name: "Draw the walkthrough" }).count(), 1);
      if (WALK_DIR)
        await fresh.screenshot({ path: path.join(WALK_DIR, `walkthrough-none-${view.name}.png`) });
      assert.deepEqual(stageErrors(page), []);
      await fresh.close();
      await page.close();
    }
    console.log("walkthrough-browser: ok");
  } finally {
    await stage.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
