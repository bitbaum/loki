/**
 * The project lane and the reaper, against a real Postgres.
 *
 * WHY THIS NEEDS A DATABASE
 * -------------------------
 * The queue's decisions — which agent may start, which run is dead — live in
 * SQL (fifoEligibilitySql, isProjectBusy, cleanupStaleOrchestrationRuns). That
 * SQL has put two prompts into one agent session and silently dropped queued
 * work in production, and until this file no test executed any of it: every
 * other suite is database-free by design (see scripts/test-unit.ts).
 *
 * WHAT IT LOCKS DOWN (all from one pair of runs, 2026-09-17)
 * ------------------------------------------------------------------
 *   A  "Next Best Task" on loki   created 15:48:37, delivered 15:49:20
 *   B  a feedback fix on loki     created 16:01:16, queued behind A
 *
 * 1. The gate released A's lane at 16:48:37 — started_at + 60 min — while A
 *    was still open, and B's prompt was "injected to running claude (pty)" at
 *    16:48:53: typed into the session it was meant to wait for.
 * 2. B was reaped at 17:15, 26 minutes after its prompt reached an agent,
 *    because its 60-minute window had been counting since it was QUEUED.
 * 3. A's finished_at was backdated to 16:48:37 although its own heartbeat
 *    reported output at 16:48:14 and it was not reaped until 17:15.
 *
 * Each scenario gets its own user, because the claim query drains across all
 * of a user's projects and would otherwise answer for a neighbouring case.
 *
 * WHERE IT RUNS
 * -------------
 * Only against a database it was pointed at on purpose: TEST_DATABASE_URL, or
 * DATABASE_URL when CI=true (CI builds a fresh, migrated Postgres per run).
 * Anywhere else it SKIPS, loudly — a laptop's DATABASE_URL is a dev database
 * and this writes rows. In CI: `pnpm run test:db`, after the migrate step.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve as resolvePath, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const target =
  process.env.TEST_DATABASE_URL ??
  (process.env.CI === "true" ? process.env.DATABASE_URL : undefined);
if (!target) {
  console.log(
    "lane-and-reaper: SKIP — needs TEST_DATABASE_URL (or CI=true with DATABASE_URL). " +
      "It writes rows, so it never borrows a dev database by default.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;
// Parallel lanes are opt-in and read at module load; these scenarios need them on.
process.env.LOKI_PARALLEL_DISPATCH = "true";

async function main(): Promise<number> {
  const { db } = await import("@/db");
  const { sql } = await import("drizzle-orm");
  const { cleanupStaleOrchestrationRuns, isProjectBusy, MAX_RUN_HOURS, STALE_RUN_MINUTES } =
    await import("@/db/queries/orchestration-runs");
  const { claimNextPendingCommand, findQueueBlockers, holdCommandForSlot } =
    await import("@/db/queries/pending-commands");
  const { RUN_NEVER_STARTED_SENTENCE, runTooLongSentence } = await import("@/lib/run-progress");
  const { planParallelRun, MAX_PARALLEL_LANES_PER_PROJECT } =
    await import("@/lib/orchestration/parallel-run");

  let passed = 0;
  const failures: string[] = [];
  async function check(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failures.push(name);
      // Drizzle wraps a database error as "Failed query: <sql>"; the reason
      // Postgres gave is on `cause`, and it is the only useful line.
      const cause = (err as { cause?: { message?: string } }).cause?.message;
      console.log(`  ✗ ${name}\n      ${cause ?? (err as Error).message.split("\n")[0]}`);
    }
  }
  function assert(cond: unknown, msg: string): asserts cond {
    if (!cond) throw new Error(msg);
  }

  // ── fixtures ────────────────────────────────────────────────────────────────
  const createdUsers: string[] = [];

  async function newUser(tag: string): Promise<string> {
    const rows = await db.execute<{ id: string }>(
      sql`INSERT INTO users (username) VALUES (${`lanetest-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`}) RETURNING id`,
    );
    const id = rows[0]!.id;
    createdUsers.push(id);
    return id;
  }

  type RunSpec = {
    user: string;
    key: string;
    /** Minutes since the row was created (queued). */
    createdAgo: number;
    /** Minutes since the prompt reached an agent; omit for undelivered. */
    deliveredAgo?: number;
    /** Minutes since the runner last saw output from it. */
    lastOutputAgo?: number;
    /** The run's command: executed (an agent session owns the tab) or waiting. */
    command: "executed" | "waiting";
    /** Why the runner says the agent is quiet (lib/run-progress RUN_BLOCKED). */
    blocked?: string;
  };

  async function openRun(r: RunSpec): Promise<{ runId: string; commandId: string }> {
    const payload = sql`jsonb_strip_nulls(jsonb_build_object(
    'projectKey', ${r.key}::text,
    'deliveredAt', ${r.deliveredAgo === undefined ? sql`NULL::jsonb` : sql`to_jsonb(NOW() - make_interval(mins => ${r.deliveredAgo}))`},
    'lastProgressAt', ${r.lastOutputAgo === undefined ? sql`NULL::jsonb` : sql`to_jsonb(NOW() - make_interval(mins => ${r.lastOutputAgo}))`},
    'blocked', ${r.blocked === undefined ? sql`NULL::jsonb` : sql`to_jsonb(${r.blocked}::text)`}
  ))`;
    const [run] = await db.execute<{ id: string }>(sql`
    INSERT INTO orchestration_runs (user_id, adapter, intent, state, project_key, project_path, started_at, payload)
    VALUES (${r.user}, 'claude', 'custom', 'waiting', ${r.key}, ${`/tmp/${r.key}`},
            NOW() - make_interval(mins => ${r.createdAgo}), ${payload})
    RETURNING id`);
    const executed = r.command === "executed";
    const [cmd] = await db.execute<{ id: string }>(sql`
    INSERT INTO pending_commands (user_id, type, payload, created_at, claimed_at, executed_at)
    VALUES (${r.user}, 'dispatch',
            jsonb_build_object('runId', ${run!.id}::text, 'projectKey', ${r.key}::text,
                               'tab', ${r.key}::text, 'dir', ${`/tmp/${r.key}`}::text,
                               'agent', 'claude', 'prompt', 'lane test'),
            NOW() - make_interval(mins => ${r.createdAgo}),
            ${executed ? sql`NOW() - make_interval(mins => ${r.deliveredAgo ?? r.createdAgo})` : sql`NULL::timestamptz`},
            ${executed ? sql`NOW() - make_interval(mins => ${r.deliveredAgo ?? r.createdAgo})` : sql`NULL::timestamptz`})
    RETURNING id`);
    return { runId: run!.id, commandId: cmd!.id };
  }

  async function runRow(id: string) {
    const [row] = await db.execute<{
      finished_at: string | null;
      outcome: string | null;
      finished_mins_ago: number | null;
    }>(sql`
    SELECT finished_at, outcome,
           EXTRACT(EPOCH FROM (NOW() - finished_at)) / 60 AS finished_mins_ago
      FROM orchestration_runs WHERE id = ${id}`);
    return row!;
  }

  // ── 1. the lane is held until the run CLOSES ───────────────────────────────
  await check(
    "an open run holds its lane past an hour — no second prompt into its session",
    async () => {
      const user = await newUser("held");
      const a = await openRun({
        user,
        key: "held",
        createdAgo: 70,
        deliveredAgo: 69,
        lastOutputAgo: 1,
        command: "executed",
      });
      const b = await openRun({ user, key: "held", createdAgo: 58, command: "waiting" });

      const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
      assert(
        claimed === null,
        `B was claimed while A (created 70 min ago) is still open — that types B's prompt into A's live session (claimed ${claimed?.id})`,
      );

      const blockers = await findQueueBlockers([b.runId]);
      assert(
        blockers.get(b.runId)?.runId === a.runId,
        "findQueueBlockers must name A as the run ahead of B",
      );

      assert(
        (await isProjectBusy(user, "held", { excludeRunId: b.runId })) === true,
        "isProjectBusy must agree with the gate: A still holds the lane",
      );
    },
  );

  // ── 2. queue time is not working life; waiting is not stale ────────────────
  await check(
    "a run is timed from delivery, and a run waiting its turn is never reaped",
    async () => {
      const user = await newUser("clock");
      // A: queued 90 min ago but delivered only 20 min ago — 20 min into its work.
      const a = await openRun({
        user,
        key: "clock",
        createdAgo: 90,
        deliveredAgo: 20,
        command: "executed",
      });
      // B: queued 80 min ago behind A, never delivered — it has not been allowed to start.
      const b = await openRun({ user, key: "clock", createdAgo: 80, command: "waiting" });

      await cleanupStaleOrchestrationRuns(user);

      const ra = await runRow(a.runId);
      const rb = await runRow(b.runId);
      assert(
        ra.finished_at === null,
        `A was reaped (${ra.outcome}) 20 min after delivery — its window was counted from when it was queued`,
      );
      assert(
        rb.finished_at === null,
        `B was reaped (${rb.outcome}) while waiting its turn — work it never got a chance to start`,
      );
    },
  );

  // ── 3. a dead run is still reaped, truthfully, and the lane then opens ──────
  await check(
    "a dead run is reaped with a truthful end, and the next run is then claimable",
    async () => {
      const user = await newUser("dead");
      // Delivered 95 min ago, last output 33 min ago, no live heartbeat: dead.
      const a = await openRun({
        user,
        key: "dead",
        createdAgo: 100,
        deliveredAgo: 95,
        lastOutputAgo: 33,
        command: "executed",
      });
      const b = await openRun({ user, key: "dead", createdAgo: 80, command: "waiting" });

      await cleanupStaleOrchestrationRuns(user);

      const ra = await runRow(a.runId);
      assert(
        ra.finished_at !== null,
        "a run 95 min past delivery with no heartbeat must be reaped",
      );
      // Truthful end: never before the last output the runner saw (33 min ago),
      // never after now. The old stamp (created + 60 min) said 40 min ago.
      const endAgo = Number(ra.finished_mins_ago);
      assert(
        endAgo >= 0 && endAgo <= 33.5,
        `finished_at is ${endAgo.toFixed(1)} min ago; it must not predate the run's last output (33 min ago)`,
      );
      assert(
        (await runRow(b.runId)).finished_at === null,
        "B was waiting when A was reaped — it must survive that tick",
      );

      const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
      assert(
        claimed?.id === b.commandId,
        "once A is closed, B is the oldest and must be claimable",
      );
    },
  );

  // ── 4. a wedged holder cannot block a project forever ──────────────────────
  await check(
    `a holder past MAX_RUN_HOURS (${MAX_RUN_HOURS}h) stops blocking the lane`,
    async () => {
      const user = await newUser("wedged");
      await openRun({
        user,
        key: "wedged",
        createdAgo: (MAX_RUN_HOURS + 2) * 60,
        deliveredAgo: (MAX_RUN_HOURS + 1) * 60,
        command: "executed",
      });
      const b = await openRun({
        user,
        key: "wedged",
        createdAgo: STALE_RUN_MINUTES - 5,
        command: "waiting",
      });

      const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
      assert(
        claimed?.id === b.commandId,
        "a holder older than the reaper's own ceiling must not wedge the project",
      );
    },
  );

  // ── parallel lanes ─────────────────────────────────────────────────────────
  // A run row with no command yet — the state planParallelRun is called in.
  async function bareRun(user: string, key: string, createdAgo: number): Promise<string> {
    const [run] = await db.execute<{ id: string }>(sql`
      INSERT INTO orchestration_runs (user_id, adapter, intent, state, project_key, project_path, started_at, payload)
      VALUES (${user}, 'claude', 'custom', 'waiting', ${key}, ${`/tmp/${key}`},
              NOW() - make_interval(mins => ${createdAgo}), jsonb_build_object('projectKey', ${key}::text))
      RETURNING id`);
    return run!.id;
  }
  async function laneCommand(
    user: string,
    runId: string,
    key: string,
    tab: string,
    executed: boolean,
  ): Promise<string> {
    const [cmd] = await db.execute<{ id: string }>(sql`
      INSERT INTO pending_commands (user_id, type, payload, created_at, claimed_at, executed_at)
      VALUES (${user}, 'dispatch',
              jsonb_build_object('runId', ${runId}::text, 'projectKey', ${key}::text,
                                 'tab', ${tab}::text, 'dir', ${`/tmp/${key}`}::text,
                                 'agent', 'claude', 'prompt', 'lane test'),
              NOW(),
              ${executed ? sql`NOW()` : sql`NULL::timestamptz`},
              ${executed ? sql`NOW()` : sql`NULL::timestamptz`})
      RETURNING id`);
    return cmd!.id;
  }
  const plan = (user: string, runId: string, key: string) =>
    planParallelRun(user, runId, { projectKey: key, prompt: "Do the task." });

  await check("a busy project gives the next run its own lane, which starts at once", async () => {
    const user = await newUser("parallel");
    // A holds the base lane: delivered, streaming.
    await openRun({
      user,
      key: "par",
      createdAgo: 10,
      deliveredAgo: 9,
      lastOutputAgo: 1,
      command: "executed",
    });
    const p = await bareRun(user, "par", 1);
    // What inject-core stamps on a run a person is waiting on: where to report.
    await db.execute(sql`
      UPDATE orchestration_runs
         SET payload = payload || jsonb_build_object('notifyOnClose', true, 'conversationId', 'conv-1')
       WHERE id = ${p}`);

    const lane = await plan(user, p, "par");
    assert(lane?.tab.startsWith("par~"), `expected a derived tab for par, got ${lane?.tab}`);
    const [row] = await db.execute<{
      tab: string | null;
      notify: string | null;
      conv: string | null;
    }>(sql`
      SELECT payload->>'sessionTab' AS tab, payload->>'notifyOnClose' AS notify,
             payload->>'conversationId' AS conv
        FROM orchestration_runs WHERE id = ${p}`);
    assert(
      row!.notify === "true" && row!.conv === "conv-1",
      "granting a lane dropped notifyOnClose/conversationId — the run would close without telling anyone",
    );
    assert(
      row!.tab === lane.tab,
      "sessionTab must be persisted — the close path matches the handoff on it",
    );

    const cmd = await laneCommand(user, p, "par", lane.tab, false);
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed?.id === cmd, "a run in its own lane must not wait behind the base lane");
  });

  await check(
    `at most ${MAX_PARALLEL_LANES_PER_PROJECT} parallel lanes per project, then the queue`,
    async () => {
      const user = await newUser("cap");
      await openRun({ user, key: "cap", createdAgo: 10, deliveredAgo: 9, command: "executed" });
      for (let i = 0; i < MAX_PARALLEL_LANES_PER_PROJECT; i++) {
        const r = await bareRun(user, "cap", 5 - i);
        assert(
          await plan(user, r, "cap"),
          `lane ${i + 1} of ${MAX_PARALLEL_LANES_PER_PROJECT} should be granted`,
        );
      }
      const extra = await bareRun(user, "cap", 1);
      assert(
        (await plan(user, extra, "cap")) === null,
        "past the cap the run must wait its turn — unbounded lanes throttle the builder and the account at once",
      );
    },
  );

  await check("an open parallel lane does not make the base lane look busy", async () => {
    const user = await newUser("nohold");
    // A parallel lane, running.
    const p = await bareRun(user, "nohold", 30);
    const lane = await plan(user, p, "nohold");
    assert(lane, "setup: the lane should be granted");
    await laneCommand(user, p, "nohold", lane.tab, true);
    // A base-lane run arrives.
    const b = await openRun({ user, key: "nohold", createdAgo: 5, command: "waiting" });

    assert(
      (await isProjectBusy(user, "nohold", { excludeRunId: b.runId })) === false,
      "isProjectBusy counted the parallel lane — the next dispatch would fork another lane instead of taking the free base lane",
    );
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed?.id === b.commandId, "the gate must agree: the base lane is free");
  });

  // ── 5. one definition, by construction ─────────────────────────────────────
  await check("the lane rule and its clock are defined once", async () => {
    const root = resolvePath(dirname(fileURLToPath(import.meta.url)), "../../src");
    const files: string[] = [];
    (function walk(dir: string) {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith(".ts") || p.endsWith(".tsx")) files.push(p);
      }
    })(root);
    const code = (p: string) =>
      readFileSync(p, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
    const defs = files.filter((p) => /function olderOpenRunSql\b/.test(code(p)));
    assert(
      defs.length === 1,
      `olderOpenRunSql must be defined exactly once (found ${defs.length})`,
    );
    // The shape of the old duplicated timer: an open-run floor measured from
    // started_at against the reaper's STALENESS window instead of its ceiling.
    const oldFloor = files.filter((p) =>
      /started_at\s*>\s*NOW\(\)\s*-\s*INTERVAL '1 minute' \* \$\{STALE_RUN_MINUTES\}/.test(code(p)),
    );
    assert(
      oldFloor.length === 0,
      `a lane floor on STALE_RUN_MINUTES is back in: ${oldFloor.join(", ")}`,
    );
  });

  // ── an agent idle at its prompt does not hold the queue ─────────────────────
  // orangecat, 2026-11-12: two prompts (08:10 and 09:21 Zurich) sat Queued for
  // over an hour behind a run whose session had been idle since 06:17, because
  // the project's live process sheltered the run and the gate waited for it.
  async function liveAgent(user: string, key: string) {
    await db.execute(sql`
    INSERT INTO project_states (user_id, project_key, tab_name, agent_running, runtime_observed_at)
    VALUES (${user}, ${key}, ${key}, true, NOW())`);
  }

  await check("an idle session's run releases the lane, and the reaper closes it", async () => {
    const user = await newUser("idle");
    await liveAgent(user, "idle");
    // Delivered 50 min ago, last WORK printed 35 min ago; the process is alive.
    const a = await openRun({
      user,
      key: "idle",
      createdAgo: 51,
      deliveredAgo: 50,
      lastOutputAgo: 35,
      command: "executed",
    });
    const b = await openRun({ user, key: "idle", createdAgo: 20, command: "waiting" });

    assert(
      (await isProjectBusy(user, "idle", { excludeRunId: b.runId })) === false,
      "an idle run still reads as holding the project",
    );
    assert(!(await findQueueBlockers([b.runId])).has(b.runId), "an idle run is named as a blocker");
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(
      claimed?.id === b.commandId,
      `B was not claimed behind an idle run (got ${claimed?.id})`,
    );

    await cleanupStaleOrchestrationRuns(user);
    const ra = await runRow(a.runId);
    assert(ra.finished_at !== null, "the reaper sheltered an idle run because its process lives");
    const [err] = await db.execute<{ error: string | null }>(
      sql`SELECT payload->>'error' AS error FROM orchestration_runs WHERE id = ${a.runId}`,
    );
    assert(/went quiet/.test(err?.error ?? ""), `the close does not say why: ${err?.error}`);
  });

  await check("a run printing work, or asking a person, still holds the lane", async () => {
    const user = await newUser("holds");
    await liveAgent(user, "holds");
    await liveAgent(user, "asks");
    const working = await openRun({
      user,
      key: "holds",
      createdAgo: 51,
      deliveredAgo: 50,
      lastOutputAgo: 2,
      command: "executed",
    });
    const asking = await openRun({
      user,
      key: "asks",
      createdAgo: 51,
      deliveredAgo: 50,
      lastOutputAgo: 35,
      blocked: "permission",
      command: "executed",
    });
    const behindWorking = await openRun({ user, key: "holds", createdAgo: 20, command: "waiting" });
    const behindAsking = await openRun({ user, key: "asks", createdAgo: 20, command: "waiting" });

    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed === null, `a prompt went into a working or asking session (${claimed?.id})`);
    const blockers = await findQueueBlockers([behindWorking.runId, behindAsking.runId]);
    assert(
      blockers.get(behindWorking.runId)?.runId === working.runId,
      "the working run is not named",
    );
    assert(
      blockers.get(behindWorking.runId)?.lastProgressAt instanceof Date,
      "the blocker does not say when it last printed work",
    );
    assert(blockers.get(behindAsking.runId)?.runId === asking.runId, "the asking run is not named");

    await cleanupStaleOrchestrationRuns(user);
    assert((await runRow(working.runId)).finished_at === null, "a working run was reaped");
    assert((await runRow(asking.runId)).finished_at === null, "a run asking a person was reaped");
  });

  // ── three faults in the first idle rule (review, 2026-11-12) ───────────────
  async function lastBeat(runId: string, minsAgo: number) {
    await db.execute(sql`
      UPDATE orchestration_runs
         SET payload = jsonb_set(payload, '{lastBeatAt}', to_jsonb(NOW() - make_interval(mins => ${minsAgo})))
       WHERE id = ${runId}`);
  }
  const closeReason = async (runId: string) => {
    const [row] = await db.execute<{ error: string | null }>(
      sql`SELECT payload->>'error' AS error FROM orchestration_runs WHERE id = ${runId}`,
    );
    return row?.error ?? "";
  };

  await check("the idle run is closed in the claim that lets the next task through", async () => {
    // Left open until the hourly reaper, it was closed by the NEXT task's
    // handoff, with that task's summary (close-sweep closes every delivered
    // open run of the project).
    const user = await newUser("idleclose");
    await liveAgent(user, "idleclose");
    const a = await openRun({
      user,
      key: "idleclose",
      createdAgo: 51,
      deliveredAgo: 50,
      lastOutputAgo: 35,
      command: "executed",
    });
    const b = await openRun({ user, key: "idleclose", createdAgo: 20, command: "waiting" });
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed?.id === b.commandId, `B was not claimed (got ${claimed?.id})`);
    const ra = await runRow(a.runId);
    assert(
      ra.finished_at !== null,
      "A is still open after B was let through: B's handoff would close both with one summary",
    );
    assert(/went quiet/.test(await closeReason(a.runId)), "A's close does not say why");
    assert((await runRow(b.runId)).finished_at === null, "B was closed by A's close");
  });

  await check("an idle run nobody waits behind is left to the hourly reaper", async () => {
    const user = await newUser("idlealone");
    await liveAgent(user, "idlealone");
    const a = await openRun({
      user,
      key: "idlealone",
      createdAgo: 51,
      deliveredAgo: 50,
      lastOutputAgo: 35,
      command: "executed",
    });
    await claimNextPendingCommand([user], ["dispatch"], "local");
    assert((await runRow(a.runId)).finished_at === null, "closed at claim with no task waiting");
  });

  await check("a command one computer took and never answered is not done by another", async () => {
    const user = await newUser("lease");
    const { commandId } = await openRun({ user, key: "lease", createdAgo: 1, command: "waiting" });
    const claim = (machine?: string) =>
      claimNextPendingCommand([user], ["dispatch"], "local", undefined, machine);
    assert((await claim("computer-a"))?.id === commandId, "the first computer did not get it");
    assert((await claim("computer-b")) === null, "two computers have it at once");
    // Its lease runs out with no answer.
    await db.execute(
      sql`UPDATE pending_commands SET claimed_at = now() - interval '10 minutes' WHERE id = ${commandId}::uuid`,
    );
    assert((await claim("computer-b")) === null, "the other computer does it a second time");
    assert((await claim()) === null, "a computer with no name does it a second time");
    assert((await claim("computer-a"))?.id === commandId, "the first one cannot finish it");
    // It says it did not begin, for want of a place: then any computer may.
    assert(await holdCommandForSlot(commandId, user, "full"), "not put back");
    await db.execute(
      sql`UPDATE pending_commands SET payload = payload - 'notBefore' WHERE id = ${commandId}::uuid`,
    );
    assert((await claim("computer-b"))?.id === commandId, "put back, and nobody else may take it");
  });

  await check("a run whose last work came at the runner's six-hour stop still holds", async () => {
    // The runner stops beating six hours into a run whatever the agent does.
    // Last working beat at 6 h 00, now 6 h 31: that silence is the runner's.
    const user = await newUser("horizon");
    await liveAgent(user, "horizon");
    const a = await openRun({
      user,
      key: "horizon",
      createdAgo: 392,
      deliveredAgo: 391,
      lastOutputAgo: 31,
      command: "executed",
    });
    const b = await openRun({ user, key: "horizon", createdAgo: 20, command: "waiting" });
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed === null, `a prompt went into a session that may be working (${claimed?.id})`);
    assert(
      (await findQueueBlockers([b.runId])).get(b.runId)?.runId === a.runId,
      "the six-hour run is not named as what B waits behind",
    );
    await cleanupStaleOrchestrationRuns(user);
    assert((await runRow(a.runId)).finished_at === null, "reaped as quiet at the runner's stop");
  });

  await check("a run that went quiet early is idle however old it is", async () => {
    const user = await newUser("early");
    await liveAgent(user, "early");
    // Delivered 6 h 40 ago, last work 5 h ago (100 minutes into the run).
    const a = await openRun({
      user,
      key: "early",
      createdAgo: 401,
      deliveredAgo: 400,
      lastOutputAgo: 300,
      command: "executed",
    });
    const b = await openRun({ user, key: "early", createdAgo: 20, command: "waiting" });
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed?.id === b.commandId, "B waited behind a run that stopped five hours ago");
    assert((await runRow(a.runId)).finished_at !== null, "the early-quiet run was left open");
  });

  await check("a turn that ended before reporting began is idle after half an hour", async () => {
    // The agent answered inside the dispatch's verification window: no
    // working beat ever, only the idle trickle the runner reports afterwards.
    const user = await newUser("quick");
    await liveAgent(user, "quick");
    const a = await openRun({
      user,
      key: "quick",
      createdAgo: 41,
      deliveredAgo: 40,
      command: "executed",
    });
    await lastBeat(a.runId, 1);
    const b = await openRun({ user, key: "quick", createdAgo: 20, command: "waiting" });
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(
      claimed?.id === b.commandId,
      "B waited behind a turn that ended before the runner began reporting on it",
    );
    assert((await runRow(a.runId)).finished_at !== null, "the answered turn was left open");
  });

  await check("a turn the runner reports on is not idle in its first half hour", async () => {
    const user = await newUser("young");
    await liveAgent(user, "young");
    const a = await openRun({
      user,
      key: "young",
      createdAgo: 11,
      deliveredAgo: 10,
      command: "executed",
    });
    await lastBeat(a.runId, 1);
    await openRun({ user, key: "young", createdAgo: 5, command: "waiting" });
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed === null, `claimed behind a ten-minute-old run (${claimed?.id})`);
    assert((await runRow(a.runId)).finished_at === null, "a ten-minute-old run was closed");
  });

  await check("a run the runner never reported on keeps its lane", async () => {
    // No beat of any size: an old runner, or a prompt typed in without one.
    const user = await newUser("unknown");
    await liveAgent(user, "unknown");
    const a = await openRun({
      user,
      key: "unknown",
      createdAgo: 41,
      deliveredAgo: 40,
      command: "executed",
    });
    await openRun({ user, key: "unknown", createdAgo: 20, command: "waiting" });
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed === null, `claimed behind a run nothing is known about (${claimed?.id})`);
    assert((await runRow(a.runId)).finished_at === null, "an unknown run was closed");
  });

  // ── waiting is not running (R140, 24 Dec 2026) ─────────────────────────────
  await check("a run held for a place outlives an hour, and starts when one frees", async () => {
    const user = await newUser("wait-place");
    const { commandId, runId } = await openRun({
      user,
      key: "wait-place",
      createdAgo: 9 * 60,
      command: "waiting",
    });
    await db.execute(sql`UPDATE pending_commands SET payload = payload || jsonb_build_object(
        'heldFor', 'builder-full',
        'heldSince', to_char((NOW() - INTERVAL '9 hours') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
      WHERE id = ${commandId}`);
    await cleanupStaleOrchestrationRuns(user);
    assert((await runRow(runId)).finished_at === null, "closed for waiting nine hours for a place");
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed?.id === commandId, "its command is gone from the queue");
    // The builder is still full: it goes back in line, not into the failures.
    const { holdCommandForSlot } = await import("@/db/queries/pending-commands");
    assert(await holdCommandForSlot(commandId, user, "no place"), "refused after nine hours");
    assert(
      (await claimNextPendingCommand([user], ["dispatch"], "local")) === null,
      "asked again before its next try",
    );
    // The hold's moment passes and a place is free: the next check takes it.
    await db.execute(sql`UPDATE pending_commands
      SET payload = payload || jsonb_build_object('notBefore', to_char((NOW() - INTERVAL '1 second') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
      WHERE id = ${commandId}`);
    const again = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(again?.id === commandId, "not taken at the next check");
  });

  await check("a run for a computer that is off waits a day, then says so", async () => {
    const user = await newUser("wait-offline");
    const waits = await openRun({ user, key: "off-a", createdAgo: 23 * 60, command: "waiting" });
    const over = await openRun({ user, key: "off-b", createdAgo: 25 * 60, command: "waiting" });
    await cleanupStaleOrchestrationRuns(user);
    assert((await runRow(waits.runId)).finished_at === null, "closed before its day was over");
    const ended = await runRow(over.runId);
    assert(ended.finished_at !== null, "waits for ever");
    assert(ended.outcome === "error", `recorded as ${ended.outcome}, though nothing ran`);
    const why = await closeReason(over.runId);
    assert(why === RUN_NEVER_STARTED_SENTENCE, `the reason is not plain: ${why}`);
  });

  await check("a younger run never passes one that still waits after twelve hours", async () => {
    const user = await newUser("wait-order");
    const first = await openRun({ user, key: "order", createdAgo: 14 * 60, command: "waiting" });
    const second = await openRun({ user, key: "order", createdAgo: 5, command: "waiting" });
    const blockers = await findQueueBlockers([second.runId]);
    assert(
      blockers.get(second.runId)?.runId === first.runId,
      "both could start, and both would be typed into one session",
    );
  });

  await check("a session started by hand is not dropped while it waits for a place", async () => {
    const user = await newUser("wait-launch");
    const [cmd] = await db.execute<{ id: string }>(sql`
      INSERT INTO pending_commands (user_id, type, payload, created_at)
      VALUES (${user}, 'launch_agent', jsonb_build_object('tab', 'shop', 'agent', 'claude',
        'heldFor', 'builder-full',
        'heldSince', to_char((NOW() - INTERVAL '2 hours') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
        NOW() - INTERVAL '2 hours')
      RETURNING id`);
    const claimed = await claimNextPendingCommand([user], ["launch_agent"], "local");
    assert(claimed?.id === cmd!.id, "deleted from the queue without a word");
  });

  await check("a run at work in a lane of its own is not closed after an hour", async () => {
    // No project_states row: that is kept for a project's own tab only.
    const user = await newUser("lane-work");
    const run = await openRun({
      user,
      key: "lane-work",
      createdAgo: 200,
      deliveredAgo: 190,
      lastOutputAgo: 3,
      command: "executed",
    });
    await db.execute(sql`UPDATE orchestration_runs
      SET payload = payload || '{"sessionTab":"lane-work~1a2b3c4d"}' WHERE id = ${run.runId}`);
    await cleanupStaleOrchestrationRuns(user);
    assert((await runRow(run.runId)).finished_at === null, "stopped while it made progress");
  });

  await check("a run at the ceiling says how long it worked", async () => {
    const user = await newUser("ceiling");
    await liveAgent(user, "ceiling");
    const run = await openRun({
      user,
      key: "ceiling",
      createdAgo: MAX_RUN_HOURS * 60 + 10,
      deliveredAgo: MAX_RUN_HOURS * 60 + 5,
      lastOutputAgo: 1,
      command: "executed",
    });
    await cleanupStaleOrchestrationRuns(user);
    const why = await closeReason(run.runId);
    assert(why === runTooLongSentence(MAX_RUN_HOURS), `the reason is not plain: ${why}`);
  });

  await check("Retry puts a refused run back in line, without its old wait", async () => {
    const { markCommandExecuted, retryFailedCommand } =
      await import("@/db/queries/pending-commands");
    const { closeRunUndelivered } = await import("@/db/queries/orchestration-runs");
    const user = await newUser("retry");
    const { commandId, runId } = await openRun({
      user,
      key: "retry",
      createdAgo: 30,
      command: "waiting",
    });
    await db.execute(sql`UPDATE pending_commands
      SET payload = payload || '{"heldFor":"builder-full","heldSince":"2026-01-01T00:00:00Z","notBefore":"2099-01-01T00:00:00Z"}'
      WHERE id = ${commandId}`);
    await markCommandExecuted(commandId, user, { ok: false, error: "builder-full" });
    await closeRunUndelivered(runId, user, "builder-full");
    const sent = await retryFailedCommand(user, commandId);
    assert(sent, "it could not be sent again");
    assert((await runRow(runId)).finished_at === null, "its run stayed closed");
    assert((await closeReason(runId)) === "", "it still shows the old failure");
    assert((await retryFailedCommand(user, commandId)) === sent, "pressed twice, sent twice");
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed?.id === sent, "the queue dropped it at the next check");
  });

  // ── who goes first (lib/dispatch-priority, 23 Dec 2026) ─────────────────────
  // A production fix waited behind automated incident sessions because the
  // queue knew only "oldest first".
  const tag = async (runId: string, patch: Record<string, unknown>) => {
    await db.execute(sql`UPDATE orchestration_runs
      SET payload = coalesce(payload, '{}') || ${JSON.stringify(patch)}::jsonb WHERE id = ${runId}`);
  };
  const tagCommand = async (id: string, patch: Record<string, unknown>) => {
    await db.execute(sql`UPDATE pending_commands
      SET payload = payload || ${JSON.stringify(patch)}::jsonb WHERE id = ${id}`);
  };
  const commandPayload = async (id: string) => {
    const [row] = await db.execute<{ payload: Record<string, string | undefined> }>(
      sql`SELECT payload FROM pending_commands WHERE id = ${id}`,
    );
    return row!.payload;
  };

  await check("a person's run goes before an older automated one", async () => {
    const user = await newUser("person-first");
    const auto = await openRun({ user, key: "incident", createdAgo: 15, command: "waiting" });
    const person = await openRun({ user, key: "shop", createdAgo: 1, command: "waiting" });
    await tag(person.runId, { notifyOnClose: true });
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed?.id === person.commandId, `claimed ${claimed?.id}, not the person's run`);
    assert((await commandPayload(person.commandId)).priority === "person", "rank not stored");
    assert((await commandPayload(auto.commandId)).priority === "automated", "rank not stored");
  });

  await check("a hotfix goes before a person's older run", async () => {
    const user = await newUser("hotfix");
    const person = await openRun({ user, key: "shop", createdAgo: 9, command: "waiting" });
    await tag(person.runId, { notifyOnClose: true });
    const hotfix = await openRun({ user, key: "prod", createdAgo: 1, command: "waiting" });
    const { setCommandPriority } = await import("@/db/queries/dispatch-priority");
    await setCommandPriority(user, hotfix.commandId, "hotfix");
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed?.id === hotfix.commandId, `claimed ${claimed?.id}, not the hotfix`);
  });

  await check("a person's run held for a place keeps that place from automated work", async () => {
    const user = await newUser("held-first");
    const auto = await openRun({ user, key: "incident", createdAgo: 15, command: "waiting" });
    const person = await openRun({ user, key: "shop", createdAgo: 1, command: "waiting" });
    await tag(person.runId, { notifyOnClose: true });
    const next = new Date(Date.now() + 40_000).toISOString();
    await tagCommand(person.commandId, { notBefore: next, heldFor: "builder-full" });
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed === null, `automated work took the place (${claimed?.id})`);
    const until = (await commandPayload(auto.commandId)).notBefore;
    assert(until && until > next, `the automated run is due at ${until}, before ${next}`);
  });

  await check(
    "within one project an unstarted automated run steps behind the person's",
    async () => {
      const user = await newUser("same-project");
      const auto = await openRun({ user, key: "orangecat", createdAgo: 15, command: "waiting" });
      const person = await openRun({ user, key: "orangecat", createdAgo: 1, command: "waiting" });
      await tag(person.runId, { notifyOnClose: true });
      const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
      assert(claimed?.id === person.commandId, `claimed ${claimed?.id}, not the person's run`);
      const blockers = await findQueueBlockers([auto.runId]);
      assert(
        blockers.get(auto.runId)?.runId === person.runId,
        "the automated run is not behind it",
      );
    },
  );

  await check("a run that is already working is never put behind another", async () => {
    const user = await newUser("no-preempt");
    const working = await openRun({
      user,
      key: "orangecat",
      createdAgo: 15,
      deliveredAgo: 14,
      lastOutputAgo: 1,
      command: "executed",
    });
    const person = await openRun({ user, key: "orangecat", createdAgo: 1, command: "waiting" });
    await tag(person.runId, { notifyOnClose: true });
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed === null, `typed into the working session (${claimed?.id})`);
    const blockers = await findQueueBlockers([person.runId]);
    assert(blockers.get(person.runId)?.runId === working.runId, "the working run lost its lane");
  });

  await check("a person's run stuck behind its own project does not hold up others", async () => {
    const user = await newUser("no-starve");
    await openRun({
      user,
      key: "busy",
      createdAgo: 15,
      deliveredAgo: 14,
      lastOutputAgo: 1,
      command: "executed",
    });
    const person = await openRun({ user, key: "busy", createdAgo: 2, command: "waiting" });
    await tag(person.runId, { notifyOnClose: true });
    const auto = await openRun({ user, key: "other", createdAgo: 1, command: "waiting" });
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(
      claimed?.id === auto.commandId,
      `nothing started while a place was free (${claimed?.id})`,
    );
  });

  await check("a message from a session's own box is ranked between the two", async () => {
    const user = await newUser("session-box");
    const auto = await openRun({ user, key: "incident", createdAgo: 0, command: "waiting" });
    const box = await openRun({ user, key: "shop", createdAgo: 0, command: "waiting" });
    await db.execute(sql`
      INSERT INTO orchestration_events (user_id, project_key, event_type, source, happened_at)
      VALUES (${user}, 'shop', 'continue_requested', 'api-tab-inject', NOW())`);
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(claimed?.id === box.commandId, `claimed ${claimed?.id}`);
    assert((await commandPayload(box.commandId)).priority === "session", "rank not stored");
    assert((await commandPayload(auto.commandId)).priority === "automated", "rank not stored");
  });

  // ── stopping, waiting and adding to a run that has not started ─────────────
  const { addToWaitingStart, closeRunStopped, dequeueRun } = await import("@/db/queries/stop-run");
  const { explainWaitingStarts, waitOfRun } = await import("@/db/queries/queue-wait");

  await check("stopping a queued run takes it out of the queue for good", async () => {
    const user = await newUser("stop-queued");
    const run = await openRun({ user, key: "shop", createdAgo: 3, command: "waiting" });
    const { starting } = await dequeueRun(user, run.runId);
    assert(!starting, "nothing had claimed it");
    assert(await closeRunStopped(user, run.runId), "the run was not closed");
    assert((await runRow(run.runId)).outcome === "user_abort", "not recorded as stopped by you");
    assert(
      (await claimNextPendingCommand([user], ["dispatch"], "local")) === null,
      "a stopped run was started",
    );
    assert(!(await closeRunStopped(user, run.runId)), "a second stop closed it again");
  });

  await check("a run a computer took and never opened can be stopped too", async () => {
    const user = await newUser("stop-claimed");
    const run = await openRun({ user, key: "shop", createdAgo: 3, command: "waiting" });
    await claimNextPendingCommand([user], ["dispatch"], "local");
    assert((await dequeueRun(user, run.runId)).starting, "it should say a computer had it");
    assert(await closeRunStopped(user, run.runId), "the run was not closed");
  });

  await check("one account cannot stop another's run", async () => {
    const owner = await newUser("stop-owner");
    const other = await newUser("stop-other");
    const run = await openRun({ user: owner, key: "shop", createdAgo: 3, command: "waiting" });
    await dequeueRun(other, run.runId);
    assert(!(await closeRunStopped(other, run.runId)), "closed by another account");
    const claimed = await claimNextPendingCommand([owner], ["dispatch"], "local");
    assert(claimed?.id === run.commandId, "taken out of the queue by another account");
  });

  await check("a start nobody takes does not keep the others out", async () => {
    const user = await newUser("passed-over");
    const at = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000).toISOString();
    const stuck = await openRun({ user, key: "shop", createdAgo: 30, command: "waiting" });
    const auto = await openRun({ user, key: "incident", createdAgo: 20, command: "waiting" });
    // Only the computer that took it may go on with it, and that one is gone.
    await tagCommand(stuck.commandId, {
      channel: "cloud",
      priority: "person",
      takenBy: "a-computer-that-is-gone",
      notBefore: at(1),
    });
    await tagCommand(auto.commandId, { channel: "cloud", priority: "automated" });
    const claimed = await claimNextPendingCommand([user], ["dispatch"], "cloud");
    assert(claimed?.id === auto.commandId, "the other start waits behind one nobody can take");
  });

  await check("a held run says why, and its place in line by rank", async () => {
    const user = await newUser("why");
    await db.execute(sql`
      INSERT INTO runner_presence (user_id, connected, cloud_connected, local_connected)
      VALUES (${user}, true, true, false)`);
    await db.execute(sql`
      INSERT INTO runtime_snapshots (user_id, channel, observed_at) VALUES (${user}, 'cloud', NOW())`);
    const auto = await openRun({ user, key: "incident", createdAgo: 7, command: "waiting" });
    const person = await openRun({ user, key: "shop", createdAgo: 1, command: "waiting" });
    await tagCommand(auto.commandId, {
      channel: "cloud",
      priority: "automated",
      heldFor: "builder-full",
      heldLane: { reason: "swap-full", detail: "91% of swap used" },
    });
    await tagCommand(person.commandId, { channel: "cloud", priority: "person" });
    const why = await waitOfRun(user, auto.runId);
    assert(why?.wait.code === "swap_high", `code ${why?.wait.code}: ${why?.wait.line}`);
    assert(why.wait.position === 2, `place ${why.wait.position}, behind the person's`);
    assert(why.wait.late, "seven minutes is late");
    assert((await waitOfRun(user, person.runId))?.wait.position === 1, "the person's is next");
    assert((await explainWaitingStarts(user)).length === 2, "both are listed");
  });

  await check("a message to a queued run goes in with it, until a computer has it", async () => {
    const user = await newUser("follow-up");
    const run = await openRun({ user, key: "Shop", createdAgo: 1, command: "waiting" });
    assert((await addToWaitingStart(user, "shop", "Also fix the footer")) === "added", "not added");
    const prompt = (await commandPayload(run.commandId)).prompt;
    assert(
      prompt?.startsWith("lane test") && prompt.endsWith("Also fix the footer"),
      `prompt: ${prompt}`,
    );
    await claimNextPendingCommand([user], ["dispatch"], "local");
    assert(
      (await addToWaitingStart(user, "shop", "Too late")) === "starting",
      "claimed: not added",
    );
    assert((await addToWaitingStart(user, "other", "Nobody")) === "none", "nothing waits there");
  });

  // ── cleanup ────────────────────────────────────────────────────────────────
  // The reaper fires notifications and ledger updates as fire-and-forget
  // promises; give them a moment before deleting what they reference.
  await new Promise((r) => setTimeout(r, 1500));
  for (const user of createdUsers) {
    await db.execute(sql`DELETE FROM run_events WHERE user_id = ${user}`).catch(() => undefined);
    await db
      .execute(sql`DELETE FROM run_escalations WHERE user_id = ${user}`)
      .catch(() => undefined);
    await db.execute(sql`DELETE FROM pending_commands WHERE user_id = ${user}`);
    await db.execute(sql`DELETE FROM orchestration_events WHERE user_id = ${user}`);
    await db.execute(sql`DELETE FROM orchestration_runs WHERE user_id = ${user}`);
    await db
      .execute(sql`DELETE FROM project_states WHERE user_id = ${user}`)
      .catch(() => undefined);
    await db.execute(sql`DELETE FROM users WHERE id = ${user}`).catch(() => undefined);
  }

  console.log(`\nlane-and-reaper: ${passed} passed, ${failures.length} failed`);
  return failures.length ? 1 : 0;
}

void main().then((code) => process.exit(code));
