/**
 * A project's Sessions tab in a real browser with the app's stylesheet
 * (redesign PRD 6.4, item R9). Fixture data.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R9 npx tsx scripts/test/project-sessions-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, smallTapTargets, stageErrors, type StageView } from "./lib/render-fixture";

const now = Date.now();
const ago = (ms: number) => new Date(now - ms).toISOString();
const row = (over: Record<string, unknown>) => ({
  projectKey: "loki",
  folder: null,
  provider: "claude",
  origin: "loki_pty",
  waitingReason: null,
  model: null,
  runId: null,
  sessionId: null,
  lastOutputAt: null,
  children: null,
  heavyLockSince: null,
  heavyLockWaitSince: null,
  keptOpen: null,
  stopped: null,
  providerAuth: "signed in",
  ...over,
});
const sessions = [
  row({
    id: "local:loki~b",
    tab: "loki~b",
    machine: "local",
    provider: "grok",
    title: "Continuation slice 1",
    state: "working",
    liveness: "live_pty",
    lastActivityAt: ago(20_000),
    openUrl: "/terminal?source=machine&tab=loki~b",
  }),
  row({
    id: "cloud:loki~c",
    tab: "loki~c",
    machine: "cloud",
    model: "fable",
    title: "Dev Loki brief",
    state: "idle",
    liveness: "ended_resumable",
    lastActivityAt: ago(40 * 60_000),
    stopped: { why: "not-answering", at: ago(40 * 60_000) },
    openUrl: "/terminal?source=cloud&tab=loki~c",
  }),
  row({
    id: "cloud:loki~a",
    tab: "loki~a",
    machine: "cloud",
    title: "Name sessions after their task",
    state: "done",
    liveness: "ended",
    lastActivityAt: ago(30 * 3_600_000),
    openUrl: null,
  }),
  row({
    id: "cloud:loki~d",
    tab: "loki~d",
    machine: "cloud",
    title: "Check the plan page",
    state: "failed",
    liveness: "ended_resumable",
    lastActivityAt: ago(3 * 3_600_000),
    ended: { tab: "loki~d", why: "crash", at: ago(3 * 3_600_000), unexpected: true },
    openUrl: null,
  }),
  row({
    id: "cloud:heidi",
    tab: "heidi",
    projectKey: "heidi",
    machine: "cloud",
    title: "Another project",
    state: "working",
    liveness: "live_pty",
    lastActivityAt: ago(1000),
    openUrl: null,
  }),
];
const status = {
  machines: [
    { channel: "cloud", name: "Loki Cloud", on: true, takesWork: true, care: [], sessions: [] },
    {
      channel: "local",
      name: "g-latitudee7470",
      on: true,
      takesWork: true,
      care: [],
      sessions: [],
    },
  ],
  readAt: new Date(now).toISOString(),
  viewer: "owner",
};
const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stageFor = (list: unknown[]) =>
    openStage({
      label: "project-sessions",
      entry: `import{ProjectSessions}from'./src/components/projects/ProjectSessions';
              window.stage={tab:()=><ProjectSessions projectKeys={["Loki"]}/>};`,
      routes: {
        "/api/control/session-index?limit=200": { sessions: list },
        "/api/v1/status": { status },
      },
    });
  const stage = await stageFor(sessions);
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" },
    ];
    for (const view of views) {
      const page = await stage.page(view);
      await stage.mount(page, "tab");
      await page.locator(".ui-psess-row").first().waitFor();
      await page.getByText("g-latitudee7470").first().waitFor();
      // What did not finish stays closed until it is wanted.
      const folded = page.locator(".ui-psess details");
      assert.equal(await folded.getAttribute("open"), null);
      await folded.locator("summary").click();
      const text = (await page.locator(".ui-psess").innerText()).replace(/\s+/g, " ");
      // This project's sessions only, the working one first.
      assert.equal(await page.locator(".ui-psess-row").count(), 4);
      assert.doesNotMatch(text, /Another project/);
      assert.match(text, /Continuation slice 1 .*Working .*Grok Build · g-latitudee7470/);
      assert.match(
        text,
        /Dev Loki brief .*Ended · Stopped by Loki: it had stopped answering .*Claude Code · fable · Loki Cloud/,
      );
      assert.match(text, /Name sessions after their task .*Finished/);
      assert.match(text, /Did not finish 1 .*Check the plan page .*stopped unexpectedly/);
      assert.doesNotMatch(text, /Your computer|This computer|engine/i);
      // A session that can be opened opens in the Terminal.
      assert.equal(
        await page.locator(".ui-psess-row a").first().getAttribute("href"),
        "/terminal?source=machine&tab=loki~b",
      );
      assert.deepEqual(await smallTapTargets(page, ".ui-psess-row"), []);
      assert.ok(
        (await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )) <= 0,
        `${view.name}: no sideways scroll`,
      );
      assert.deepEqual(stageErrors(page), []);
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({ path: path.join(WALK_DIR, `sessions-${view.name}.png`) });
      }
      await page.close();
    }
  } finally {
    await stage.close();
  }
  const empty = await stageFor([sessions[4]]);
  if (empty) {
    const page = await empty.page({ width: 390, height: 844, theme: "dark" });
    await empty.mount(page, "tab");
    await page.getByText("No session has run for this project yet").waitFor();
    if (WALK_DIR)
      await page.screenshot({ path: path.join(WALK_DIR, "sessions-none-390-dark.png") });
    await empty.close();
  }
  console.log("project-sessions-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
