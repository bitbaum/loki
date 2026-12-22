/**
 * The terminal sidebar with Earlier: a legacy entry and a recorded end.
 * Screenshots at 390 and 1920.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R87b npx tsx scripts/test/session-never-vanishes-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage } from "./lib/render-fixture";

const HELD = 10.8 * 1024 ** 3;
const CAP = 7 * 1024 ** 3;

const base = {
  machine: "cloud",
  origin: "loki_pty",
  liveness: "ended_resumable",
  state: "failed",
  waitingReason: null,
  model: "gpt-5.2",
  effort: "high",
  runId: null,
  sessionId: null,
  lastOutputAt: null,
  children: null,
  heavyLockSince: null,
  heavyLockWaitSince: null,
  keptOpen: null,
  providerAuth: "signed in",
};

const recorded = {
  ...base,
  id: "cloud:loki",
  tab: "loki",
  projectKey: "loki",
  folder: "/home/ubuntu/.loki/worktrees/loki",
  provider: "codex",
  title: "PR 1884",
  lastActivityAt: "2026-12-21T14:35:00.000Z",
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

const legacy = {
  ...base,
  id: "cloud:causius",
  tab: "causius",
  projectKey: "causius",
  folder: "/home/ubuntu/.loki/worktrees/causius/round-5",
  provider: "claude",
  title: "Causius round 5. Read /home/ubuntu/.loki/briefs/causius-round-5.md",
  lastActivityAt: "2026-12-22T09:12:00.000Z",
  openUrl: "/terminal?tab=causius",
};

const twin = {
  ...legacy,
  id: "cloud:causius-2",
  tab: "causius-2",
  folder: "/home/ubuntu/.loki/worktrees/causius/round-5b",
  lastActivityAt: "2026-12-22T10:04:00.000Z",
  openUrl: "/terminal?tab=causius-2",
};

async function main() {
  const stage = await openStage({
    label: "session-never-vanishes",
    entry: `import { TerminalSidebar } from './src/components/terminal/TerminalSidebar';
      window.stage = {
        sidebar: (props) => (
          <div style={{ width: window.innerWidth < 768 ? '100%' : 320, minHeight: '100%' }}>
            <TerminalSidebar {...props} onOpen={()=>{}} onNew={()=>{}} onResumed={()=>{}} />
          </div>
        ),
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
    sessions: [recorded, legacy, twin],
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
    assert.match(body, /Ended, reason not recorded/);
    assert.match(body, /last activity 09:12/);
    assert.match(body, /Causius · Causius round 5/);
    assert.doesNotMatch(body, /\/home\/ubuntu\/\.loki\/briefs/);
    assert.doesNotMatch(body, /Ended · Resume/);
    assert.match(body, /Resume/);
    const resume = page.getByRole("button", { name: "Resume" }).first();
    const box = await resume.boundingBox();
    assert.ok(box && box.height >= 44, "Resume meets the 44 px touch target");
    const shot = walk
      ? path.join(walk, `earlier-${width}.png`)
      : path.join(".tmp", `earlier-${width}.png`);
    fs.mkdirSync(path.dirname(shot), { recursive: true });
    await page.screenshot({ path: shot, fullPage: true });
    console.log(`  screenshot ${shot}`);
    await page
      .getByRole("button", { name: /Causius · Causius round 5/ })
      .first()
      .click();
    const opened = await page.locator("body").innerText();
    assert.match(opened, /causius-round-5\.md/);
  }
  await stage.close();
  console.log("session-never-vanishes-browser: ok");
}

void main();
