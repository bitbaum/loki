/**
 * R133 visible fixes: Compute summary, CI, swap, Earlier details, no inject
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
    entry: `import { CiJobs, LiveProducts, NowOnCompute } from './src/components/machines/ComputeNow';
      import { TerminalEarlierBoard } from './src/components/terminal/TerminalEarlierBoard';
      window.stage = {
        compute: (props) => <div className="app-page"><NowOnCompute checks={{ live: 0, read: true }} picture={props.picture} machineName={(c) => (c === "cloud" ? "Loki Cloud" : "Computer")} /><CiJobs jobs={[{ id: 1, name: "CI", repo: "corner/shop", pr: 12, status: "completed", conclusion: "success", runner: "GitHub Actions", startedAt: null }]} error={null} /><LiveProducts swap={[{ unit: "substrata-app", swapMb: 120, source: "x" }]} limits={[]} /></div>,
        earlier: (props) => <div className="app-page"><TerminalEarlierBoard sessions={props.sessions} onResumed={()=>{}} /></div>,
      };`,
  });
  if (!stage) {
    console.log("r133-live-gaps-browser: no Chromium here");
    return;
  }
  fs.mkdirSync(walk, { recursive: true });
  const picture = {
    readAt: "2026-12-22T14:15:00.000Z",
    projects: [
      {
        key: "substrata",
        done: {
          value: null,
          source: "PRD",
          readAt: null,
          unknownWhy:
            "Loki looks in the repository docs/prd and in the project checkout. No readable PRD was found there.",
        },
        left: {
          value: null,
          source: "PRD",
          readAt: null,
          unknownWhy:
            "Loki looks in the repository docs/prd and in the project checkout. No readable PRD was found there.",
        },
      },
    ],
    sessions: [
      {
        id: "1",
        project: "loki",
        tool: "claude",
        model: null,
        effort: null,
        machine: "cloud",
        state: "waiting",
        readAt: null,
        title: "Automated incident dispatch",
      },
    ],
    tools: [
      {
        id: "claude",
        machine: "cloud",
        state: "Out of limit",
        remaining: 0,
        resetsAt: "2026-12-24T06:00:00.000Z",
        readAt: null,
        source: "claude probe",
      },
    ],
    runningAnywhere: false,
    idleLine: "Nothing is running anywhere. 1 session is waiting.",
    waiting: ["loki"],
  };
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
    await stage.mount(page, "compute", { picture });
    const text = await page.locator("body").innerText();
    assert.match(text, /What is going on/);
    assert.match(text, /Out of limit/);
    assert.doesNotMatch(text, /2001-12-24/);
    assert.doesNotMatch(text, /not-working/);
    assert.match(text, /Swap by product/);
    assert.match(text, /CI/);
    await page.screenshot({ path: `${walk}/compute-${view.name}.png`, fullPage: true });

    let injected = false;
    await page.route("**/api/control/tab-inject", (route) => {
      injected = true;
      return route.fulfill({ status: 403, body: "{}" });
    });
    await stage.mount(page, "earlier", { sessions });
    const earlier = await page.locator("body").innerText();
    assert.match(earlier, /Substrata/);
    assert.doesNotMatch(earlier, /dev\/substrata/);
    assert.doesNotMatch(earlier, /folder unknown/);
    await page
      .getByRole("button", { name: /Substrata|Loki/ })
      .first()
      .click();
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
