/**
 * The PRD watchdog end to end, against a real database (redesign PRD 0A.2,
 * R0.5): a run marked as a PRD build whose session is gone is planned for a
 * resume, then resumed in its own folder and conversation, and the run that
 * stalled is closed with where it continues. Nothing here is mocked but the
 * runner: no machine picks the queued command up.
 *
 * Only against a scratch database it was pointed at on purpose:
 *   TEST_DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… npx tsx scripts/test/prd-watchdog-db.ts
 */
import assert from "node:assert/strict";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

const target = process.env.TEST_DATABASE_URL;
if (!target || !isScratchDatabase(target)) {
  console.log(
    "prd-watchdog-db: SKIP — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main() {
  const { ensureFixtureWorld } = await import("../prd-fixture-accounts");
  const { db } = await import("@/db");
  const { eq, and, desc } = await import("drizzle-orm");
  const {
    orchestrationRuns,
    runtimeSnapshots,
    runnerPresence,
    pendingCommands,
    runEvents,
    alerts,
  } = await import("@/db/schema");
  const { createOrchestrationRun } = await import("@/db/queries/orchestration-runs");
  const { runPrdWatchdog } = await import("@/lib/prd-build/watch-run");
  const { ORCH_STATE } = await import("@/lib/orchestration");

  const world = await ensureFixtureWorld("fixture-password-for-tests");
  const userId = world.accounts.owner;
  const now = Date.now();
  const MIN = 60_000;

  // A clean slate for this account's runs, so the test can run twice.
  await db.delete(orchestrationRuns).where(eq(orchestrationRuns.userId, userId));
  await db.delete(pendingCommands).where(eq(pendingCommands.userId, userId));
  await db.delete(alerts).where(eq(alerts.userId, userId));

  // Loki Cloud is on and connected, with no session open on it.
  await db.delete(runtimeSnapshots).where(eq(runtimeSnapshots.userId, userId));
  await db.insert(runtimeSnapshots).values({
    userId,
    channel: "cloud",
    openTabs: [],
    panes: [],
    observedAt: new Date(now),
    runnerVersion: "box-0.8.77",
  });
  await db
    .insert(runnerPresence)
    .values({
      userId,
      connected: true,
      cloudConnected: true,
      connectionCount: 1,
      cloudConnectionCount: 1,
    })
    .onConflictDoUpdate({
      target: runnerPresence.userId,
      set: { connected: true, cloudConnected: true },
    });

  // The run that froze: started an hour ago, a PRD build, still open.
  const stalled = await createOrchestrationRun({
    userId,
    projectId: world.ownerProjectId,
    adapter: "claude",
    intent: "custom",
    state: ORCH_STATE.RUNNING,
    projectKey: "loki",
    projectPath: "/tmp/fixture/loki",
    payload: {
      projectId: world.ownerProjectId,
      projectKey: "loki",
      projectPath: "/tmp/fixture/loki",
      oneOffChannel: "cloud",
      lastProgressAt: new Date(now - 20 * MIN).toISOString(),
      prdBuild: { slug: "loki-redesign", tab: "loki", item: "R12", step: "the machine list" },
    },
  });
  await db
    .update(orchestrationRuns)
    .set({ startedAt: new Date(now - 60 * MIN) })
    .where(eq(orchestrationRuns.id, stalled.id));

  // First look: it plans the resume and says so on the run.
  const first = await runPrdWatchdog(now);
  assert.deepEqual(first.planned, ["loki-redesign R12"]);
  assert.deepEqual(first.resumed, []);
  const [planned] = await db
    .select({ payload: orchestrationRuns.payload, finishedAt: orchestrationRuns.finishedAt })
    .from(orchestrationRuns)
    .where(eq(orchestrationRuns.id, stalled.id));
  assert.equal(planned!.finishedAt, null, "a planned resume closes nothing");
  assert.equal(planned!.payload!.prdBuild!.nextAt, now + MIN);
  assert.match(planned!.payload!.prdBuild!.nextWhy ?? "", /Resuming on .* in 1 min \(try 1 of 3\)/);

  // A look before it is due does nothing.
  const early = await runPrdWatchdog(now + 30_000);
  assert.deepEqual([early.planned, early.resumed, early.paused], [[], [], []]);

  // Due: the session is reopened and the stalled run closed.
  const due = await runPrdWatchdog(now + 5 * MIN);
  assert.deepEqual(due.resumed, ["loki-redesign R12"], JSON.stringify(due));
  const runs = await db
    .select()
    .from(orchestrationRuns)
    .where(eq(orchestrationRuns.userId, userId))
    .orderBy(desc(orchestrationRuns.createdAt));
  assert.equal(runs.length, 2);
  const old = runs.find((r) => r.id === stalled.id)!;
  const next = runs.find((r) => r.id !== stalled.id)!;
  assert.ok(old.finishedAt, "the stalled run is closed");
  assert.equal(old.outcome, "partial");
  assert.equal(old.payload!.resumedAs, next.id);
  assert.equal(next.finishedAt, null);
  assert.equal(next.payload!.resumeOf, stalled.id);
  assert.deepEqual(next.payload!.prdBuild!.resumes, [now + 5 * MIN], "one try is counted");
  assert.equal(next.payload!.prdBuild!.item, "R12");

  // The runner is asked to resume in place, with a prompt that says what happened.
  const [command] = await db
    .select()
    .from(pendingCommands)
    .where(and(eq(pendingCommands.userId, userId)));
  const sent = command!.payload as Record<string, unknown>;
  assert.equal(sent.resume, true);
  assert.equal(sent.tab, "loki");
  assert.match(String(sent.prompt), /resuming item R12 of a PRD build/);
  assert.match(String(sent.prompt), /the machine list/);
  assert.match(String(sent.prompt), /pull request into `main` that is not a draft/);
  assert.doesNotMatch(String(sent.prompt), /enable auto-merge/);

  // Both runs say what the watchdog did; nobody was alerted.
  const events = await db.select().from(runEvents).where(eq(runEvents.userId, userId));
  const watchdog = events.filter((e) => e.kind === "watchdog").map((e) => e.detail?.action);
  assert.deepEqual(watchdog.sort(), ["planned", "resumed"]);
  assert.equal((await db.select().from(alerts).where(eq(alerts.userId, userId))).length, 0);

  // Three tries used: the next stall pauses it and tells the owner once.
  await db
    .update(orchestrationRuns)
    .set({
      payload: {
        ...next.payload!,
        prdBuild: {
          ...next.payload!.prdBuild!,
          resumes: [now + 5 * MIN, now + 12 * MIN, now + 30 * MIN],
        },
      },
    })
    .where(eq(orchestrationRuns.id, next.id));
  const spent = await runPrdWatchdog(now + 50 * MIN);
  assert.deepEqual(spent.paused, ["loki-redesign R12"], JSON.stringify(spent));
  const again = await runPrdWatchdog(now + 55 * MIN);
  assert.deepEqual(again.paused, [], "told once; no second message five minutes later");
  const told = await db.select().from(alerts).where(eq(alerts.userId, userId));
  assert.equal(told.length, 1);
  assert.equal(told[0]!.type, "prd_build_paused");
  assert.match(told[0]!.description ?? "", /R12 is paused/);

  console.log("prd-watchdog-db: ok (planned, resumed, paused once)");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
