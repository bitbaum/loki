/**
 * The machine card and the sidebar's machine lines, in a real browser with
 * the app's stylesheet (redesign PRD section 4, 7.1, 7.3.1; items R1, R7,
 * R12.1). Fixture data: the laptop's readings are the PRD's own of 10 Dec.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R1 npx tsx scripts/test/machines-status-browser.ts
 */
import { toolFactsLine } from "../../src/lib/machines/tool-facts";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Laptop } from "lucide-react";
import { openStage, smallTapTargets, stageErrors, type StageView } from "./lib/render-fixture";
import {
  machineStatusOf,
  diskLine,
  memoryLine,
  swapLine,
  sessionLine,
} from "../../src/lib/status/model";
import { sessionDisplayName } from "../../src/lib/machines/session-display-name";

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
    machine: {
      hostname: "bitbaum",
      memTotalMb: 15900,
      memAvailableMb: 6800,
      sessions: {
        readAt: now.getTime(),
        sessions: [
          {
            tool: "claude",
            id: "c1",
            name: "loki live-site change",
            cwd: "/home/ubuntu/dev/loki",
            worktree: "/home/ubuntu/dev/loki",
            state: "waiting",
            startedAt: now.getTime(),
            pid: 11,
            from: "cli",
          },
          {
            tool: "claude",
            id: "c2",
            name: "Automated incident dispatch from bitbaum's monitoring (incl…",
            cwd: "/home/ubuntu/dev/loki",
            worktree: "/home/ubuntu/dev/loki",
            state: "waiting",
            startedAt: now.getTime(),
            pid: 12,
            from: "cli",
          },
        ],
      },
    },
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
  kind: "Computer · Loki Desktop",
  online: laptop.on,
  gpus: [],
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
      // The real rules over what a machine reports for one tool.
      facts: toolFactsLine(
        { installed: true, auth: "login", probe: { ok: true, at: ago(6 * 3_600_000), detail: "" } },
        () => "10 Dec, 07:20",
      ),
    },
    {
      id: "codex",
      label: "Codex",
      status: "Signed out",
      tone: "neutral",
      note: null,
      switchable: false,
      on: true,
      facts: toolFactsLine({ installed: true, auth: "none", probe: null }, () => ""),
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
  diskUsed: 1 - 6.7 / 233,
  memoryUsed: 1 - 13300 / 31900,
  diskLevel: "bad",
  toolsLine: "Claude Code ready",
  // As the machine last read it (redesign PRD 7.11, R12.7).
  software: {
    installed: "git 2.43.0 · Node 22.11.0 · pnpm 10.2.0 · Docker 27.3.1 · Headless browser",
    missing: "Not installed: Podman, Ollama",
    read: "read 01:40",
  },
  // Every AI tool session the machine reports, Loki's or not (PRD 6.5.1).
  reported: {
    line: "3 sessions: 2 Claude Code, 1 Codex",
    read: "09:00",
    rows: [
      [
        "checkout",
        "Claude Code",
        "Waiting for you",
        "/home/g/.loki/worktrees/corner-shop/7ab92eba-08f9-494b-99ce-1256894b85c4",
      ],
      [
        "receipts",
        "Claude Code",
        "Working",
        "/home/g/.loki/worktrees/corner-shop/11111111-2222-4333-8444-555555555555",
      ],
      ["A running process", "Codex", "State not reported", "/home/g/dev/corner-shop"],
    ],
  },
};
const cloudCard = {
  id: "cloud",
  name: "Loki Cloud",
  kind: "Server · Falkenstein, Germany",
  online: cloud.on,
  takesWork: true,
  lastSeen: cloud.lastSeen,
  version: "0.8.77",
  size: "8 cores · 16 GB memory, 7 GB free",
  tools: [
    {
      id: "claude",
      label: "Claude Code",
      status: "Not reported",
      tone: "neutral",
      note: null,
      switchable: false,
      on: true,
    },
  ],
  sessions: cloud.sessions.map((s) => s.tab),
  // A runner that does not send its disk yet: not reported, never zero.
  disk: null,
  memory: "6.6 GB free of 16 GB",
  swap: null,
  sessionRows: cloud.sessions.map((s) => ({
    tab: s.tab,
    name: sessionDisplayName(s.tab, s.label),
    aiTool: s.aiTool,
    model: s.model,
    state: s.state,
    line: sessionLine(s, s.since ? clock(s.since) : null),
  })),
  care: cloud.care,
  diskUsed: null,
  memoryUsed: 1 - 6800 / 15900,
  diskLevel: "not-reported",
  toolsLine: null,
  software: null,
};
const machines = {
  role: "operator",
  loki: cloudCard,
  computer: card,
  servers: { connected: false },
  toolsOn: [],
  building: "Being built now: Loki · Redesign. 1 idle on g-latitudee7470.",
  known: [],
  placement: [
    {
      kind: "coding-session",
      machineId: "local",
      machineName: "g-latitudee7470",
      sentence:
        "g-latitudee7470: 4 cores at load 1; 9.0 GB of memory free; has claude. Not Loki Cloud: its swap is 81% used.",
      notes: [],
      passedOver: [
        { machineId: "cloud", machineName: "Loki Cloud", reason: "its swap is 81% used" },
      ],
    },
    {
      kind: "ai-model",
      machineId: null,
      machineName: null,
      sentence: "Waiting for a machine with room. Not g-latitudee7470: it has no GPU.",
      notes: [],
      passedOver: [{ machineId: "local", machineName: "g-latitudee7470", reason: "it has no GPU" }],
    },
  ],
  nextStep: { ...laptop.care[0], machineId: "local" },
};

