/**
 * Cancelling a run against a real database (R73): a cancelled command can
 * never be claimed, offered for Retry or sent again, and nobody can cancel
 * somebody else's.
 *
 * Only against a scratch database it was pointed at on purpose:
 *   TEST_DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… npx tsx scripts/test/run-cancel-db.ts
 */
import assert from "node:assert/strict";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

const target = process.env.TEST_DATABASE_URL;
if (!target || !isScratchDatabase(target)) {
  console.log(
    "run-cancel-db: SKIP — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main() {
  const { ensureFixtureWorld } = await import("../prd-fixture-accounts");
  const { db } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { orchestrationRuns, pendingCommands } = await import("@/db/schema");
  const { createOrchestrationRun, getOrchestrationRunById } =
    await import("@/db/queries/orchestration-runs");
  const commands = await import("@/db/queries/pending-commands");
  const cancel = await import("@/db/queries/run-cancel");
  const { ORCH_STATE } = await import("@/lib/orchestration");

  const world = await ensureFixtureWorld("fixture-password-for-tests");
  const owner = world.accounts.owner;
  const stranger = world.accounts["first-time"];
  await db.delete(pendingCommands).where(eq(pendingCommands.userId, owner));
  await db.delete(orchestrationRuns).where(eq(orchestrationRuns.userId, owner));

  const queue = async (held?: string) => {
    const run = await createOrchestrationRun({
      userId: owner,
      projectId: world.ownerProjectId,
      adapter: "claude",
      intent: "custom",
      state: ORCH_STATE.WAITING,
      projectKey: "loki",
      projectPath: "/tmp/fixture/loki",
      payload: { projectKey: "loki", projectPath: "/tmp/fixture/loki" },
    });
    const [command] = await db
      .insert(pendingCommands)
      .values({
        userId: owner,
        type: "dispatch",
        payload: {
          tab: "loki",
          prompt: "x",
          runId: run.id,
          ...(held ? { heldReason: held } : {}),
        } as never,
      })
      .returning();
    return { runId: run.id, commandId: command!.id };
  };

  const a = await queue("no place (swap-full: 70% used)");
  const b = await queue();
  const reasons = await cancel.queuedRunReasons(owner, [a.runId, b.runId]);
  assert.match(reasons.get(a.runId)!, /memory pressure/);
  assert.equal(reasons.get(b.runId), null);
  assert.equal((await cancel.queuedRunReasons(stranger, [a.runId])).size, 0);

  // Somebody else's id does nothing.
  assert.equal(await cancel.cancelQueuedCommandsOfRun(stranger, a.runId), 0);
  assert.equal(await cancel.closeRunCancelled(stranger, a.runId), false);

  assert.equal(await cancel.cancelQueuedCommandsOfRun(owner, a.runId), 1);
  assert.equal(await cancel.runIsStarting(owner, a.runId), false);
  assert.equal(await cancel.closeRunCancelled(owner, a.runId), true);
  assert.equal(await cancel.closeRunCancelled(owner, a.runId), false, "only once");
  assert.equal((await getOrchestrationRunById(owner, a.runId))?.outcome, "user_abort");
  assert.equal(await commands.retryFailedCommand(owner, a.commandId), null, "never sent again");
  assert.deepEqual(await commands.getRecentFailedCommands([owner]), [], "and no failure");

  // The next claim is the other run's, and then there is nothing left.
  const claimed = await commands.claimNextPendingCommand([owner], ["dispatch"]);
  assert.equal(claimed?.id, b.commandId);
  assert.equal(await commands.claimNextPendingCommand([owner], ["dispatch"]), null);
  assert.equal(await cancel.runIsStarting(owner, b.runId), true);
  assert.equal(await cancel.cancelQueuedCommandsOfRun(owner, b.runId), 0, "a computer has it");
  assert.equal((await cancel.queuedRunReasons(owner, [b.runId])).size, 0);

  // "Stop waiting" takes the row out for good too, and Retry may send it again.
  await db.delete(pendingCommands).where(eq(pendingCommands.userId, owner));
  const c = await queue();
  await db
    .update(pendingCommands)
    .set({ createdAt: new Date(Date.now() - 600_000) })
    .where(eq(pendingCommands.id, c.commandId));
  assert.equal((await commands.stopWaitingOnStalledCommands(owner)).length, 1);
  assert.equal(await commands.claimNextPendingCommand([owner], ["dispatch"]), null);
  assert.ok(await commands.retryFailedCommand(owner, c.commandId));

  // What the router learns from (R93): delivered runs that ended by themselves,
  // this account's only. The cancelled ones above are not evidence.
  const { routingOutcomeCounts } = await import("@/db/queries/routing-evidence");
  for (const outcome of ["success", "success", "error", "user_abort"] as const) {
    const { runId } = await queue();
    await db
      .update(orchestrationRuns)
      .set({
        outcome,
        finishedAt: new Date(),
        payload: {
          projectKey: "loki",
          projectPath: "/tmp/fixture/loki",
          model: "opus",
          workClass: "hard",
          deliveredAt: new Date().toISOString(),
        },
      })
      .where(eq(orchestrationRuns.id, runId));
  }
  assert.deepEqual(await routingOutcomeCounts(owner), [
    { workClass: "hard", aiTool: "claude", model: "opus", results: 3, passed: 2 },
  ]);
  assert.deepEqual(await routingOutcomeCounts(stranger), []);

  // The same session started twice while it waits for a place: one start, with
  // the newer choice, the first one's task and its place in line (R76).
  const { enqueueLaunchAgentCommand, holdCommandForSlot } =
    await import("@/db/queries/pending-commands");
  const start = { tab: "loki~8ff7d94e", channel: "cloud" as const, dir: "/tmp/fixture/loki" };
  const first = await enqueueLaunchAgentCommand(owner, {
    ...start,
    agent: "claude",
    worktreeDir: "/tmp/fixture/kept",
    initialPrompt: "Fix the header",
  });
  assert.equal(await holdCommandForSlot(first, owner, "swap is full"), true);
  const second = await enqueueLaunchAgentCommand(owner, { ...start, agent: "codex" });
  assert.equal(second, first, "one start, not two");
  const [merged] = await db.select().from(pendingCommands).where(eq(pendingCommands.id, first));
  const kept = merged!.payload as Record<string, unknown>;
  assert.equal(kept.agent, "codex");
  assert.equal(kept.initialPrompt, "Fix the header");
  assert.equal(kept.worktreeDir, undefined, "the newer choice of folder");
  assert.equal(kept.heldReason, "swap is full");
  assert.notEqual(await enqueueLaunchAgentCommand(stranger, { ...start, agent: "codex" }), first);
  const elsewhere = { ...start, channel: "local" as const, agent: "codex" };
  assert.notEqual(await enqueueLaunchAgentCommand(owner, elsewhere), first, "another computer");
  await db
    .update(pendingCommands)
    .set({ claimedAt: new Date() })
    .where(eq(pendingCommands.id, first));
  assert.notEqual(await enqueueLaunchAgentCommand(owner, { ...start, agent: "codex" }), first);

  await db.delete(pendingCommands).where(eq(pendingCommands.userId, stranger));
  await db.delete(pendingCommands).where(eq(pendingCommands.userId, owner));
  await db.delete(orchestrationRuns).where(eq(orchestrationRuns.userId, owner));
  console.log("run-cancel-db: ok");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
