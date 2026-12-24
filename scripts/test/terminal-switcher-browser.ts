/**
 * The terminal's session list in a real browser (redesign PRD 6.5.1 point 4,
 * item R10.3): what `claude agents` shows, one action away. Every session,
 * in the same row the sidebar has, the ones Loki did not start included.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R10 npx tsx scripts/test/terminal-switcher-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";

const base = {
  machine: "local",
  waitingReason: null,
  model: null,
  runId: null,
  lastOutputAt: null,
  children: null,
  heavyLockSince: null,
  heavyLockWaitSince: null,
  keptOpen: null,
  providerAuth: "signed in",
  lastActivityAt: "2026-12-13T08:00:00.000Z",
};
const sessions = [
  {
    ...base,
    id: "local:shop",
    tab: "shop~11111111",
    projectKey: "corner-shop",
    folder: "/home/g/.loki/worktrees/corner-shop/11111111-2222-4333-8444-555555555555",
    provider: "claude",
    providerName: "Claude Code",
    origin: "loki_pty",
    liveness: "live_pty",
    state: "waiting",
    title: "The checkout",
    sessionId: "a",
    openUrl: "/terminal?tab=shop~11111111",
  },
  {
    ...base,
    id: "local:old",
    tab: "shop~22222222",
    projectKey: "corner-shop",
    folder: "/home/g/.loki/worktrees/corner-shop/22222222",
    provider: "claude",
    providerName: "Claude Code",
    origin: "loki_pty",
    liveness: "ended_resumable",
    state: "idle",
    title: "Receipts by mail",
    sessionId: "b",
    openUrl: null,
  },
  {
    ...base,
    id: "machine:local:claude:c",
    tab: null,
    projectKey: "notes",
    folder: "/home/g/notes",
    provider: "claude",
    providerName: "Claude Code",
    origin: "machine_reported",
    liveness: "ended_resumable",
    state: "working",
    title: "weekly notes",
    sessionId: "c",
    openUrl: null,
  },
  {
    ...base,
    id: "machine:local:codex:pid:5100",
    tab: null,
    projectKey: "corner-shop",
    folder: "/home/g/dev/corner-shop",
    provider: "codex",
    providerName: "Codex",
    origin: "machine_reported",
    liveness: "ended_resumable",
    state: "idle",
    title: null,
    sessionId: null,
    openUrl: null,
  },
];
const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stage = await openStage({
    label: "terminal-switcher",
    entry: `import{TerminalSessionList}from'./src/components/terminal/TerminalSessionList';
            window.opened=[];
            window.stage={list:(p)=><div className="min-h-screen p-3"><TerminalSessionList sessions={p.sessions} onOpen={(s)=>window.opened.push(s.id)} onChanged={()=>{}}/></div>};`,
    routes: {},
    modules: {
      "@/hooks/use-machine-names":
        "export const useMachineNames = () => ({ local: 'g-laptop', cloud: 'Loki Cloud' });",
    },
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" },
    ];
    for (const view of views) {
      const page = await stage.page(view);
      await stage.mount(page, "list", { sessions });
      // The chip says the one thing that matters most.
      const chip = page.getByRole("button", { name: /asking you|open/ });
      await chip.waitFor();
      await chip.click();
      const list = page.getByRole("region", { name: "Sessions", exact: true });
      await list.waitFor();
      const text = (await list.innerText()).replace(/\s+/g, " ");
      // Open now: AI tool, model and state, and what it needs. Where it runs is a mark.
      assert.match(
        text,
        /Open now .*The checkout Claude · model unknown · Asking you It stopped to ask you something\./,
      );
      assert.ok(await list.getByRole("img", { name: "g-laptop" }).first().isVisible());
      // Ended ones are one press away, with the folder that tells them apart.
      await list.getByRole("button", { name: "Earlier · 1" }).click();
      const earlier = list.getByRole("region", { name: "Earlier sessions" });
      assert.match(
        (await earlier.innerText()).replace(/\s+/g, " "),
        /Receipts by mail.* Claude · …\/corner-shop\/22222222 .* Resume/,
      );
      // Started outside Loki: closed, listed as reported, nothing to press.
      const outside = list.locator("details");
      assert.equal(await outside.getByText("weekly notes").isVisible(), false);
      await outside.getByText("Started outside Loki · 2").click();
      const theirs = (await outside.innerText()).replace(/\s+/g, " ");
      assert.match(theirs, /weekly notes Claude · model unknown · Working/);
      assert.match(theirs, /Codex · model unknown · Ready/);
      assert.match(
        theirs,
        /Listed as their AI tool reports them\. They cannot be opened here yet\./,
      );
      assert.equal(
        await outside.getByRole("button").count(),
        0,
        "no button on a session Loki cannot open",
      );
      // A long folder is cut at its start, so the worktree's own name shows; nothing scrolls sideways.
      assert.equal(
        await page.evaluate(
          "document.documentElement.scrollWidth > document.documentElement.clientWidth",
        ),
        false,
        `${view.name}: no sideways scroll`,
      );
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({ path: path.join(WALK_DIR, `sessions-${view.name}.png`) });
      }
      // Open switches to it.
      await list.getByRole("button", { name: /The checkout/ }).click();
      assert.deepEqual(await page.evaluate("window.opened"), ["local:shop"]);
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();
    }
    // Only sessions from outside: the list is still there to be read.
    const page = await stage.page({ width: 390, height: 844, theme: "dark" });
    await stage.mount(page, "list", { sessions: sessions.slice(2) });
    await page.getByRole("button", { name: "Sessions", exact: true }).waitFor();
    await page.close();
  } finally {
    await stage.close();
  }
  // The list is drawn in the browser: it must not load the server's list of AI
  // tools (it reads the machine's files). That the stage could bundle it at
  // all is the proof; this names the reason.
  assert.doesNotMatch(
    fs.readFileSync("src/components/terminal/TerminalSessionList.tsx", "utf8"),
    /prd-build\/tool-name|provider-inventory/,
  );
  console.log("terminal-switcher-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