const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stage = await openStage({
    label: "machines-status",
    entry: `import{MachineCardView}from'./src/components/machines/MachineCardView';
            import{SidebarMachines}from'./src/components/shell/sidebar/SidebarMachines';
            import{MachinesView}from'./src/components/machines/MachinesView';
            import{ComputeAiView}from'./src/components/machines/ComputeAiView';
            import{SpeedPanel}from'./src/components/machines/SpeedPanel';
            import{Laptop}from'lucide-react';
            window.stage={
              list:()=><MachinesView/>,
              ai:()=><ComputeAiView subscriptions={[{id:"1",name:"Example plan",status:"active"}]}/>,
              speed:()=><SpeedPanel/>,
              card:(p)=><MachineCardView m={p.card} icon={Laptop} onChange={()=>{}}/>,
              foot:(p)=><div style={{width:288}}><SidebarMachines collapsed={false}/></div>};`,
    routes: {
      "/api/v1/status": { status: { machines: [cloud, laptop], readAt: now.toISOString() } },
      "/api/machines": machines,
      "/api/awareness": { picture: null },
      "/api/ai/quota": {
        summary: "No observations",
        providers: [],
        configured: [],
        spend: [],
        spendTotal: 0,
      },
      "/api/compute/analysis": {
        projects: [
          { id: "p1", name: "shop", repo: "corner/shop" },
          { id: "p2", name: "blog", repo: "corner/blog" },
        ],
        selected: "p1",
        reason: null,
        report: {
          repo: "corner/shop",
          isPrivate: false,
          from: now.toISOString(),
          to: now.toISOString(),
          numbers: {
            opened: 24,
            merged: 21,
            closedUnmerged: 0,
            stillOpen: 3,
            medianOpenToMergeSeconds: 567,
            runs: 112,
            runSeconds: 31560,
            thrownAwaySeconds: 15120,
          },
          findings: [
            {
              id: "failed-after-merge",
              lostSeconds: 15900,
              headline: "3 of 21 merged changes failed a step after the merge.",
              detail: 'The failing steps: "JavaScript budget (no page may grow)" (1 time).',
              fix: "Run that step on the pull request, where a failure costs one more push.",
              changes: [
                {
                  number: 1826,
                  title: "feat(compute): placement advice over the real machines",
                  url: "https://example.test/pull/1826",
                },
              ],
            },
            {
              id: "many-merges",
              lostSeconds: null,
              headline:
                "15 changes were merged on 2026-12-14. Each merge is its own build and release.",
              detail: "A merge is followed by a median 6 min 18 s of run time.",
              fix: "Put related work on one branch and open one pull request for it.",
              changes: [],
            },
          ],
          notMeasured: ["When the new version went live is not in these records."],
        },
      },
      "/api/agents/handoffs": {
        entries: [
          {
            id: "1",
            kind: "review",
            speaker: "Reviewer",
            project: "shop",
            target: "Builder",
            text: "Verify checkout on a phone.",
            at: now.toISOString(),
          },
        ],
        next: null,
      },
    },
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" },
      { name: "1920-dark", width: 1920, height: 1080, theme: "dark" },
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
      // ── The list (PRD 7.1) ────────────────────────────────────────────────
      await stage.mount(page, "list");
      await page.locator(".ui-mrow").first().waitFor();
      const list = (await page.locator("#app").innerText()).replace(/\s+/g, " ");
      assert.match(list, /Being built now: Loki · Redesign\. 1 idle on g-latitudee7470\./);
      // One quiet line for the most useful next step, named by machine.
      assert.match(list, /g-latitudee7470: Disk 97% full, 6\.7 GB free · read \d\d:\d\d/);
      // Groups in a fixed order, each with its count.
      assert.ok(list.indexOf("Computers 1") < list.indexOf("Servers 1"));
      assert.match(list, /g-latitudee7470 Computer · Loki Desktop/);
      assert.match(list, /Loki Cloud Server · Falkenstein, Germany/);
      // Each session: what it is, its AI tool and its state; it opens in the Terminal.
      assert.match(list, /Loki · Redesign .*Working/);
      assert.match(list, /loki live-site change/);
      assert.equal(
        (list.match(/loki live-site change/g) ?? []).length,
        1,
        `${view.name}: a Loki Cloud session title is shown once`,
      );
      assert.doesNotMatch(
        list,
        /loki live-site change · loki live-site change/,
        `${view.name}: the title is not doubled`,
      );
      assert.doesNotMatch(
        list,
        /sessions are working in/,
        `${view.name}: waiting sessions are not called working`,
      );
      assert.match(list, /Waiting for your answer/);
      assert.equal(
        ((await page.locator(".ui-mrow").first().innerText()).match(/Loki · Redesign/g) ?? [])
          .length,
        1,
        `${view.name}: a session title is shown once while the row is closed`,
      );
      await page.locator(".ui-mrow-head").first().click();
      await page.locator(".ui-mrow-detail").first().waitFor();
      assert.equal(
        await page.locator(".ui-mrow").first().locator(".ui-mrow-session").count(),
        0,
        `${view.name}: the open row does not repeat the session titles`,
      );
      await page.locator(".ui-mrow-head").first().click();
      const session = page.locator(".ui-mrow-session").first();
      assert.match(
        (await session.getAttribute("href")) ?? "",
        /^\/terminal\?source=machine&tab=loki/,
      );
      if (view.width >= 1024) {
        // Disk and memory as measured, with a meter; a reading not sent says so.
        assert.match(list, /Disk 6\.7 GB free of 233 GB/);
        assert.match(list, /Memory 13 GB free of 31 GB/);
        assert.match(list, /Disk Not reported/);
        assert.equal(await page.locator(".ui-mrow-bar-missing").count(), 1);
        assert.equal(
          await page.getByRole("meter", { name: "Disk used" }).getAttribute("aria-valuenow"),
          "97",
        );
      } else {
        // On a phone the state and the disk are words under the name.
        assert.match(list, /Working · 6\.7 GB free of 233 GB/);
      }
      assert.doesNotMatch(list, /Your computer|This computer|engine/i);
      assert.deepEqual(
        await smallTapTargets(page, ".ui-mrow-head, .ui-mrow-session, .ui-btn-primary"),
        [],
      );
      assert.ok(
        (await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )) <= 0,
        `${view.name}: the list does not scroll sideways`,
      );
      const walk12 = WALK_DIR?.replace(/R1$/, "R12");
      if (walk12) {
        fs.mkdirSync(walk12, { recursive: true });
        await page.screenshot({
          path: path.join(walk12, `machines-${view.name}.png`),
          fullPage: true,
        });
      }
      // The one group named while empty: a quiet line, with no price on it.
      assert.equal(await page.getByText("GPUs · none yet", { exact: true }).count(), 1);
      // The detail opens in place: what needs care and every AI tool.
      await page.locator(".ui-mrow-head").first().click();
      await page.locator(".ui-mrow-detail").waitFor();
      const detail = (await page.locator(".ui-mrow-detail").innerText()).replace(/\s+/g, " ");
      assert.match(detail, /Swap 96% used/);
      // The software a job can need, the time it was read, and the rule for
      // what is missing (redesign PRD 7.11, R12.7).
      assert.match(
        detail,
        /Software git 2\.43\.0 · Node 22\.11\.0 · pnpm 10\.2\.0 · Docker 27\.3\.1 · Headless browser Not installed: Podman, Ollama · read 01:40 · Loki installs nothing on this machine/,
      );
      // Every AI tool session there, started by Loki or not: its name, its
      // AI tool, its state as reported (never guessed) and its folder.
      assert.match(
        detail,
        /All AI tool sessions 3 sessions: 2 Claude Code, 1 Codex read 09:00 checkout Claude Code · Waiting for you \/home\/g\/\.loki\/worktrees\/corner-shop\//,
      );
      assert.match(
        detail,
        /A running process Codex · State not reported \/home\/g\/dev\/corner-shop/,
      );
      // A long folder breaks inside the card and never pushes the page sideways.
      assert.equal(
        await page.evaluate(
          "document.documentElement.scrollWidth > document.documentElement.clientWidth",
        ),
        false,
        "the census does not make the page scroll sideways",
      );
      // Each AI tool: what pays and its last real answer, as the machine
      // reported; one it never checked says so (redesign PRD 7.2).
      assert.match(detail, /Claude Code Ready Subscription · Answered 10 Dec, 07:20/);
      assert.match(detail, /Codex Signed out Paid by and last answer: not checked yet/);
      assert.match(detail, /Paid by is how the tool is signed in on this machine/);
      assert.equal(
        await page
          .locator(".ui-mrow-detail")
          .getByRole("link", { name: "Models and prices" })
          .getAttribute("href"),
        "/models",
      );
      await page
        .locator(".ui-mrow-detail")
        .getByRole("button", { name: "Check AI tools now" })
        .waitFor();
      assert.match(detail, /Read from this machine's report of \d\d:\d\d\./);
      if (walk12)
        await page.screenshot({
          path: path.join(walk12, `machine-open-${view.name}.png`),
          fullPage: true,
        });

      // Where work would go now: the rule's own sentence, and a job that waits
      // says so in words (docs/architecture/compute-many-machines.md, phase 0).
      const placed = page.locator('[data-placement="coding-session"]');
      await placed.waitFor();
      assert.match(await placed.innerText(), /g-latitudee7470 · a coding session/);
      assert.match(await placed.innerText(), /Not Loki Cloud: its swap is 81% used\./);
      assert.match(
        await page.locator('[data-placement="ai-model"]').innerText(),
        /Would wait · running an AI model/,
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        "the placement list does not scroll sideways",
      );
      if (WALK_DIR)
        await page.screenshot({
          path: path.join(WALK_DIR, "placement-" + view.name + ".png"),
          fullPage: true,
        });

      await stage.mount(page, "ai", {});
      await page.getByText("Example plan", { exact: false }).waitFor();
      // Inference: every state ends in something to press, and Loki Cloud
      // says what it is and who can see it (G, 15 Dec 2026).
      const cloudTools = page.locator('[data-inference="cloud"]');
      assert.match(await cloudTools.innerText(), /No other account sees its sessions/);
      await cloudTools.getByRole("button", { name: "Check AI tools now" }).waitFor();
      await cloudTools.getByRole("link", { name: "Open terminal", exact: true }).waitFor();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      );
      if (WALK_DIR)
        await page.screenshot({
          path: path.join(WALK_DIR, "inference-" + view.name + ".png"),
          fullPage: true,
        });

      // Speed: one figure, then each finding as a sentence with its cost and
      // its fix; the reasoning opens in place (PRD compute-continuity R925).
      await stage.mount(page, "speed", {});
      assert.equal(
        await page.locator("[data-speed-share]").innerText(),
        "48% of run time ended with no result",
      );
      const worst = page.locator("[data-finding]").first();
      assert.match(
        await worst.innerText(),
        /3 of 21 merged changes failed a step after the merge\./,
      );
      assert.match(await worst.innerText(), /4 h 25 min/, "what it cost, beside the sentence");
      assert.match(await worst.innerText(), /Fix: Run that step on the pull request/);
      assert.equal(await worst.getByText("JavaScript budget").isVisible(), false, "closed first");
      await worst.getByText("Why, and which changes").click();
      await worst.getByRole("link", { name: "#1826" }).waitFor();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
        "Speed does not scroll sideways",
      );
      if (WALK_DIR)
        await page.screenshot({
          path: path.join(WALK_DIR, "speed-" + view.name + ".png"),
          fullPage: true,
        });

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
          ["Loki Cloud Reporting, not connected", "g-latitudee7470 Working on 1 session"],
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
