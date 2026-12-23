/**
 * A session Loki stopped because its box froze: what the Terminal shows in
 * its place (components/terminal/TerminalSessionMiss), in a real browser with
 * the app's stylesheet. Fixture data; the same script takes the walk pictures:
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R0.5 npx tsx scripts/test/box-stopped-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";
import { stoppedLaneSentence } from "../../src/lib/agent-execution/box-watch";

const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stage = await openStage({
    label: "box-stopped",
    entry: `import{TerminalSessionMiss}from'./src/components/terminal/TerminalSessionMiss';
            window.stage={miss:(p)=><TerminalSessionMiss requestedTab="loki" sessions={p.sessions}
              resume={{projects:[{name:"loki",dir:"/home/ubuntu/dev/loki",agentPref:"claude"}],
                agents:[{id:"claude",label:"Claude Code"}],defaultAgent:"claude",channel:"cloud",openTabs:[]}}/>};`,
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
      await stage.mount(page, "miss", {
        sessions: [{ tab: "Loki", stopped: { why: "not-answering" } }],
      });
      await page.locator(".ui-term-miss-title").waitFor();
      assert.equal(
        (await page.locator(".ui-term-stopped").textContent())?.trim(),
        stoppedLaneSentence({ why: "not-answering" }),
      );
      // The way forward is on the same screen.
      const resume = page.getByRole("button").first();
      assert.ok(await resume.isVisible(), `${view.name}: the row that starts it again`);
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.ok(sideways <= 0, `${view.name}: no sideways scroll`);
      assert.deepEqual(stageErrors(page), []);
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({ path: path.join(WALK_DIR, `stopped-${view.name}.png`) });
      }
      // A crash is said too, in the viewer's own time zone, with where its work stands (R137.7).
      await stage.mount(page, "miss", {
        sessions: [
          {
            tab: "loki",
            liveness: "ended_resumable",
            folder: "/home/ubuntu/.loki/worktrees/loki-447ddf4d/447ddf4d",
            branch: "prd-remainder",
            lastCommit: "fd0f25352 feat(r134): a link in a message asks before it decides",
            ended: { why: "crash", at: "2026-12-23T07:04:57Z", outOfMemory: true },
          },
        ],
      });
      await page.getByText(/Stopped: out of memory .*\d\d:04/).waitFor();
      await page.getByText("prd-remainder", { exact: true }).waitFor();
      await page.getByText(/^fd0f25352 feat/).waitFor();
      await page.getByRole("button", { name: "Continue here" }).waitFor();
      if (WALK_DIR)
        await page.screenshot({ path: path.join(WALK_DIR, `crashed-${view.name}.png`) });
      // A session that simply is not open says nothing about a stop.
      await stage.mount(page, "miss", { sessions: [{ tab: "loki", stopped: null }] });
      await page.locator(".ui-term-stopped").waitFor({ state: "detached" });
      await page.close();
    }
    console.log("box-stopped-browser: ok");
  } finally {
    await stage.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
