/**
 * The machine card and the sidebar's machine lines, in a real browser with
 * the app's stylesheet (redesign PRD section 4, 7.1, 7.3.1; items R1, R7,
 * R12.1). Fixture data: the laptop's readings are the PRD's own of 10 Dec.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R1 npx tsx scripts/test/machines-status-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Laptop } from "lucide-react";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";
import {
  machineStatusOf,
  diskLine,
  memoryLine,
  swapLine,
  sessionLine,
} from "../../src/lib/status/model";

void Laptop;
const now = new Date();
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const laptop = machineStatusOf(
  {
    channel: "local",
    observedAt: ago(20_000),
    runnerVersion: "0.8.77",
    machine: {
      hostname: "g-latitudee7470",
      cpus: 4,
      load1: 1.2,
      memTotalMb: 31900,
      memAvailableMb: 13300,
      diskTotalMb: 233 * 1024,
      diskFreeMb: 6.7 * 1024,
      swapTotalMb: 19000,
      swapFreeMb: 760,
    },
    powerSource: "ac",
    panes: [
      {
        tab: "loki~7ab92eba",
        agentCli: "claude",
        model: "fable",
        label: "Redesign",
        lastOutputAt: ago(30_000),
      },
      { tab: "heidi", agentCli: "claude", lastOutputAt: ago(3 * 3_600_000) },
    ],
    aiTools: [
      { id: "claude", label: "Claude Code", installed: true, auth: "login", healthy: true },
    ],
  },
  { connected: true, now },
);
const cloud = machineStatusOf(
  {
    channel: "cloud",
    observedAt: ago(40_000),
    runnerVersion: "box-0.8.77",
    machine: { hostname: "bitbaum", memTotalMb: 15900, memAvailableMb: 6800 },
    powerSource: null,
    panes: [],
    aiTools: null,
  },
  { connected: false, now },
);
const clock = (iso: string) => new Date(iso).toISOString().slice(11, 16);
const card = {
  id: "local",
  name: laptop.name,
  kind: "Your own computer, with Loki Desktop",
  online: laptop.on,
  takesWork: laptop.takesWork,
  lastSeen: laptop.lastSeen,
  version: "0.8.77",
  size: "4 cores · 31 GB memory, 13 GB free",
  tools: [
    {
      id: "claude",
      label: "Claude Code",
      status: "Ready",
      tone: "positive",
      note: null,
      switchable: false,
      on: true,
    },
  ],
  sessions: laptop.sessions.map((s) => s.tab),
  disk: diskLine(laptop),
  memory: memoryLine(laptop),
  swap: swapLine(laptop),
  sessionRows: laptop.sessions.map((s) => ({
    tab: s.tab,
    name: s.label ? `Loki · ${s.label}` : "Heidi",
    aiTool: s.aiTool,
    model: s.model,
    state: s.state,
    line: sessionLine(s, s.since ? clock(s.since) : null),
  })),
  care: laptop.care,
};

const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stage = await openStage({
    label: "machines-status",
    entry: `import{MachineCardView}from'./src/components/machines/MachineCardView';
            import{SidebarMachines}from'./src/components/shell/sidebar/SidebarMachines';
            import{Laptop}from'lucide-react';
            window.stage={
              card:(p)=><MachineCardView m={p.card} icon={Laptop} onChange={()=>{}}/>,
              foot:(p)=><div style={{width:288}}><SidebarMachines collapsed={false}/></div>};`,
    routes: {
      "/api/v1/status": { status: { machines: [cloud, laptop], readAt: now.toISOString() } },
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
      await stage.mount(page, "card", { card });
      await page.locator(".ui-machine").waitFor();
      const text = (await page.locator(".ui-machine").innerText()).replace(/\s+/g, " ");
      // The acceptance of 7.3.1: disk and swap from its own heartbeat, and the
      // finding with its read time.
      assert.match(text, /Disk 6\.7 GB free of 233 GB/);
      assert.match(text, /Swap 96% used/);
      assert.match(text, /Disk 97% full, 6\.7 GB free · read \d\d:\d\d/);
      // Each session: what it is, its AI tool and its state.
      assert.match(text, /Loki · Redesign Claude Code · fable · Working/);
      assert.match(text, /Heidi Claude Code · Idle since \d\d:\d\d/);
      assert.doesNotMatch(text, /Your computer|engine/i);
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.ok(sideways <= 0, `${view.name}: no sideways scroll`);
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({
          path: path.join(WALK_DIR, `machine-card-${view.name}.png`),
          fullPage: true,
        });
      }
      // A reading the machine did not send says so; nothing is shown as zero.
      await stage.mount(page, "card", {
        card: { ...card, disk: null, memory: null, swap: null, care: [] },
      });
      await page.getByText("Not reported").first().waitFor();
      assert.equal(await page.locator(".ui-machine-care").count(), 0);

      if (view.width >= 768) {
        await stage.mount(page, "foot", {});
        await page.locator(".ui-sidebar-machine").first().waitFor();
        const lines = await page.locator(".ui-sidebar-machine").allInnerTexts();
        assert.deepEqual(
          lines.map((l) => l.replace(/\s+/g, " ").trim()),
          ["Loki Cloud On, not taking new work", "g-latitudee7470 Working on 1 session"],
        );
        if (WALK_DIR)
          await page.locator(".ui-sidebar-machines").screenshot({
            path: path.join(WALK_DIR, `sidebar-machines-${view.name}.png`),
          });
      }
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
    console.log("machines-status-browser: ok");
  } finally {
    await stage.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
