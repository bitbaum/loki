/**
 * What is going on in a session stands beside it and in "What's going on?"
 * before Loki has answered anything (R68), at 390 and 1920.
 *
 * Run: npx tsx scripts/test/session-now-browser.ts
 */
import assert from "node:assert/strict";
import path from "node:path";
import { openStage, smallTapTargets } from "./lib/render-fixture";

const session = {
  id: "cloud:loki",
  tab: "loki",
  projectKey: "loki",
  machine: "cloud",
  provider: "claude",
  providerName: "Claude Code",
  liveness: "live_pty",
  state: "working",
  waitingReason: null,
  title: "Fix the reconnect loop",
  lastActivityAt: new Date(Date.now() - 12 * 60_000).toISOString(),
  activity: {
    startedAt: null,
    lastActivityAt: Date.now() - 12 * 60_000,
    lastAction: "Running the unit tests",
    stalled: true,
  },
};

async function main() {
  const stage = await openStage({
    label: "session-now",
    entry: `import { SessionDetails } from './src/components/terminal/SessionDetails';
      import { TerminalLokiRail } from './src/components/terminal/TerminalLokiRail';
      import { TerminalLokiSheet } from './src/components/terminal/TerminalExplain';
      window.stage = {
        details: ({ session }) => (
          <div style={{ width: 420, padding: 16 }}>
            <SessionDetails session={session} tool="Claude Code" onKey={() => {}} />
          </div>
        ),
        sheet: ({ session }) => (
          <TerminalLokiSheet onClose={() => {}}>
            <TerminalLokiRail presentation="sheet" project="Loki" tab="loki" runId={null}
              ptyState="live" projectId={null} canSwitchAgent={false} onSwitchAgent={() => {}}
              askOnly agent="claude" indexed={session} />
          </TerminalLokiSheet>
        ),
      };`,
    routes: {
      "machine=cloud&tab=loki": {
        ok: true,
        goingOn: {
          name: "Loki · Fix the reconnect loop",
          since: new Date(Date.now() - 40 * 60_000).toISOString(),
          sinceVisit: true,
          away: [
            {
              text: "Fix the list: finished. Change #12 is live.",
              href: "https://github.com/x/y/pull/12",
              at: new Date(Date.now() - 20 * 60_000).toISOString(),
            },
          ],
          awayMore: 0,
          fits: { text: "R2 The list. Phase 1. 1 of 4 items of the plan are proven.", href: "/x" },
          why: "Blocks R3.",
          next: [{ text: "R3 The page. Next in the PRD's order.", href: "/x" }],
          needs: [
            {
              text: "Claude Code asks you a question.",
              href: "/terminal?tab=loki",
              at: new Date().toISOString(),
            },
          ],
          health: [{ label: "Stalled", value: "Quiet for 12 minutes" }],
          unread: [],
          readAt: new Date().toISOString(),
        },
      },
    },
    modules: {
      "@/hooks/use-machine-names":
        "export const useMachineNames = () => ({ local: 'g-laptop', cloud: 'Loki Cloud' });",
    },
  });
  if (!stage) {
    console.log("session-now-browser: no Chromium here; skipped");
    return;
  }
  const walk = process.env.WALK_DIR;
  for (const [name, width, height] of [
    ["details", 1920, 1080],
    ["sheet", 390, 844],
  ] as const) {
    const page = await stage.page({ width, height, theme: "dark" });
    await stage.mount(page, name, { session });
    const line = page.locator(".ui-session-now");
    await line.waitFor();
    assert.equal(
      (await line.innerText()).replace(/\s+/g, " ").trim(),
      "Stalled. Last step: Running the unit tests. Look at it, or tell it to go on. Last active 12m ago.",
    );
    assert.equal(await page.getByText("Working", { exact: true }).count(), 0, "one state, not two");
    const box = (await line.boundingBox())!;
    assert.ok(box.x >= 0 && box.x + box.width <= width, `${name}: inside the screen`);
    // The whole answer, in place: open already in the sheet the person asked
    // for, one press away beside the session.
    if (name === "details")
      await page.getByRole("button", { name: "See everything about it" }).click();
    const full = page.getByTestId("session-going-on");
    await full.waitFor();
    for (const title of [
      "Needs you",
      "While you were away",
      "Where it fits",
      "What comes next",
      "Health",
    ])
      assert.equal(await full.getByRole("heading", { name: title }).count(), 1, title);
    await full.getByText("Why now: Blocks R3.").waitFor();
    assert.deepEqual(await smallTapTargets(page, "[data-testid=session-going-on] a"), []);
    const wide = await full.evaluate((el) => el.scrollWidth - el.clientWidth);
    assert.ok(wide <= 1, `${name}: nothing runs out of the side`);
    if (walk) await page.screenshot({ path: path.join(walk, `now-${name}-${width}.png`) });
    await page.close();
  }
  await stage.close();
  console.log("session-now-browser: ok");
}
void main();
