/**
 * The terminal with an ended session under Earlier: the reason in plain
 * words, and Resume. Screenshots at 390 and 1920.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R87 npx tsx scripts/test/session-never-vanishes-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage } from "./lib/render-fixture";

const HELD = 10.8 * 1024 ** 3;
const CAP = 7 * 1024 ** 3;
const ended = {
  id: "cloud:loki",
  tab: "loki",
  projectKey: "loki",
  machine: "cloud",
  folder: "/home/ubuntu/.loki/worktrees/loki",
  provider: "codex",
  origin: "loki_pty",
  liveness: "ended_resumable",
  state: "failed",
  waitingReason: null,
  title: "PR 1884",
  model: "gpt-5.2",
  effort: "high",
  runId: null,
  sessionId: null,
  lastActivityAt: "2026-12-21T14:35:00.000Z",
  lastOutputAt: null,
  children: null,
  heavyLockSince: null,
  heavyLockWaitSince: null,
  keptOpen: null,
  providerAuth: "signed in",
  openUrl: "/terminal?tab=loki",
  ended: {
    tab: "loki",
    why: "over-memory",
    at: "2026-12-21T14:35:00.000Z",
    heldBytes: HELD,
    capBytes: CAP,
    unexpected: true,
    folder: "/home/ubuntu/.loki/worktrees/loki",
    task: "PR 1884",
    model: "gpt-5.2",
    effort: "high",
  },
};

async function main() {
  const stage = await openStage({
    label: "session-never-vanishes",
    entry: `import { TerminalSidebar } from './src/components/terminal/TerminalSidebar';
      window.stage = {
        sidebar: (props) => <TerminalSidebar {...props} onOpen={()=>{}} onNew={()=>{}} onResumed={()=>{}} />,
      };`,
    modules: {
      "@/hooks/use-machine-names":
        "export const useMachineNames = () => ({ local: 'g-laptop', cloud: 'Loki Cloud' });",
    },
  });
  if (!stage) {
    console.log("session-never-vanishes-browser: no Chromium here; skipped");
    return;
  }
  const walk = process.env.WALK_DIR;
  if (walk) fs.mkdirSync(walk, { recursive: true });
  const props = {
    sessions: [ended],
    tabsBySource: { cloud: [] },
    sources: ["cloud"],
    source: "cloud",
    activeTab: null,
    status: { cloud: "online" },
  };
  for (const width of [390, 1920] as const) {
    const page = await stage.page({ width, height: width === 390 ? 844 : 1080, theme: "dark" });
    await stage.mount(page, "sidebar", props);
    const body = await page.locator("body").innerText();
    assert.match(body, /Earlier/);
    assert.match(body, /Stopped by Loki at 14:35/);
    assert.match(body, /10\.8 GB/);
    assert.match(body, /7\.0 GB/);
    assert.match(body, /Resume/);
    assert.doesNotMatch(body, /Nothing open/);
    const shot = walk
      ? path.join(walk, `terminal-ended-${width}.png`)
      : path.join(".tmp", `terminal-ended-${width}.png`);
    fs.mkdirSync(path.dirname(shot), { recursive: true });
    await page.screenshot({ path: shot, fullPage: true });
    console.log(`  screenshot ${shot}`);
  }
  await stage.close();
  console.log("session-never-vanishes-browser: ok");
}

void main();
