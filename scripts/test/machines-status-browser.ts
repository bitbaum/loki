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
import { computePageNow } from "../../src/lib/compute/page-now";
import { workNow } from "../../src/lib/status/work-now";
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
const about = {
  key: "legacy:local",
  look: "laptop",
  kind: "Laptop",
  chosen: null as string | null,
  note: null as string | null,
  firstSeen: ago(90 * 86_400_000),
  isNew: false,
  groups: [
    {
      title: "What it is",
      facts: [
        { label: "Model", value: "Dell Latitude E7470" },
        { label: "Its own name", value: "g-latitudee7470" },
      ],
    },
    {
      title: "Inside",
      facts: [{ label: "Processor", value: "Intel Core i5-6300U · 2 cores, 4 threads" }],
    },
  ],
  missing: null,
  battery: "61%, not plugged in",
  desktop: { version: "0.8.77", latest: "0.8.96", behind: true },
  canName: true,
  canRemove: true,
};
const card = {
  id: "local",
  about,
  stateLine: "Working on 1 session",
  name: laptop.name,
  kind: "Laptop",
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
  about: { ...about, key: "cloud", look: "cloud", kind: null, groups: [], canRemove: false },
  stateLine: "On",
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
// A second computer of the same person, off for three days: its own card.
const otherCard = {
  ...card,
  computer: "aaaaaaaa-1",
  about: { ...about, key: "aaaaaaaa-1", isNew: false },
  name: "old-laptop",
  online: false,
  takesWork: false,
  sessionsUnread: true,
  lastSeen: ago(3 * 86_400_000),
  sessions: [],
  sessionRows: [],
  reported: null,
  care: [],
};
const machines = {
  now: computePageNow({ work: workNow(null), ciJobs: [], ciRead: true, capacity: null }),
  role: "operator",
  others: [otherCard],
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
            import{MachineProfilePage}from'./src/components/compute/machine/MachineProfilePage';
            import{ComputeAiView}from'./src/components/machines/ComputeAiView';
            import{SpeedPanel}from'./src/components/machines/SpeedPanel';
            import{Laptop}from'lucide-react';
            window.stage={
              list:()=><MachinesView/>,
              profile:(p)=><MachineProfilePage key={p.id} machineKey={p.id}/>,
              ai:()=><ComputeAiView subscriptions={[{id:"1",name:"Example plan",status:"active"}]}/>,
              speed:()=><SpeedPanel/>,
              card:(p)=><MachineCardView m={p.card} icon={Laptop} onChange={()=>{}}/>,
              foot:(p)=><div style={{width:288}}><SidebarMachines collapsed={false}/></div>};`,
    routes: {
      "/api/v1/status": {
        status: {
          machines: [cloud, { ...laptop, computer: "laptop-one" }],
          computers: [
            { id: "laptop-one", name: "g-latitudee7470", on: true },
            { id: "laptop-two", name: "Second laptop", on: true },
            { id: "laptop-three", name: "Third laptop", on: false },
          ],
          readAt: now.toISOString(),
        },
      },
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
      await page.locator(".ui-mtile").first().waitFor();
      const list = (await page.locator("#app").innerText()).replace(/\s+/g, " ");
      // The machines come first, each by its name with on or off, then what runs.
      assert.ok(list.indexOf("Computers 2") < list.indexOf("Servers 1"));
      assert.ok(list.indexOf("Servers 1") < list.indexOf("Right now"));
      const tile = page.getByRole("region", { name: "g-latitudee7470" });
      const tileText = (await tile.innerText()).replace(/\s+/g, " ");
      assert.match(tileText, /Working on 1 session/);
      // The two numbers that matter, as measured; what it needs in a few words.
      assert.match(tileText, /Disk 6\.7 GB free of 233 GB/);
      assert.match(tileText, /Memory 13 GB free of 31 GB/);
      assert.match(tileText, /Disk 97% full, 6\.7 GB free$/);
      assert.doesNotMatch(tileText, /Swap|Claude/, "the rest is on its own page");
      assert.equal(
        await tile.getByRole("link").getAttribute("href"),
        "/compute/machines/legacy%3Alocal",
      );
      // Another computer says when it was last heard, in words.
      assert.match(list, /old-laptop Off · 3d ago/);
      // A reading not sent says so, and is no empty bar.
      assert.match(list, /Disk Not reported/);
      assert.ok((await page.locator(".ui-mrow-bar-missing").count()) >= 1);
      assert.equal(
        await page.getByRole("meter", { name: "Disk used" }).first().getAttribute("aria-valuenow"),
        "97",
      );
      assert.doesNotMatch(list, /Your computer|This computer|engine/i);
      // The whole card is the link: a tap on its middle opens the machine.
      assert.ok(
        await tile.evaluate((el) => {
          const box = el.getBoundingClientRect();
          el.scrollIntoView({ block: "center" });
          const now = el.getBoundingClientRect();
          return Boolean(
            document
              .elementFromPoint(now.x + box.width / 2, now.y + box.height / 2)
              ?.closest(".ui-mtile-link"),
          );
        }),
        `${view.name}: the middle of the card opens it`,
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
      assert.match(list, /GPUs/);
      assert.match(list, /none yet|Could add a GPU/);
      // Where work would go now: the rule's own sentence, and a job that waits
      // says so in words (docs/architecture/compute-many-machines.md, phase 0).
      const placed = page.locator('[data-placement="coding-session"]');
      await placed.waitFor();
      assert.match(await page.locator("body").innerText(), /Next work goes to/);
      assert.ok((await page.locator("[data-placement]").count()) >= 1);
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

      // ── One machine's page ────────────────────────────────────────────────
      await stage.mount(page, "profile", { id: "legacy:local" });
      await page.getByRole("button", { name: "Check AI tools now" }).waitFor();
      const profile = (await page.locator("#app").innerText()).replace(/\s+/g, " ");
      assert.match(profile, /Working on 1 session/);
      assert.match(profile, /Swap 96% used/);
      assert.match(profile, /Battery 61%, not plugged in/);
      assert.match(profile, /Processor Intel Core i5-6300U · 2 cores, 4 threads/);
      assert.match(profile, /Loki Desktop 0\.8\.77, 0\.8\.96 is out/);
      assert.match(profile, /Loki · Redesign .*Working/);
      assert.match(profile, /Codex/);
      assert.match(profile, /Paid by is how the tool is signed in/);
      assert.match(
        (await page.locator(".ui-mrow-session").first().getAttribute("href")) ?? "",
        /^\/terminal\?source=machine&tab=loki/,
      );
      assert.deepEqual(
        await smallTapTargets(page, ".ui-mrow-session, .ui-btn-primary, .ui-btn-secondary"),
        [],
      );
      const fits = () =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        );
      assert.ok(await fits(), `${view.name}: the profile does not scroll sideways`);
      if (walk12)
        await page.screenshot({
          path: path.join(walk12, `machine-profile-${view.name}.png`),
          fullPage: true,
        });
      // Removing asks first, and says what goes and what stays.
      const asked: string[] = [];
      await page.route("**/api/machines/legacy%3Alocal", (route) => {
        const req = route.request();
        asked.push(`${req.method()} ${req.postData() ?? ""}`.trim());
        return route.fulfill({ json: { ok: true } });
      });
      await page.getByRole("button", { name: "Remove this machine" }).click();
      await page.getByText(/Nothing on the machine itself is deleted/).waitFor();
      assert.deepEqual(asked, [], "nothing is removed by the first press");
      await page.getByRole("button", { name: "Cancel" }).click();
      // Its name is changed where it stands.
      await page.getByRole("button", { name: "Rename" }).click();
      await page.getByLabel(/^Name/).fill("Kitchen");
      assert.ok(await fits(), `${view.name}: the name field does not scroll sideways`);
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByRole("button", { name: "Rename" }).waitFor();
      assert.deepEqual(asked, ['PATCH {"name":"Kitchen","note":null}']);
      // Off, it keeps its page, and offers no check that nothing would answer.
      await stage.mount(page, "profile", { id: "aaaaaaaa-1" });
      await page.getByText("It is off. This is what it last said.").waitFor();
      assert.equal(await page.getByRole("button", { name: "Check AI tools now" }).count(), 0);
      assert.match(await page.locator("#app").innerText(), /Intel Core i5-6300U/);
      // One that is gone says so.
      await stage.mount(page, "profile", { id: "zzzzzzzz-9" });
      await page.getByText("This machine is not on your account").waitFor();

      await stage.mount(page, "ai", {});
      await page.getByText("Example plan", { exact: false }).waitFor();
      // Inference: every state ends in something to press, and Loki Cloud
      // says what it is and who can see it (G, 15 Dec 2026).
      const cloudTools = page.locator('[data-inference="cloud"]');
      assert.match(await cloudTools.innerText(), /No other account sees its sessions/);
      await cloudTools.getByRole("button", { name: "Check AI tools now" }).waitFor();
      await cloudTools.getByRole("link", { name: /^Open the terminal on / }).waitFor();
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

      if (view.width >= 1024) {
        await stage.mount(page, "foot", {});
        await page.locator(".ui-sidebar-machine").first().waitFor();
        const lines = await page.locator(".ui-sidebar-machine").allInnerTexts();
        assert.equal(
          await page.getByRole("link", { name: "Second laptop: On" }).getAttribute("href"),
          "/compute/machines/laptop-two",
        );
        assert.deepEqual(
          lines.map((l) => l.replace(/\s+/g, " ").trim()),
          [
            "Loki Cloud This computer is reporting, but Loki cannot send it work.",
            "g-latitudee7470 Working on 1 session",
            "Second laptop On",
            "Third laptop Off",
          ],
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
