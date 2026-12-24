/**
 * The plan page in a real browser with the app's stylesheet: the committed
 * Compute pieces are a wall of drawings, one opens with its drawing and the
 * box to change it on screen together, a part is named when pointed at, and a
 * comment redraws it in place with the change outlined and an Undo.
 *
 *   WALK_DIR=/some/dir npx tsx scripts/test/walkthrough-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { WalkthroughSchema, type WalkPath } from "../../src/lib/walkthrough/model";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;
const file = WalkthroughSchema.parse(
  JSON.parse(fs.readFileSync("docs/prd/compute-continuity/WALKTHROUGH.json", "utf8")),
);
// The file types no state (R955); the server lays it on from the evidence.
const WORKS = ["see-what-i-have", "add-my-computer", "see-what-slowed-me", "understand-a-word"];
const base = {
  ...file,
  paths: file.paths.map((p) => (WORKS.includes(p.id) ? { ...p, status: "live" as const } : p)),
};
const ok = (paths: WalkPath[], changed: Record<string, string[]>) => ({
  ok: true,
  walkthrough: {
    state: "ok",
    repoPath: "corner/shop",
    slug: "compute-continuity",
    slugs: ["compute-continuity"],
    walkthrough: { ...base, paths },
    changed,
    // One plan, two views (R955): the first piece's state came from its item's
    // evidence and the file said otherwise; two PRD items have no drawing.
    from: {
      [paths[0]!.id]: {
        from: "evidence",
        item: "R926",
        reason: "PR #1700 is merged and its commit is in the live build.",
        fileSays: "built-off",
        pictures: { phone: ["https://example.com/compute-390.png"], wide: [] },
      },
    },
    undrawn: [
      { id: "R950", title: "The analyzer watches live" },
      { id: "R951", title: "Alerts are clear and actionable" },
    ],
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

      // Nothing abandoned silently (R941): two things nobody touched, one parked.
      const leftThing = (ref: string, days: number, over: object = {}) => ({
        kind: "branch",
        ref,
        mark: `sha-${ref}`,
        title: `feat: ${ref}`,
        at: "2026-11-01T10:00:00Z",
        days,
        items: [],
        maybeMerged: false,
        state: "open",
        reason: null,
        ...over,
      });
      let parkedNow = false;
      let decided: unknown = null;
      await page.route("**/api/v1/projects/p1/left-behind", async (route) => {
        if (route.request().method() === "POST") {
          decided = route.request().postDataJSON();
          parkedNow = true;
          return route.fulfill({ contentType: "application/json", body: '{"ok":true}' });
        }
        const seat = leftThing("feat/a-seat-drives-a-granted-session", 34, { items: ["R7"] });
        const open = [
          leftThing("fix/legal-pages-truth", 76, { maybeMerged: true }),
          ...(parkedNow ? [] : [seat]),
        ];
        const parked = [
          leftThing("ci/bound-verification-runtime", 29, {
            state: "parked",
            reason: "After the release.",
          }),
          ...(parkedNow ? [{ ...seat, state: "parked", reason: "Waits for seats." }] : []),
        ];
        return route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            state: "ok",
            list: { open, parked, dropped: [], days: 14 },
          }),
        });
      });

      await stage.mount(page, "page", { startIn: "shop" });
      await page.waitForSelector("[data-walkthrough]");
      await page.waitForSelector('[data-left="ok"]');
      const left = page.locator('[data-left="ok"]');
      assert.match((await left.textContent()) ?? "", /2 things nobody has touched for 14 days/);
      // Oldest first, each with the three presses.
      const firstLeft = left.locator('[data-left-state="open"]').first();
      assert.match((await firstLeft.textContent()) ?? "", /76 days/);
      assert.match((await firstLeft.textContent()) ?? "", /It may be merged/);
      for (const name of ["Continue", "Park", "Drop"])
        assert.equal(await firstLeft.getByRole("button", { name, exact: true }).count(), 1, name);
      if (WALK_DIR) {
        await left.scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(WALK_DIR, `plan-left-${view.name}.png`) });
      }
      // Parking asks why, and will not park without a reason.
      const seatRow = left.locator('[data-left-thing="feat/a-seat-drives-a-granted-session"]');
      await seatRow.getByRole("button", { name: "Park", exact: true }).click();
      assert.equal(await seatRow.getByRole("button", { name: "Park it" }).isDisabled(), true);
      await seatRow.getByRole("textbox").fill("Waits for seats.");
      await seatRow.getByRole("button", { name: "Park it" }).click();
      await page.waitForFunction(() =>
        /1 thing nobody has touched/.test(document.body.textContent ?? ""),
      );
      assert.deepEqual(decided, {
        kind: "branch",
        ref: "feat/a-seat-drives-a-granted-session",
        mark: "sha-feat/a-seat-drives-a-granted-session",
        decision: "parked",
        reason: "Waits for seats.",
      });
      assert.match((await page.locator("[data-left-parked]").textContent()) ?? "", /Parked · 2/);
      await page.evaluate(() => window.scrollTo(0, 0));
      // Every count on the wall is counted from the pieces, never typed. A filter
      // that would show everything says nothing and is left out.
      const asks = base.paths.filter((p) => p.ask).length;
      const works = base.paths.filter((p) => p.status === "live").length;
      const tally = (await page.locator("[data-walk-tally]").textContent()) ?? "";
      assert.equal(tally.includes("Needs you"), asks > 0 && asks < base.paths.length, tally);
      assert.ok(tally.includes(`Works · ${works}`), tally);
      const notBuilt = base.paths.filter((p) => p.status === "proposal").length;
      assert.ok(tally.includes(`Not built · ${notBuilt}`), tally);
      assert.ok(tally.includes(`Built · ${base.paths.length - works - notBuilt}`), tally);
      assert.ok(tally.includes(`All · ${base.paths.length}`), tally);
      await page.getByRole("button", { name: /^Works ·/ }).click();
      assert.equal(await page.locator("[data-piece]").count(), works);
      await page.getByRole("button", { name: /^All ·/ }).click();
      assert.equal(await page.locator("[data-piece]").count(), base.paths.length);
      const noOverflow = async (what: string) => {
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        assert.ok(overflow <= 1, `${view.name}: ${what} is ${overflow}px wider than the screen`);
      };
      // Items of the PRD that nobody has drawn are counted and can be drawn.
      const undrawn = page.locator("[data-walk-undrawn]");
      assert.ok((await undrawn.textContent())?.includes("2 items in the PRD have no drawing"));
      await undrawn.locator("summary").click();
      assert.equal(await page.locator("[data-undrawn]").count(), 2);
      assert.equal(await page.locator("[data-undrawn] button").count(), 2);
      await noOverflow("the wall");
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({ path: path.join(WALK_DIR, `plan-wall-${view.name}.png`) });
      }

      // A proposal is offered for building; a piece that works is not.
      await page.locator('[data-piece="be-told-what-i-need"]').click();
      await page.waitForSelector('[data-walk-path="be-told-what-i-need"] [data-walk-build]');
      await noOverflow("a piece");
      if (WALK_DIR)
        await page.screenshot({ path: path.join(WALK_DIR, `plan-piece-${view.name}.png`) });
      await page.getByRole("button", { name: "All pieces" }).click();
      await page.locator(`[data-piece="${first.id}"]`).click();
      const one = page.locator(`[data-walk-path="${first.id}"]`);
      // Where the piece's state came from is said under its name, with what the file typed.
      const fromLine = (await one.locator('[data-walk-from="evidence"]').textContent()) ?? "";
      assert.match(fromLine, /From R926: PR #1700 is merged/);
      assert.match(fromLine, /The file says “Built, switched off”/);
      await one.waitFor();
      // Drawn beside built (R954): the picture for this width, and its absence said.
      assert.equal(await one.locator("[data-walk-built] img").count(), 1);
      await one.getByRole("button", { name: "Computer" }).click();
      assert.match(
        (await one.locator("[data-walk-built]").textContent()) ?? "",
        /No picture of the built page/,
      );
      await one.getByRole("button", { name: "Phone" }).click();
      // Nobody measured the numbers on this drawing: each says so (R953).
      assert.ok((await one.locator("[data-mock] [data-example]").count()) > 0);
      assert.equal(await one.locator("[data-walk-build]").count(), 0);
      assert.match((await one.locator("[data-mock]").textContent()) ?? "", /^Compute/);
      const spill = await page.evaluate(
        () =>
          [...document.querySelectorAll("[data-mock]")].filter(
            (m) => m.scrollWidth > m.clientWidth + 1,
          ).length,
      );
      assert.equal(spill, 0, `${view.name}: the drawing spills sideways`);
      // The box to change the drawing is on screen together with the drawing, without scrolling.
      const together = await page.evaluate(() => {
        const say = document.querySelector("[data-walk-say]")!.getBoundingClientRect();
        const frame = document.querySelector("[data-walk-frame]")!.getBoundingClientRect();
        return { say: say.bottom, frame: [frame.top, frame.bottom], h: innerHeight };
      });
      assert.ok(
        together.say <= together.h && together.frame[0] >= 0 && together.frame[1] <= together.say,
        `${view.name}: the drawing and its box are not on screen together ${JSON.stringify(together)}`,
      );
      // The computer view draws the other screen.
      await one.getByRole("button", { name: "Computer" }).click();
      assert.equal(await one.locator('[data-mock="wide"]').count(), 1);
      await one.getByRole("button", { name: "Phone" }).click();
      // Next and Previous walk the pieces.
      await one.getByRole("button", { name: "Next" }).click();
      await page.waitForSelector(`[data-walk-path="${base.paths[1]!.id}"]`);
      await page.getByRole("button", { name: "Previous" }).click();
      await one.waitFor();

      const say = one.locator("[data-walk-say] textarea");
      const send = one.locator("[data-walk-say]").getByRole("button", { name: /^Send/ });
      // Pointing at a part names it in words, and sends that part with the comment.
      await one.locator('[data-mock-part="2"]').click();
      assert.match(
        (await one.locator("[data-walk-picked]").textContent()) ?? "",
        /Changing the Machines \/ Inference \/ Speed tabs/,
      );
      await say.fill("Make this shorter");
      await send.click();
      await one.locator("[data-walk-undo]").waitFor();
      assert.deepEqual((posted as { target?: unknown }).target, { screen: "phone", block: 2 });
      await one.locator("[data-walk-undo]").click();
      await page.waitForFunction(() => !document.querySelector("[data-walk-undo]"));
      assert.equal(await one.locator("[data-walk-picked]").count(), 0);

      // A comment redraws the drawing in place: the changed part is outlined and named, and Undo puts it back.
      await say.fill("Call it Your machines");
      await send.click();
      await one.locator("[data-walk-undo]").waitFor();
      assert.deepEqual(posted, {
        slug: "compute-continuity",
        pathId: first.id,
        comment: "Call it Your machines",
      });
      assert.match((await one.locator("[data-mock]").textContent()) ?? "", /^Your machines/);
      assert.equal(await say.inputValue(), "");
      assert.match(
        (await one.locator("[data-walk-note]").textContent()) ?? "",
        /Changed the title “Your machines”\./,
      );
      assert.equal(await one.locator("[data-mock] [data-changed]").count(), 1);
      await page.waitForFunction(() => /1 change of yours/.test(document.body.textContent ?? ""));
      if (WALK_DIR)
        await page.screenshot({ path: path.join(WALK_DIR, `plan-changed-${view.name}.png`) });
      // "See before" shows the drawing as it was, and back.
      await one.getByRole("button", { name: "See before" }).click();
      assert.match((await one.locator("[data-mock]").textContent()) ?? "", /^Compute/);
      await one.getByRole("button", { name: "See now" }).click();
      assert.match((await one.locator("[data-mock]").textContent()) ?? "", /^Your machines/);
      await one.locator("[data-walk-undo]").click();
      await page.waitForFunction(() => !document.querySelector("[data-walk-undo]"));
      assert.match((await one.locator("[data-mock]").textContent()) ?? "", /^Compute/);
      // A question for the person starts their answer in the box.
      if (first.ask) {
        await one.getByRole("button", { name: "Answer it" }).click();
        assert.match(await say.inputValue(), /^About your question/);
      }

      // Someone who may only read sees the screens and no way to change them.
      await stage.mount(page, "page", { startIn: null });
      await page.waitForFunction(() => !document.querySelector("textarea"));
      assert.equal(await page.locator("[data-walk-build]").count(), 0);
      assert.equal(await page.locator("[data-mock-part]").count(), 0);

      // Inside a PRD item: the screen of the path that delivers it.
      await stage.mount(page, "item", { item: "R935" });
      await page.waitForSelector('[data-item-screen="R935"] [data-mock]');
      assert.match(
        (await page.locator('[data-item-screen="R935"]').textContent()) ?? "",
        /Your changes wait for a machine/,
      );
      // An item no path names says it has no drawing and where to have it drawn (R955).
      await stage.mount(page, "item", { item: "R1" });
      await page.waitForSelector('[data-item-screen="R1"][data-item-undrawn]');
      assert.equal(await page.locator('[data-item-screen="R1"] [data-mock]').count(), 0);
      assert.match(
        (await page.locator('[data-item-screen="R1"] a').getAttribute("href")) ?? "",
        /\/projects\/p1\/walkthrough$/,
      );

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
