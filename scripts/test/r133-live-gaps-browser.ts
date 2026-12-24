/**
 * R133 visible fixes: swap by product, Earlier details, no inject
 * on a title click. Screenshots at 390 and 1920.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R133 npx tsx scripts/test/r133-live-gaps-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { openStage } from "./lib/render-fixture";

const walk = process.env.WALK_DIR ?? "docs/walks/2026-12-redesign/R133";

async function main() {
  const stage = await openStage({
    label: "r133",
    entry: `import { LiveProducts } from './src/components/machines/LiveProducts';
      import { EarlierSessions } from './src/components/terminal/EarlierSessions';
      window.stage = {
        swap: () => <div className="app-page"><LiveProducts swap={[{ unit: "substrata-app", swapMb: 120, source: "x" }]} limits={[]} /></div>,
        earlier: (props) => <div className="app-page"><EarlierSessions sessions={props.sessions} onResumed={()=>{}} /></div>,
      };`,
  });
  if (!stage) {
    console.log("r133-live-gaps-browser: no Chromium here");
    return;
  }
  fs.mkdirSync(walk, { recursive: true });
  const sessions = [
    {
      id: "cloud:substrata",
      tab: "substrata",
      projectKey: "substrata",
      machine: "cloud",
      folder: "/home/ubuntu/dev/substrata",
      provider: "claude",
      origin: "loki_pty",
      liveness: "ended_resumable",
      state: "failed",
      waitingReason: null,
      title: null,
      model: null,
      effort: null,
      runId: null,
      sessionId: null,
      lastActivityAt: "2026-12-20T01:14:00.000Z",
      lastOutputAt: null,
      children: null,
      heavyLockSince: null,
      heavyLockWaitSince: null,
      keptOpen: null,
      providerAuth: "signed in",
      openUrl: "/terminal?tab=substrata",
      ended: {
        tab: "substrata",
        why: "runner-restart",
        at: "2026-12-20T01:14:00.000Z",
        unexpected: true,
      },
    },
  ];

  for (const view of [
    { width: 390, height: 844, name: "390" },
    { width: 1920, height: 1080, name: "1920" },
  ] as const) {
    const page = await stage.page({ width: view.width, height: view.height, theme: "dark" });
    await stage.mount(page, "swap");
    await page.getByText("Swap by product").waitFor();
    assert.match(await page.locator("body").innerText(), /substrata-app\s+120 MB/);
    await page.screenshot({ path: `${walk}/swap-${view.name}.png`, fullPage: true });

    let injected = false;
    await page.route("**/api/control/tab-inject", (route) => {
      injected = true;
      return route.fulfill({ status: 403, body: "{}" });
    });
    await stage.mount(page, "earlier", { sessions });
    // Closed until it is asked for; this end is older than two days.
    await page.getByRole("button", { name: /^Earlier · 1$/ }).click();
    const earlier = await page.locator("body").innerText();
    assert.doesNotMatch(earlier, /dev\/substrata/);
    assert.doesNotMatch(earlier, /folder unknown/);
    await page.getByRole("button", { name: /Untitled session/ }).click();
    // The folder is what the press on the title shows.
    await page
      .getByText(/dev\/substrata/)
      .first()
      .waitFor();
    assert.equal(injected, false, "a title click must not send a prompt");
    await page.screenshot({ path: `${walk}/earlier-${view.name}.png`, fullPage: true });
    await page.close();
  }
  await stage.close();
  console.log("r133-live-gaps-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
