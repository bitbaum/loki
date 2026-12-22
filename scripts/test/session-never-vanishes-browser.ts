/**
 * The terminal sidebar with Earlier: a legacy entry and a recorded end.
 * Screenshots at 390 and 1920.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R87c npx tsx scripts/test/session-never-vanishes-browser.ts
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

const substrata = {
  ...base,
  id: "cloud:substrata",
  tab: "substrata",
  projectKey: "substrata",
  folder: "/home/ubuntu/dev/substrata",
  provider: "claude",
  title: 'Every substrata PR is red on one test: "no committed datase…',
  lastActivityAt: "2026-12-22T11:12:00.000Z",
  openUrl: "/terminal?tab=substrata",
};

const bitbaum = {
  ...base,
  id: "cloud:bitbaum",
  tab: "bitbaum",
  projectKey: "bitbaum",
  folder: "/home/ubuntu/dev/bitbaum",
  provider: "claude",
  title: "Box operation for the studio, not a change to this project'…",
  lastActivityAt: "2026-12-22T11:08:00.000Z",
  openUrl: "/terminal?tab=bitbaum",
};

const causius = {
  ...base,
  id: "cloud:causius",
  tab: "causius",
  projectKey: "causius",
  folder: "/home/ubuntu/dev/causius",
  provider: "claude",
  title: 'G, 2 Dec: Causius should be "more beautiful than any other…',
  lastActivityAt: "2026-12-22T11:12:00.000Z",
  openUrl: "/terminal?tab=causius",
  ended: {
    tab: "causius",
    why: "closed",
    at: "2026-12-22T11:12:00.000Z",
    unexpected: false,
    folder: "/home/ubuntu/dev/causius",
    task: 'G, 2 Dec: Causius should be "more beautiful than any other…',
  },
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
    sessions: [recorded, substrata, bitbaum, causius],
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
    assert.match(body, /The session was closed at 11:12/);
    assert.match(body, /Substrata · Every substrata PR is red on one test/);
    assert.match(body, /Bitbaum · Box operation for the studio/);
    assert.match(body, /Causius · Causius should be more beautiful/);
    assert.match(body, /…\/dev\/causius/);
    assert.match(body, /…\/dev\/substrata/);
    assert.doesNotMatch(body, /no committed datase…/);
    assert.doesNotMatch(body, /Ended · Resume/);
    assert.match(body, /Resume/);
    const title = page.getByRole("button", { name: /Substrata · Every substrata PR/ });
    assert.match((await title.getAttribute("title")) ?? "", /no committed datase/);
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
      .getByRole("button", { name: /Causius · Causius should be more beautiful/ })
      .first()
      .click();
    const opened = await page.locator("body").innerText();
    assert.match(opened, /more beautiful than any other/);
  }
  await stage.close();
  console.log("session-never-vanishes-browser: ok");
}

void main();
