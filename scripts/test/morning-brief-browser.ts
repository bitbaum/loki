/**
 * The morning brief in a real browser with the app's stylesheet (redesign
 * PRD 6.3, item R8). Fixture data.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R8 npx tsx scripts/test/morning-brief-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, smallTapTargets, stageErrors, type StageView } from "./lib/render-fixture";

const brief = {
  greeting: "Good morning",
  date: "Thursday, 10 December",
  day: "2026-12-10",
  lines: [
    {
      id: "overnight",
      label: "Overnight",
      text: "Loki finished 5 runs: 4 done, 1 failed.",
      aside: null,
      href: "/activity",
      where: "Activity",
      tone: "bad",
    },
    {
      id: "needs-you",
      label: "Needs you",
      text: "Botsmann: 6 runs ran out of time.",
      aside: "Start there; 11 more below.",
      href: "/inbox#failed",
      where: "Open",
      tone: "bad",
    },
    {
      id: "being-built",
      label: "Being built",
      text: "Nothing is being built right now.",
      aside: "Checked 08:55.",
      href: "/terminal",
      where: "Terminal",
      tone: "quiet",
    },
    {
      id: "machines",
      label: "Compute",
      text: "g-latitudee7470: Disk 97% full, 6.7 GB free",
      aside: "Read 08:55.",
      href: "/compute",
      where: "Compute",
      tone: "bad",
    },
  ],
};
const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stage = await openStage({
    label: "morning-brief",
    entry: `import{MorningBrief}from'./src/components/inbox/MorningBrief';
            window.stage={brief:()=><MorningBrief/>};`,
    routes: {
      "/api/v1/brief": { ok: true, brief },
      "/api/away": { status: { state: "none" } },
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
      await stage.mount(page, "brief");
      await page.locator(".ui-brief").waitFor();
      const text = (await page.locator(".ui-brief").innerText()).replace(/\s+/g, " ");
      assert.match(text, /^Good morning Thursday, 10 December/);
      const order = ["Overnight", "Needs you", "Being built", "Compute"].map((l) =>
        text.indexOf(l),
      );
      assert.deepEqual(
        [...order].sort((a, b) => a - b),
        order,
      );
      // On a phone a line is the fact alone; what follows it is for a wide screen.
      if (view.width < 1024) {
        assert.match(text, /Nothing is being built right now\./);
        assert.doesNotMatch(text, /Checked 08:55|Read 08:55/);
      } else {
        assert.match(text, /Nothing is being built right now\. Checked 08:55\./);
      }
      // Each line opens the place where you act.
      assert.deepEqual(
        await page
          .locator(".ui-brief-line")
          .evaluateAll((els) => els.map((e) => e.getAttribute("href"))),
        ["/activity", "/inbox#failed", "/terminal", "/compute"],
      );
      assert.deepEqual(await smallTapTargets(page, ".ui-brief a, .ui-brief button"), []);
      assert.ok(
        (await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )) <= 0,
        `${view.name}: no sideways scroll`,
      );
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page
          .locator(".ui-brief")
          .screenshot({ path: path.join(WALK_DIR, `brief-${view.name}.png`) });
      }
      // "Hide until tomorrow" hides it for the day.
      await page.getByRole("button", { name: "Hide until tomorrow" }).click();
      await page.locator(".ui-brief").waitFor({ state: "detached" });
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
    console.log("morning-brief-browser: ok");
  } finally {
    await stage.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
