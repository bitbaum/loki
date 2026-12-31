/**
 * Who is handed a command, against a real database.
 *
 * A command that names a computer goes to that computer alone. A command
 * whose reply was lost on the way goes back to the process that claimed it,
 * at once, and to nobody else. What a process is handling is never handed to
 * it twice, and what was answered never comes back. A session start that
 * waits for one computer is not rewritten for another.
 *
 * Only against a scratch database it was pointed at on purpose:
 *   TEST_DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… npx tsx scripts/test/command-claim-db.ts
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";

const target = process.env.TEST_DATABASE_URL;
if (!target || !isScratchDatabase(target)) {
  console.log(
    "command-claim-db: SKIP — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main() {
  const { ensureFixtureWorld } = await import("../prd-fixture-accounts");
  const { db } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { pendingCommands } = await import("@/db/schema");
  const commands = await import("@/db/queries/pending-commands");

  const world = await ensureFixtureWorld("fixture-password-for-tests");
  const owner = world.accounts.owner;
  const stranger = world.accounts["first-time"];
  await db.delete(pendingCommands).where(eq(pendingCommands.userId, owner));
  await db.delete(pendingCommands).where(eq(pendingCommands.userId, stranger));

  // Two computers of one person, two processes on the first.
  const A = "aaaaaaaa-0000-4000-8000-00000000000a";
  const B = "bbbbbbbb-0000-4000-8000-00000000000b";
  const onA = randomUUID();
  const alsoOnA = randomUUID();
  const onB = randomUUID();

  const queue = async (type: string, payload: Record<string, unknown>) => {
    const [row] = await db
      .insert(pendingCommands)
      .values({ userId: owner, type, payload: { channel: "local", ...payload } as never })
      .returning();
    return row!.id;
  };
  const row = async (id: string) => {
    const [found] = await db.select().from(pendingCommands).where(eq(pendingCommands.id, id));
    return found!;
  };
  const poll = async (
    machine: string | undefined,
    poller?: string,
    holding: string[] = [],
    user = owner,
  ) =>
    (
      await commands.claimNextPendingCommand(
        [user],
        undefined,
        "local",
        undefined,
        machine,
        false,
        poller ? { poller, holding } : undefined,
      )
    )?.id ?? null;

  // A terminal asked for on computer A.
  const shell = await queue("open_shell", { machineId: A, tab: "loki-shell-000000a1" });
  assert.equal(await poll(B, onB), null, "another computer of the same person is not handed it");
  assert.equal(await poll(undefined), null, "nor an older app that names no computer");
  assert.equal(await poll(A, randomUUID(), [], stranger), null, "nor anybody else's account");
  assert.equal(await poll(A, onA), shell, "the computer it names takes it");
  const taken = (await row(shell)).payload as Record<string, unknown>;
  assert.equal(taken.takenBy, A);
  assert.equal(taken.takenByPoller, onA);

  // The reply that carried it never arrived.
  assert.equal(await poll(A, alsoOnA), null, "another process on that computer is not handed it");
  assert.equal(await poll(B, onB), null, "another computer still is not");
  assert.equal(await poll(A), null, "an app that does not say which process it is waits as before");
  const before = (await row(shell)).claimedAt!.getTime();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(await poll(A, onA), shell, "the process that claimed it is handed it again at once");
  assert((await row(shell)).claimedAt!.getTime() > before, "its lease counts from this hand-over");

  // It arrived this time and is being handled.
  assert.equal(await poll(A, onA, [shell]), null, "what is in hand is not handed over twice");
  const screen = await queue("remote_start", {
    machineId: A,
    sessionId: randomUUID(),
    permission: "view",
  });
  assert.equal(await poll(A, onA, [shell]), screen, "the next command comes while one is in hand");
  assert.equal(await poll(A, onA, [shell, screen]), null);

  // Answered: it never comes back, in hand or not.
  assert.equal(await commands.markCommandExecuted(shell, owner, { ok: true }), true);
  assert.equal(await poll(A, onA, [screen]), null);
  assert.equal(await commands.markCommandExecuted(screen, owner, { ok: true }), true);
  assert.equal(await poll(A, onA), null, "an answered command is not handed over again");

  // Ending that shell is a command for the computer it is on, wherever the
  // start came to rest: named in the start, or taken by that computer.
  assert.equal(await commands.shellComputer(owner, "loki-shell-000000a1"), A);
  assert.equal(await commands.shellComputer(owner, "loki-shell-00000000"), null);
  assert.equal(await commands.shellComputer(stranger, "loki-shell-000000a1"), null);
  const close = await commands.enqueueTabCommand(owner, "close_tab", {
    tab: "loki-shell-000000a1",
    channel: "local",
    machineId: (await commands.shellComputer(owner, "loki-shell-000000a1")) ?? undefined,
  });
  assert.equal(await poll(B, onB), null, "the other computer is not handed the close");
  assert.equal(await poll(A, onA), close);
  await commands.markCommandExecuted(close, owner, { ok: true });

  // A lease that ran out: the process died with the command. Whoever asks
  // next on that computer takes it, and from then on it is theirs alone.
  const orphan = await queue("open_shell", { machineId: A, tab: "loki-shell-000000a2" });
  assert.equal(await poll(A, onA), orphan);
  await db
    .update(pendingCommands)
    .set({ claimedAt: new Date(Date.now() - 5 * 60_000) })
    .where(eq(pendingCommands.id, orphan));
  assert.equal(await poll(B, onB), null, "a lapsed lease does not move it to another computer");
  assert.equal(await poll(A, alsoOnA), orphan, "the next process on its computer takes it");
  assert.equal(((await row(orphan)).payload as Record<string, unknown>).takenByPoller, alsoOnA);
  assert.equal(await poll(A, onA), null, "the process that lost it is not handed it again");
  assert.equal(await poll(A, alsoOnA), orphan, "the one that holds the claim now is");
  await commands.markCommandExecuted(orphan, owner, { ok: true });

  // A command for any computer, taken by an app that says neither which
  // computer nor which process: as before, once.
  const anywhere = await queue("open_shell", { tab: "loki-shell-000000a3" });
  assert.equal(await poll(undefined), anywhere);
  assert.equal(await poll(undefined), null);
  const plain = (await row(anywhere)).payload as Record<string, unknown>;
  assert.equal(plain.takenBy, undefined);
  assert.equal(plain.takenByPoller, undefined);
  await commands.markCommandExecuted(anywhere, owner, { ok: true });
  // A start that named no computer and was taken by B: its shell is on B.
  const roaming = await queue("open_shell", { tab: "loki-shell-000000a4" });
  assert.equal(await commands.shellComputer(owner, "loki-shell-000000a4"), null, "not taken yet");
  assert.equal(await poll(B, onB), roaming);
  assert.equal(await commands.shellComputer(owner, "loki-shell-000000a4"), B);
  await commands.markCommandExecuted(roaming, owner, { ok: true });

  // The same tab on another computer is another session: a start that waits
  // for A is not rewritten for B, and does not lose its computer.
  const start = { tab: "loki", channel: "local" as const, dir: "/tmp/fixture/loki" };
  const forA = await commands.enqueueLaunchAgentCommand(owner, {
    ...start,
    machineId: A,
    agent: "claude",
    initialPrompt: "Fix the header",
  });
  const forB = await commands.enqueueLaunchAgentCommand(owner, {
    ...start,
    machineId: B,
    agent: "claude",
  });
  assert.notEqual(forB, forA, "a start for another computer is its own start");
  const forAny = await commands.enqueueLaunchAgentCommand(owner, { ...start, agent: "claude" });
  assert.notEqual(forAny, forA, "a start for any computer does not take A's place");
  assert.notEqual(forAny, forB);
  assert.equal(((await row(forA)).payload as Record<string, unknown>).machineId, A);
  assert.equal(((await row(forB)).payload as Record<string, unknown>).machineId, B);
  assert.equal(((await row(forAny)).payload as Record<string, unknown>).machineId, undefined);
  // The same computer asked twice is still one start, with the newer choice.
  const againForA = await commands.enqueueLaunchAgentCommand(owner, {
    ...start,
    machineId: A,
    agent: "codex",
  });
  assert.equal(againForA, forA, "one start per computer, not two");
  const merged = (await row(forA)).payload as Record<string, unknown>;
  assert.equal(merged.agent, "codex");
  assert.equal(merged.machineId, A);
  assert.equal(merged.initialPrompt, "Fix the header");

  await db.delete(pendingCommands).where(eq(pendingCommands.userId, owner));
  console.log("command-claim-db: ok");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
