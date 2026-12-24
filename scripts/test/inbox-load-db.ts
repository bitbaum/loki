/**
 * The Inbox's loader against a real database (redesign PRD 6.3, R8): what a
 * visitor filed, what a run failed at and what waits for a yes all arrive as
 * one list with one count, for the account they belong to and nobody else.
 *
 * Only against a scratch database it was pointed at on purpose:
 *   TEST_DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… npx tsx scripts/test/inbox-load-db.ts
 */
import assert from "node:assert/strict";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";
import { isRealPage } from "./lib/real-route";

const target = process.env.TEST_DATABASE_URL;
if (!target || !isScratchDatabase(target)) {
  console.log(
    "inbox-load-db: SKIP — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main() {
  const { ensureFixtureWorld } = await import("../prd-fixture-accounts");
  const { db } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { orchestrationRuns, siteFeedback, actions, pendingCommands, alerts } =
    await import("@/db/schema");
  const { createOrchestrationRun } = await import("@/db/queries/orchestration-runs");
  const { ORCH_STATE } = await import("@/lib/orchestration");
  const { loadInbox } = await import("@/lib/inbox/list-load");
  const { loadMorningBrief } = await import("@/lib/inbox/morning-brief-load");

  const world = await ensureFixtureWorld("fixture-password-for-tests");
  const owner = world.accounts.owner;
  const now = Date.now();
  const H = 3_600_000;

  for (const table of [orchestrationRuns, siteFeedback, actions, pendingCommands, alerts]) {
    await db.delete(table).where(eq(table.userId, owner));
  }

  // A visitor's report, three days old, and one nineteen days old.
  const report = (suggestion: string, daysAgo: number) =>
    db.insert(siteFeedback).values({
      userId: owner,
      projectId: world.ownerProjectId,
      suggestion,
      page: "/contact",
      status: "new",
      source: "visitor",
      createdAt: new Date(now - daysAgo * 24 * H),
    });
  await report("The opening hours are wrong.", 3);
  await report("An old note about the footer.", 19);

  // Two runs that ran out of time, after one that worked.
  const run = async (outcome: "timeout" | "success", hoursAgo: number) => {
    const created = await createOrchestrationRun({
      userId: owner,
      projectId: world.ownerProjectId,
      adapter: "claude",
      intent: "custom",
      state: ORCH_STATE.CLOSED,
      projectKey: "loki",
      projectPath: "/tmp/fixture/loki",
      payload: {
        projectId: world.ownerProjectId,
        projectKey: "loki",
        projectPath: "/tmp/fixture/loki",
      },
    });
    await db
      .update(orchestrationRuns)
      .set({
        outcome,
        startedAt: new Date(now - hoursAgo * H),
        finishedAt: new Date(now - hoursAgo * H + 600_000),
      })
      .where(eq(orchestrationRuns.id, created.id));
  };
  await run("success", 9);
  await run("timeout", 5);
  await run("timeout", 2);

  // No machine has reported for this account: another test may have left one.
  const { runtimeSnapshots } = await import("@/db/schema");
  await db.delete(runtimeSnapshots).where(eq(runtimeSnapshots.userId, owner));

  const inbox = await loadInbox(owner, now);
  assert.deepEqual(inbox.unread, [], "every source was read");
  assert.equal(inbox.total, 3);
  assert.equal(
    inbox.headline,
    "3 decisions wait for you: 2 from the last 2 weeks, 1 older. Each line is one.",
  );
  assert.deepEqual(
    inbox.recent.map((g) => [g.id, g.rows.map((r) => r.text)]),
    [
      ["visitor-reports", ["The opening hours are wrong."]],
      ["failed-runs", ["2 runs ran out of time. Run it again or put it away."]],
    ],
  );
  assert.deepEqual(
    inbox.older.map((r) => r.text),
    ["An old note about the footer."],
  );
  // A report opens on the Feedback page, on its project, with its sheet
  // open. (There is no page per report: the address this asserted before,
  // /feedback/<id>, led nowhere.) And every link of the list is a real page.
  assert.match(
    inbox.recent[0]!.rows[0]!.href,
    /^\/inbox\/reports\?project=[^&]+&focus=[0-9a-f-]{36}$/,
  );
  for (const row of [...inbox.recent.flatMap((g) => g.rows), ...inbox.older]) {
    assert.ok(isRealPage(row.href), `${row.href} is a page that exists`);
  }

  // A machine that crossed a limit is one more line, in its own last group
  // (PRD 7.3.1 point 4): a computer whose disk is 97% full.
  await db.insert(runtimeSnapshots).values({
    userId: owner,
    channel: "local",
    openTabs: [],
    panes: [],
    observedAt: new Date(now - 20_000),
    runnerVersion: "0.8.77",
    machine: {
      hostname: "g-latitudee7470",
      memTotalMb: 31_900,
      memAvailableMb: 13_300,
      diskTotalMb: 233 * 1024,
      diskFreeMb: 6.7 * 1024,
    } as never,
  });
  const { runnerPresence } = await import("../../src/db/schema/runner-presence");
  try {
    // It reports, and its live connection is down: that is what its line
    // says first, because nothing sent to it arrives (R10.1; 11 Dec 2026).
    const deaf = await loadInbox(owner, now);
    assert.match(
      deaf.recent.find((g) => g.id === "machines")!.rows[0]!.text,
      /^g-latitudee7470 reports but is not connected: what is typed or sent to it from Loki does not arrive\./,
    );
    // Connected: its line is what it needs.
    await db
      .insert(runnerPresence)
      .values({
        userId: owner,
        connected: true,
        connectionCount: 1,
        localConnected: true,
        localConnectionCount: 1,
      })
      .onConflictDoUpdate({
        target: runnerPresence.userId,
        set: { connected: true, connectionCount: 1, localConnected: true, localConnectionCount: 1 },
      });
    const withMachine = await loadInbox(owner, now);
    assert.equal(withMachine.total, 4);
    const machines = withMachine.recent.find((g) => g.id === "machines");
    assert.ok(machines, "the Machines group is there");
    assert.equal(withMachine.recent.at(-1)!.id, "machines", "and it is the last group");
    assert.equal(machines!.rows.length, 1);
    assert.equal(machines!.rows[0]!.who, "g-latitudee7470");
    assert.match(machines!.rows[0]!.text, /^Disk 97% full, 6\.7 GB free/);
    assert.equal(machines!.rows[0]!.href, "/compute");
  } finally {
    await db.delete(runtimeSnapshots).where(eq(runtimeSnapshots.userId, owner));
    await db.delete(runnerPresence).where(eq(runnerPresence.userId, owner));
  }

  // A session stopped at a permission question is a line until it is answered (R56).
  try {
    await db.insert(runtimeSnapshots).values({
      userId: owner,
      channel: "cloud",
      openTabs: ["loki"],
      panes: [{ tab: "loki", paneIndex: 0, agentId: "codex", waiting: "permission" } as never],
      observedAt: new Date(now - 5_000),
      runnerVersion: "0.8.93",
    });
    const asked = await loadInbox(owner, now);
    const approvals = asked.recent.find((g) => g.id === "approvals");
    assert.equal(approvals?.rows.length, 1);
    assert.match(approvals!.rows[0]!.text, /asks for your permission to go on\.$/);
    assert.match(approvals!.rows[0]!.href, /^\/terminal\?/);
  } finally {
    await db.delete(runtimeSnapshots).where(eq(runtimeSnapshots.userId, owner));
  }

  // Nobody else's: the first-time person, on nothing, has an empty Inbox.
  const stranger = await loadInbox(world.accounts["first-time"], now);
  assert.equal(stranger.total, 0);
  assert.equal(stranger.headline, "Nothing needs you.");

  // The brief reads the same database without failing, and says only what it has.
  const brief = await loadMorningBrief(owner, new Date(now));
  assert.ok(Array.isArray(brief.lines));
  assert.ok(brief.lines.every((l) => l.text.length > 0));

  console.log("inbox-load-db: ok (3 decisions for the owner, none for a stranger)");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
