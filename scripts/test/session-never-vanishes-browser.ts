/**
 * The terminal Earlier list: summarised titles, a visible full-title panel,
 * a folder on every row, today/yesterday times, and a wide board at 1920.
 * Screenshots at 390 and 1920.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R87e npx tsx scripts/test/session-never-vanishes-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage } from "./lib/render-fixture";

const HELD = 10.8 * 1024 ** 3;
const CAP = 7 * 1024 ** 3;
const NOW = Date.now();
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
// By the calendar, not by hours: "26 hours ago" is the day before yesterday
// until two in the morning, and "20 minutes ago" is yesterday just after midnight.
const midnight = new Date(NOW).setHours(0, 0, 0, 0);
const yesterdayNoon = new Date(new Date(midnight).setDate(new Date(midnight).getDate() - 1));
yesterdayNoon.setHours(12);
const YESTERDAY = yesterdayNoon.toISOString();
const YESTERDAY_MORNING = new Date(yesterdayNoon.getTime() - 3 * 60 * 60_000).toISOString();
const TODAY = new Date(Math.max(NOW - 20 * 60_000, midnight)).toISOString();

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
  lastActivityAt: YESTERDAY,
  openUrl: "/terminal?tab=loki",
  ended: {
    tab: "loki",
    why: "over-memory",
    at: YESTERDAY,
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
  title: "Continue draft PR substrata#431 (branch fc/32ce015b-aaaa)",
  lastActivityAt: iso(40 * 60_000),
  openUrl: "/terminal?tab=substrata",
};

const bitbaum = {
  ...base,
  id: "cloud:bitbaum",
  tab: "bitbaum",
  projectKey: "bitbaum",
  folder: "/home/ubuntu/dev/bitbaum",
  provider: "claude",
  title: "Box operation for the studio, not a change to this project's code",
  lastActivityAt: iso(50 * 60_000),
  openUrl: "/terminal?tab=bitbaum",
};

const solon = {
  ...base,
  id: "cloud:solon",
  tab: "solon",
  projectKey: "solon",
  folder: null,
  provider: "claude",
  title: "Finish Solon PR #704 law-change drafts with evidence",
  lastActivityAt: iso(70 * 60_000),
  openUrl: "/terminal?tab=solon",
};

const untitled = {
  ...base,
  id: "cloud:loki-untitled",
  tab: "loki~untitled",
  projectKey: "loki",
  folder: "/home/ubuntu/dev/loki",
  provider: "claude",
  title: null,
  lastActivityAt: "2026-12-19T10:00:00.000Z",
  openUrl: "/terminal?tab=loki~untitled",
};

const lokiPlace = {
  ...base,
  id: "cloud:loki-place",
  tab: "loki~place",
  projectKey: "loki",
  folder: "/home/ubuntu/dev/loki",
  provider: "claude",
  title: "Make Loki the place where any person can build",
  lastActivityAt: TODAY,
  openUrl: "/terminal?tab=loki~place",
};

const causius = {
  ...base,
  id: "cloud:causius",
  tab: "causius",
  projectKey: "causius",
  folder: "/home/ubuntu/dev/causius",
  provider: "claude",
  title: 'G, 2 Dec: Causius should be "more beautiful than any other site"',
  lastActivityAt: YESTERDAY_MORNING,
  openUrl: "/terminal?tab=causius",
  ended: {
    tab: "causius",
    why: "closed",
    at: YESTERDAY_MORNING,
    unexpected: false,
    folder: "/home/ubuntu/dev/causius",
    task: 'G, 2 Dec: Causius should be "more beautiful than any other site"',
  },
};

async function main() {
  const stage = await openStage({
    label: "session-never-vanishes",
    entry: `import { TerminalSidebar } from './src/components/terminal/TerminalSidebar';
      import { TerminalSessionList } from './src/components/terminal/TerminalSessionList';
      window.stage = {
        sidebar: (props) => (
          <div style={{ width: window.innerWidth < 768 ? '100%' : 480, minHeight: '100%' }}>
            <TerminalSidebar {...props} onOpen={()=>{}} onNew={()=>{}} onResumed={()=>{}} />
          </div>
        ),
        phone: (props) => (
          <div className="min-h-screen p-3">
            <TerminalSessionList sessions={props.sessions} openNames={props.openNames} onOpen={()=>{}} onChanged={()=>{}} />
          </div>
        ),
        wide: (props) => (
          <div style={{ display: 'flex', minHeight: '100vh' }}>
            <div style={{ width: 480, flex: 'none' }}>
              <TerminalSidebar {...props} onOpen={()=>{}} onNew={()=>{}} onResumed={()=>{}} />
            </div>
            <div style={{ flex: 1, padding: 24 }}>
              <p>Home terminal</p>
            </div>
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
    sessions: [causius, recorded, solon, bitbaum, substrata, untitled, lokiPlace],
    tabsBySource: { cloud: ["loki-home"] },
    sources: ["cloud"],
    source: "cloud",
    activeTab: "loki-home",
    status: { cloud: "online" },
  };

  const phone = await stage.page({ width: 390, height: 844, theme: "dark" });
  await stage.mount(phone, "phone", props);
  await phone.getByRole("button", { name: "Sessions", exact: true }).click();
  // What ended by surprise is in view; the rest is one press away.
  await phone
    .getByText(/PR 1884/)
    .first()
    .waitFor();
  assert.doesNotMatch(await phone.locator("body").innerText(), /Bitbaum · Box operation/);
  await phone.getByRole("button", { name: /^Earlier · 6$/ }).click();
  const phoneText = await phone.locator("body").innerText();
  assert.match(phoneText, /Substrata · Continue draft PR substrata#431/);
  assert.match(phoneText, /Bitbaum · Box operation for the studio/);
  assert.match(phoneText, /Solon · Finish Solon PR #704 law-change drafts/);
  assert.match(phoneText, /Loki · Untitled session/);
  assert.match(phoneText, /Loki · Make Loki the place/);
  assert.doesNotMatch(phoneText, /fc\/32ce015b/);
  assert.doesNotMatch(phoneText, /folder unknown/);
  assert.match(phoneText, /today \d{2}:\d{2}|yesterday \d{2}:\d{2}/);
  assert.match(phoneText, /Substrata · Continue draft PR substrata#431/);
  assert.doesNotMatch(phoneText, /Substrata · Continue draft PR substrata#431 \(branch/);
  const shot390 = walk ? path.join(walk, "earlier-390.png") : path.join(".tmp", "earlier-390.png");
  fs.mkdirSync(path.dirname(shot390), { recursive: true });
  await phone.screenshot({ path: shot390, fullPage: true });
  console.log(`  screenshot ${shot390}`);
  const phoneTitle = phone.getByRole("button", { name: /Substrata · Continue draft PR/ });
  await phoneTitle.hover();
  await phone.getByRole("tooltip").waitFor();
  assert.match((await phone.getByRole("tooltip").innerText()) ?? "", /branch fc\/32ce015b/);
  const untitledBtn = phone.getByRole("button", { name: /Untitled session/ });
  assert.equal(
    (await untitledBtn.count()) > 0,
    true,
    "an untitled title is a button that opens the session",
  );
  const resume = phone.getByRole("button", { name: "Resume" }).first();
  const box = await resume.boundingBox();
  assert.ok(box && box.height >= 44, "Resume meets the 44 px touch target");
  await phone.close();

  const wide = await stage.page({ width: 1920, height: 1080, theme: "dark" });
  await stage.mount(wide, "wide", props);
  await wide.getByRole("button", { name: /^Earlier · 6$/ }).click();
  const wideText = await wide.locator("body").innerText();
  assert.match(wideText, /Earlier/);
  assert.match(wideText, /Substrata · Continue draft PR substrata#431/);
  assert.match(wideText, /Bitbaum · Box operation for the studio/);
  assert.match(wideText, /Solon · Finish Solon PR #704 law-change drafts/);
  assert.match(wideText, /Loki · Untitled session/);
  assert.match(wideText, /Loki · Make Loki the place/);
  assert.doesNotMatch(wideText, /fc\/32ce015b/);
  assert.doesNotMatch(wideText, /folder unknown/);
  assert.doesNotMatch(wideText, /…\/dev\/substrata/);
  const resumes = wide.locator(".ui-term-sidebar-resume");
  const firstResume = await resumes.nth(0).boundingBox();
  const secondResume = await resumes.nth(1).boundingBox();
  assert.ok(
    firstResume && secondResume && Math.abs(firstResume.x - secondResume.x) < 2,
    "Resume buttons share one column",
  );
  const sideTitle = wide.locator(".ui-term-sidebar-earlier .ui-term-sidebar-title").first();
  const sideBox = await sideTitle.boundingBox();
  assert.ok(sideBox && sideBox.width > 220, "left list titles have room for one line");
  assert.match(wideText, /today \d{2}:\d{2}/);
  assert.match(wideText, /yesterday \d{2}:\d{2}/);
  const sideTitleBtn = wide.locator(".ui-term-sidebar-earlier").getByRole("button", {
    name: /Substrata · Continue draft PR/,
  });
  const shot1920 = walk
    ? path.join(walk, "earlier-1920.png")
    : path.join(".tmp", "earlier-1920.png");
  await wide.screenshot({ path: shot1920, fullPage: true });
  console.log(`  screenshot ${shot1920}`);
  await sideTitleBtn.hover();
  await wide.getByRole("tooltip").waitFor();
  assert.match((await wide.getByRole("tooltip").innerText()) ?? "", /branch fc\/32ce015b/);
  await sideTitleBtn.focus();
  await wide.getByRole("tooltip").waitFor();

  // An open session under the name its tab and the header show, not "Loki"
  // (R112), in the sidebar and in the phone's list.
  const third = {
    ...untitled,
    id: "cloud:loki~cccc3333",
    tab: "loki~cccc3333",
    projectKey: "loki",
    title: null,
    ended: null,
    liveness: "live_pty",
    state: "working",
  };
  const openProps = {
    ...props,
    sessions: [third],
    tabsBySource: { cloud: ["loki", "loki~aaaa1111", "loki~cccc3333"] },
    openNames: { cloud: { loki: "Loki", "loki~aaaa1111": "Loki 2", "loki~cccc3333": "Loki 3" } },
    activeTab: "loki~cccc3333",
  };
  await stage.mount(wide, "sidebar", openProps);
  const current = wide.locator('.ui-term-sidebar-row[aria-current="true"] .ui-term-sidebar-title');
  assert.equal((await current.innerText()).trim(), "Loki 3");
  assert.deepEqual(
    await wide.locator(".ui-term-sidebar-row .ui-term-sidebar-title").allInnerTexts(),
    ["Loki", "Loki 2", "Loki 3"],
  );
  if (walk) await wide.screenshot({ path: path.join(walk, "open-names-1920.png") });
  const small = await stage.page({ width: 390, height: 844, theme: "dark" });
  await stage.mount(small, "phone", openProps);
  await small.getByRole("button", { name: /1 open/ }).click();
  assert.equal((await small.locator(".ui-term-sidebar-title").innerText()).trim(), "Loki 3");
  if (walk) await small.screenshot({ path: path.join(walk, "open-names-390.png") });
  await small.close();

  await wide.close();

  await stage.close();
  console.log("session-never-vanishes-browser: ok");
}

void main();
