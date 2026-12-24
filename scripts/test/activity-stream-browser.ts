/**
 * Activity's "What happened" in a real browser with the app's stylesheet
 * (redesign PRD 6.6, item R13): every line names its AI tool and its machine,
 * repeats are one line with a count, and the list can be narrowed to one AI
 * tool or one machine. Fixture data.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R13 npx tsx scripts/test/activity-stream-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";
import { buildActivityEvents, type RunSource } from "../../src/lib/activity-events";

const now = Date.now();
const H = 3_600_000;
const run = (over: Partial<RunSource> & { id: string }, hoursAgo: number): RunSource => ({
  projectKey: "loki",
  adapter: "claude",
  intent: "custom",
  state: "done",
  outcome: "success",
  summary: null,
  payload: null,
  startedAt: new Date(now - hoursAgo * H),
  finishedAt: new Date(now - hoursAgo * H + 600_000),
  ...over,
});
const laptop = { ranOn: { channel: "local", hostname: "g-latitudee7470" } };
const cloud = { ranOn: { channel: "cloud", hostname: "bitbaum" } };
const failed = { state: "error", outcome: "timeout" } as const;
const events = buildActivityEvents({
  prompts: [],
  nowMs: now,
  runs: [
    run({ id: "a", payload: laptop }, 1),
    run({ id: "b", projectKey: "corner-shop", adapter: "codex", payload: cloud }, 2),
    // Three failures of one project with one cause, in a row: one line, ×3.
    run({ id: "c1", projectKey: "botsmann", payload: cloud, ...failed }, 3),
    run({ id: "c2", projectKey: "botsmann", payload: cloud, ...failed }, 3.2),
    run({ id: "c3", projectKey: "botsmann", payload: cloud, ...failed }, 3.4),
    // From before the machine was recorded.
    run({ id: "d", projectKey: "heidi", adapter: "codex" }, 5),
  ],
});
const names = {
  loki: { title: "Loki", id: "p1" },
  "corner-shop": { title: "Corner shop", id: "p2" },
  botsmann: { title: "Botsmann", id: "p3" },
  heidi: { title: "Heidi", id: "p4" },
};
const machines = { cloud: "Loki Cloud", local: "g-latitudee7470" };
const props = { events, filter: "all", digestWindow: "day", projectKey: null, names, machines };
const WALK_DIR = process.env.WALK_DIR;

/** Phone draws list rows; a computer draws the table. Read whichever is on screen. */
async function visibleLines(page: import("playwright").Page) {
  const table = page.locator(".ui-atable-row");
  if ((await table.count()) > 0 && (await table.first().isVisible())) {
    const rows = (await table.allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
    const titles = await page.locator(".ui-atable-project").allInnerTexts();
    return { rows, titles };
  }
  await page.locator(".ui-listrow").first().waitFor();
  const rows = (await page.locator(".ui-listrow").allInnerTexts()).map((t) =>
    t.replace(/\s+/g, " "),
  );
  const titles = await page.locator(".ui-listrow-title").allInnerTexts();
  return { rows, titles };
}

async function main() {
  const stage = await openStage({
    label: "activity-stream",
    entry: `import{EventStream}from'./src/components/activity/EventStream';
            window.stage={stream:(p)=><div className="mx-auto max-w-2xl p-4"><EventStream {...p}/></div>};`,
    routes: {},
    // The server's constants read the machine (os, path); the list needs two
    // of them, which are plain strings.
    modules: {
      "@/lib/constants":
        'export const APP_LOCALE = "en-CH"; export const DEFAULT_TIMEZONE = "Europe/Zurich";',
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
      const page = await stage.page(view);
      await stage.mount(page, "stream", props);
      const { rows, titles } = await visibleLines(page);
      const row = (name: string) => rows.find((r) => r.includes(name)) ?? "";
      // Every line: the AI tool and the machine by its own name.
      assert.match(row("Loki"), /Claude · g-latitudee7470/, view.name);
      assert.match(row("Corner shop"), /Codex · Loki Cloud/, view.name);
      // A run from before the machine was recorded says so.
      assert.match(row("Heidi"), /Codex/, view.name);
      assert.doesNotMatch(row("Heidi"), /machine not recorded/, view.name);
      // Three failures with one cause are one line that says how many.
      assert.equal(titles.filter((t) => t === "Botsmann").length, 1, view.name);
      assert.match(row("Botsmann"), /×3 (· )?Claude · Loki Cloud/, view.name);
      assert.ok(!rows.join(" ").match(/your computer|this computer/i), view.name);
      // Nothing is cut off: the AI tool and the machine end the line, and a
      // phone shows them (the line takes a second row when it needs one).
      assert.deepEqual(
        await page
          .locator(".ui-listrow-secondary-text, .ui-atable-what, .ui-atable-where")
          .evaluateAll((els) =>
            els
              .filter((el) => el.getClientRects().length > 0)
              .filter(
                (el) =>
                  el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
              )
              .map((el) => el.textContent),
          ),
        [],
        `${view.name}: no line is cut`,
      );
      // The two menus, because there is a choice of each.
      const head = (await page.locator("#app").innerText()).replace(/\s+/g, " ");
      assert.match(head, /AI tool/);
      assert.match(head, /Machine/);
      assert.equal(
        await page.evaluate(
          "document.documentElement.scrollWidth > document.documentElement.clientWidth",
        ),
        false,
        `${view.name}: no sideways scroll`,
      );
      // On a computer a line opens in the panel beside, and closes again.
      if (view.width >= 1024) {
        await page.locator(".ui-atable-row", { hasText: "Corner shop" }).click();
        const pane = page.getByRole("complementary");
        await pane.getByRole("link", { name: "Open the run" }).waitFor();
        assert.match(await pane.innerText(), /Codex · Loki Cloud/);
        await pane.getByRole("button", { name: "Close" }).click();
        assert.equal(await pane.count(), 0);
      }
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({ path: path.join(WALK_DIR, `activity-${view.name}.png`) });
      }

      // Narrowed to one machine: only its lines, and the count follows.
      await stage.mount(page, "stream", { ...props, where: { tool: null, machine: "Loki Cloud" } });
      const onCloud = await visibleLines(page);
      assert.deepEqual(onCloud.titles, ["Corner shop", "Botsmann"], view.name);
      assert.match(
        (await page.locator("#app").innerText()).replace(/\s+/g, " "),
        /Everything \(4\)/,
      );
      if (WALK_DIR)
        await page.screenshot({
          path: path.join(WALK_DIR, `activity-one-machine-${view.name}.png`),
        });

      // One AI tool and the lines whose machine was not recorded.
      await stage.mount(page, "stream", {
        ...props,
        where: { tool: "Codex", machine: "not-recorded" },
      });
      const oneTool = await visibleLines(page);
      assert.equal(oneTool.titles.length, 1);
      // A choice that matches nothing says so instead of showing everything.
      await stage.mount(page, "stream", { ...props, where: { tool: "Grok", machine: null } });
      await page.getByText("Nothing like that in this window.").waitFor();
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("activity-stream-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
