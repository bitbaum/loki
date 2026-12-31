import { CANCELLED_WARNING } from "@/lib/run-cancel";
import { db } from "@/db";
import {
  pendingCommands,
  type NewPendingCommand,
  type InjectPayload,
  type DispatchPayload,
  type SwitchAgentPayload,
  type AutoContinuePayload,
  type TabPayload,
  type LaunchAgentPayload,
  type OpenShellPayload,
  type RunnerChannel,
} from "@/db/schema/pending-commands";
import { userProjects } from "@/db/schema/user-projects";
import {
  eq,
  gte,
  lt,
  isNull,
  isNotNull,
  and,
  or,
  inArray,
  notInArray,
  desc,
  sql,
} from "drizzle-orm";
import type { FailedCommand } from "@/lib/control-types";
import type { PollAsker } from "@/lib/command-poll";
import { closeRunSuperseded, olderOpenRunSql, reopenFailedRun } from "./orchestration-runs";
import { RUN_WAIT_MAX_HOURS } from "@/lib/run-progress";
import { closeIdleRunsAhead } from "./idle-run-close";
import { dispatchSupersededReason } from "@/lib/dispatch-superseded";
import { openShellSealState } from "@/lib/shell-key-lane";
import { requireNotDemo } from "@/lib/demo-guard";
import { isPreviewDir } from "@/lib/previews/root";
import { findPreviewProject } from "./previews";
import { NEW_SITE_NOT_TAKEN, tellNewSiteEnding } from "@/lib/hosted-runner/new-site-notice";
import type { BrowserTaskPayload } from "@/config/browser-tasks";
import { shellCommandRefusal } from "@/lib/shell-session";
import { homeCommandRefusal } from "@/lib/home-terminal";
import { withOwnPlaces, type LaneHold } from "@/lib/execution-status";
import { getRuntimeSnapshots } from "./runtime-snapshots";
import { withAttachmentBytes } from "@/lib/media/command-images";
import { guardSinkRow, redactSecrets, redactSecretsDeep } from "@/lib/secret-redact";

export async function getCommandById(id: string) {
  const [row] = await db.select().from(pendingCommands).where(eq(pendingCommands.id, id)).limit(1);
  // The result is a runner's words; one stored before the write guard (2026-12)
  // can still carry a raw git error with its credential header.
  return row ? { ...row, result: redactSecretsDeep(row.result) } : null;
}

/**
 * Runner EXECUTION health — distinct from the push/sync heartbeat. A Fleet
 * Runner can keep pushing snapshots ("Connected · sync just now") while its
 * command-execution loop is hung, so every dispatch silently queues forever and
 * agents never move. This detects exactly that: commands accepted but not
 * executed past a grace window (ignoring ancient leftovers). Surfaced in the
 * fleet header so a stalled runner is loud instead of masquerading as healthy.
 * (Dogfood 2026-06-19: a hung runner wasted hours while showing "Connected".)
 */
/**
 * When a row's wait for its CURRENT builder began: the reroute time when it was
 * handed over, else when it was queued.
 *
 * Measuring from created_at alone made "Run it in the cloud" look broken. Two
 * dispatches that had waited 118 minutes for a shut laptop were moved to the
 * cloud, and on the very next refresh Control said "Stalled — 2 dispatches
 * queued for 118m, the builder is connected but not executing them. Restart the
 * desktop app" (2026-10-12). The cloud had held them for seconds, and picked
 * them up a minute later. The button worked; the clock lied about it.
 */
const WAITING_SINCE_SQL = sql`coalesce((${pendingCommands.payload}->>'reroutedAt')::timestamptz, ${pendingCommands.createdAt})`;

/** The stalled set — SSOT for both the detector and "Stop waiting", so the
 *  button can never act on rows the headline did not count. */
function stalledRowsWhere(userId: string, graceSeconds: number) {
  return and(
    eq(pendingCommands.userId, userId),
    isNull(pendingCommands.executedAt),
    // In-flight, not stalled: a claimed command is being executed right now
    // (local dispatch legitimately holds its claim 20-35s; hosted Hermes
    // runs for minutes). Genuinely dead claims are reclaimed to unclaimed
    // by reclaimStalePendingCommands and then count again.
    isNull(pendingCommands.claimedAt),
    sql`${WAITING_SINCE_SQL} < now() - interval '1 second' * ${graceSeconds}`,
    sql`${pendingCommands.createdAt} > now() - interval '2 hours'`,
    // A dispatch waiting its turn behind an older open run for the same
    // project is QUEUED, not stalled — the claim gate skips it on purpose.
    // Counting those had Control shouting "Restart the desktop app" every
    // time a project ran longer than the grace window with a follow-up
    // queued (any 2-minute run + one queued dispatch = false alarm). Only a
    // command the runner was ALLOWED to claim and didn't is evidence of a
    // hung execution loop.
    fifoEligibilitySql(),
  );
}

export async function getRunnerExecutionStall(userId: string, graceSeconds = 120) {
  const [row] = await db
    .select({
      stalledCount: sql<number>`count(*)::int`,
      oldestSeconds: sql<number>`coalesce(extract(epoch from (now() - min(${WAITING_SINCE_SQL})))::int, 0)`,
      // Which projects the stuck commands target — so the banner can say
      // "2 dispatches for orangecat" instead of an untraceable count.
      tabs: sql<
        string[]
      >`coalesce(array_agg(distinct coalesce(payload->>'projectKey', payload->>'tab')) filter (where coalesce(payload->>'projectKey', payload->>'tab') is not null), '{}')`,
      // How many of them wait for this computer specifically — the case with
      // a one-tap way out (rerouteQueuedToCloud) rather than a restart.
      localQueued: sql<number>`count(*) filter (where payload->>'channel' = 'local')::int`,
      // …and how many wait for the cloud builder, so the headline can name the
      // builder that is actually holding them instead of guessing.
      cloudQueued: sql<number>`count(*) filter (where payload->>'channel' = 'cloud')::int`,
    })
    .from(pendingCommands)
    .where(stalledRowsWhere(userId, graceSeconds));
  const stalledCount = row?.stalledCount ?? 0;
  return {
    stalled: stalledCount > 0,
    stalledCount,
    oldestSeconds: row?.oldestSeconds ?? 0,
    tabs: (row?.tabs ?? []).slice(0, 5),
    localQueued: row?.localQueued ?? 0,
    cloudQueued: row?.cloudQueued ?? 0,
  };
}

/**
 * "Stop waiting" — the way out of a stall no button could otherwise reach.
 *
 * The stuck rows are not deleted. Each is closed as a failed command with the
 * reason stated, which is exactly the shape the failed-dispatch list already
 * offers Retry and Dismiss for (getRecentFailedCommands, retryFailedCommand).
 * So the work is never lost: it moves from a queue nobody is draining to a list
 * the operator can act on, where Retry sends it again verbatim once a builder
 * is executing. Returns the rows it closed, so the caller can close their runs.
 */
export async function stopWaitingOnStalledCommands(
  userId: string,
  graceSeconds = 120,
): Promise<{ id: string; runId: string | null }[]> {
  const rows = await db
    .update(pendingCommands)
    .set({
      // Claimed too: the claim query looks at claimed_at, so without it a
      // computer could still take the row (R73).
      claimedAt: new Date(),
      executedAt: new Date(),
      result: {
        ok: false,
        error: "Stopped waiting from Control — no runner picked this up. Retry sends it again.",
      },
    })
    .where(stalledRowsWhere(userId, graceSeconds))
    .returning({ id: pendingCommands.id, payload: pendingCommands.payload });
  return rows.map((r) => {
    const runId = (r.payload as { runId?: unknown } | null)?.runId;
    return { id: r.id, runId: typeof runId === "string" ? runId : null };
  });
}

/**
 * Unclaimed, unexecuted commands waiting for one builder — what a reroute may
 * move. Bounded to the stall detector's window so a days-old leftover is not
 * resurrected onto another machine.
 */
export async function listUnclaimedForChannel(userId: string, channel: RunnerChannel) {
  return db
    .select()
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        isNull(pendingCommands.claimedAt),
        isNull(pendingCommands.executedAt),
        sql`${pendingCommands.payload}->>'channel' = ${channel}`,
        sql`created_at > now() - interval '2 hours'`,
      ),
    )
    .orderBy(pendingCommands.createdAt);
}

/** Hand an unclaimed row to another builder. Only while nobody holds it: a
 *  claimed row is being executed, and moving it would run the work twice. */
export async function retargetUnclaimedCommand(
  userId: string,
  id: string,
  fromChannel: RunnerChannel,
  next: { type: string; payload: Record<string, unknown> },
): Promise<boolean> {
  const rows = await db
    .update(pendingCommands)
    .set({ type: next.type, payload: redactSecretsDeep(next.payload) })
    .where(
      and(
        eq(pendingCommands.id, id),
        eq(pendingCommands.userId, userId),
        isNull(pendingCommands.claimedAt),
        sql`${pendingCommands.payload}->>'channel' = ${fromChannel}`,
        sql`${pendingCommands.payload}->>'machineId' IS NULL`,
        // It may have begun on the computer that took it (R922).
        sql`${pendingCommands.payload}->>'takenBy' IS NULL`,
        isNull(pendingCommands.executedAt),
      ),
    )
    .returning({ id: pendingCommands.id });
  return rows.length > 0;
}

/**
 * Per-project serialization gate (FIFO by run age) — SSOT, used by BOTH the
 * claim query and the stall detector so "waiting its turn" can never be
 * mistaken for "stalled". A dispatch/inject is eligible only when its own run
 * is the OLDEST open run for the project — i.e. NO open run is older (by
 * started_at, then id) than the run its payload.runId points to. Gating on age
 * (not mere existence) is what avoids deadlock: every queued dispatch opens its
 * own run, so "any other open run = busy" would have them block each other;
 * "oldest wins" drains them in order. Commands with no projectKey/runId
 * (peek, lifecycle — which open no run) are never blocked. The lane rule
 * itself — olderOpenRunSql, with the reaper's own clock and ceiling — lives
 * beside the reaper in orchestration-runs.ts, so the two cannot drift.
 *
 * An older open run blocks until it CLOSES (finished_at), not until its
 * prompt is delivered — releasing on delivery merged two dispatches into one
 * agent session sharing one summary. Derived-tab runs (payload.sessionTab,
 * parallel worktree-per-agent) own an isolated tab, so they neither block
 * base-tab commands nor wait on them.
 */

/** What is ahead of these runs in their project's lane, if anything. */
export type QueueBlocker = {
  /** The open run that holds the lane. */
  runId: string;
  startedAt: Date;
  /** Its prompt label ("Next Best Task"), when the dispatch recorded one. */
  label: string | null;
  /** The last time its agent printed work (lib/run-progress), when known. */
  lastProgressAt: Date | null;
};

/**
 * For each given run, the OLDEST open run ahead of it in its project's lane.
 *
 * A run with no entry is not being withheld by the gate — whatever else is
 * wrong with it, "waiting its turn" is not the explanation. Reads the same
 * predicate the claim query enforces (see olderOpenRunSql), so the sentence a
 * person is shown and the decision the queue actually made cannot drift apart.
 */
export async function findQueueBlockers(runIds: string[]): Promise<Map<string, QueueBlocker>> {
  const ids = runIds.filter(Boolean);
  const out = new Map<string, QueueBlocker>();
  if (ids.length === 0) return out;
  const rows = await db.execute<{
    own_id: string;
    blocker_id: string;
    // Raw db.execute rows are NOT run through the schema: a timestamp comes
    // back as a string. Typing it Date let `.toISOString()` reach the inbox
    // and 500 /feedback whenever a run was queued behind another (2026-10-08).
    blocker_started_at: Date | string;
    blocker_label: string | null;
    blocker_last_progress_at: string | null;
  }>(sql`
    SELECT own.id AS own_id,
           b.id AS blocker_id,
           b.started_at AS blocker_started_at,
           b.payload->>'promptLabel' AS blocker_label,
           b.payload->>'lastProgressAt' AS blocker_last_progress_at
      FROM orchestration_runs own
      JOIN LATERAL (
        ${olderOpenRunSql(sql`(own.started_at, own.id)`, sql`own.user_id`, sql`own.project_key`)}
        ORDER BY r.started_at, r.id
        LIMIT 1
      ) blocked ON TRUE
      JOIN orchestration_runs b
        ON b.user_id = own.user_id
       AND b.project_key = own.project_key
       AND b.finished_at IS NULL
       AND b.payload->>'sessionTab' IS NULL
       AND (b.started_at, b.id) < (own.started_at, own.id)
     WHERE own.id IN (${sql.join(
       ids.map((id) => sql`${id}::uuid`),
       sql`, `,
     )})
       AND own.finished_at IS NULL
       AND own.payload->>'sessionTab' IS NULL
     ORDER BY own.id, b.started_at, b.id`);
  for (const row of rows) {
    if (out.has(row.own_id)) continue; // ORDER BY put the oldest blocker first
    out.set(row.own_id, {
      runId: row.blocker_id,
      startedAt: new Date(row.blocker_started_at),
      label: row.blocker_label,
      lastProgressAt: row.blocker_last_progress_at ? new Date(row.blocker_last_progress_at) : null,
    });
  }
  return out;
}

function fifoEligibilitySql() {
  return sql`(
    ${pendingCommands.type} NOT IN ('dispatch','inject')
    OR ${pendingCommands.payload}->>'projectKey' IS NULL
    OR ${pendingCommands.payload}->>'runId' IS NULL
    OR EXISTS (
      SELECT 1 FROM orchestration_runs own
      WHERE own.id = (${pendingCommands.payload}->>'runId')::uuid
        AND own.payload->>'sessionTab' IS NOT NULL
    )
    OR NOT EXISTS (
      ${olderOpenRunSql(
        sql`(
          SELECT own.started_at, own.id FROM orchestration_runs own
          WHERE own.id = (${pendingCommands.payload}->>'runId')::uuid
        )`,
        sql`${pendingCommands.userId}`,
        sql`${pendingCommands.payload}->>'projectKey'`,
      )}
    )
  )`;
}

/**
 * A project may name one of the person's own computers (R915). Work for that
 * project that goes to "local" is then addressed to that computer, here, at
 * the one place every row is made. A command that already names a computer,
 * goes elsewhere, or belongs to a project with no choice is left as it is.
 */
async function addressToMachine(
  command: Omit<NewPendingCommand, "id" | "createdAt">,
): Promise<NewPendingCommand["payload"]> {
  const payload = command.payload as { channel?: string; machineId?: string; projectKey?: string };
  if (payload.channel !== "local" || payload.machineId || !payload.projectKey)
    return command.payload;
  const [project] = await db
    .select({ machinePref: userProjects.machinePref })
    .from(userProjects)
    .where(and(eq(userProjects.userId, command.userId), eq(userProjects.name, payload.projectKey)))
    .limit(1);
  if (!project?.machinePref) return command.payload;
  return {
    ...(command.payload as object),
    machineId: project.machinePref,
  } as NewPendingCommand["payload"];
}

/** What every row that reaches the queue must pass, new or changed. */
async function assertMayQueue(
  command: Pick<NewPendingCommand, "userId" | "type" | "payload">,
): Promise<void> {
  // Layer 2 of the demo sandbox (src/lib/demo-guard.ts). This row is the ONLY
  // way anything reaches the machine — Loki Desktop polls this table and types
  // the payload into a real shell. Guarding here rather than at the routes
  // means every present and future caller inherits it: a new dispatch endpoint,
  // a server action, a queue drain, a retry. The route policy can be widened by
  // mistake; this cannot be bypassed without deleting this line.
  await requireNotDemo(command.userId, command.type === "inject" ? "terminal" : "dispatch");

  // A plain shell is typed into only through the bridge's keystroke lane, which
  // /api/control/tab-inject-raw gates on the shell unlock. A QUEUED command
  // that names a shell tab — an inject, a dispatch, an agent switch — would
  // type text a stranger wrote into a root prompt, so none may. Here, at the
  // one place every row is made, so no future route can forget (the runner
  // refuses them again).
  const refusal = shellCommandRefusal(command.type, command.payload);
  if (refusal) throw new Error(refusal);
  // The same for the home terminal: it is the owner's own Claude, and only a
  // person types into it (lib/home-terminal).
  const homeRefusal = homeCommandRefusal(command.type, command.payload);
  if (homeRefusal) throw new Error(homeRefusal);
  // No builds on a closed site, whoever starts one: a retry, a night run, a
  // resumed lane. Stopping and closing a session are other kinds of command.
  if (command.type === "dispatch") {
    const { dir } = command.payload as DispatchPayload;
    if (isPreviewDir(dir) && (await findPreviewProject(dir))?.facts.closedAt)
      throw new Error("This site is closed, so nothing is built on it. Open it again first.");
  }
}

export async function enqueuePendingCommand(
  command: Omit<NewPendingCommand, "id" | "createdAt">,
): Promise<string> {
  await assertMayQueue(command);

  // DB-write guard: a payload carries prompt and reason text (2026-12-13).
  const [row] = await db
    .insert(pendingCommands)
    .values(
      guardSinkRow("pending_commands", { ...command, payload: await addressToMachine(command) }),
    )
    .returning({ id: pendingCommands.id });
  return row.id;
}

export async function enqueueInjectCommand(
  userId: string,
  payload: InjectPayload,
): Promise<string> {
  return enqueuePendingCommand({ userId, type: "inject", payload });
}

export async function enqueueDispatchCommand(
  userId: string,
  payload: DispatchPayload,
): Promise<string> {
  return enqueuePendingCommand({ userId, type: "dispatch", payload });
}

/** True when an unexecuted command already targets this project (inject or dispatch). */
export async function hasOpenPendingForProject(
  userId: string,
  projectKey: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: pendingCommands.id })
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        isNull(pendingCommands.executedAt),
        sql`(
          ${pendingCommands.payload}->>'projectKey' = ${projectKey}
          OR ${pendingCommands.payload}->>'tab' = ${projectKey}
        )`,
      ),
    )
    .limit(1);
  return !!row;
}

/** True when this run's dispatch/inject command is still queued (gate-held or
 *  runner offline) — the prompt was never delivered, so no session handoff can
 *  be this run's work. The close sweep uses this to skip such runs. */
export async function hasUndeliveredCommandForRun(userId: string, runId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: pendingCommands.id })
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        isNull(pendingCommands.executedAt),
        sql`${pendingCommands.payload}->>'runId' = ${runId}`,
      ),
    )
    .limit(1);
  return !!row;
}

/** Hosted runner (Phase 0): a read-only analysis/plan/review of a project's
 *  repo, executed on hosted compute rather than the operator's machine. Its own
 *  command type so it never collides with the local-runner dispatch/inject path. */
export type HostedAnalyzePayload = { projectKey: string; gitUrl: string; task: string };
export async function enqueueHostedAnalyzeCommand(
  userId: string,
  payload: HostedAnalyzePayload,
): Promise<string> {
  return enqueuePendingCommand({ userId, type: "hosted_analyze", payload });
}

/** Hosted runner Phase 1: a WRITE-class task dispatched to a coding agent
 *  (Hermes) on hosted compute — clone, run the agent in its own sandbox, return
 *  the work. Own type so it's distinct from the read-only hosted_analyze and
 *  from the local-runner dispatch path. `model` overrides HERMES_INFERENCE_MODEL. */
export type HostedDispatchPayload = {
  projectKey: string;
  gitUrl: string;
  task: string;
  model?: string;
  /** The tracked run this command executes, when the project is pinned to the
   *  hosted builder. The hosted runner closes it — with the PR as evidence —
   *  so the outcome reaches the thread that asked. Absent on the offline
   *  fallback, where the runner's own run is still expected to close. */
  runId?: string;
  projectId?: string;
};
export async function enqueueHostedDispatchCommand(
  userId: string,
  payload: HostedDispatchPayload,
): Promise<string> {
  return enqueuePendingCommand({ userId, type: "hosted_dispatch", payload });
}

/** Hosted runner: CREATE a new site (repo → register → box → deploy).
 *
 *  hosted_analyze reads a repo and hosted_dispatch changes one; neither can
 *  bring a site into existence, so every site so far was made by a person at a
 *  terminal — the one step of the factory that still needed a human to start it.
 *
 *  Its own type, and deliberately NOT a task string: the fields are a closed
 *  set, validated against a fixed grammar, and they reach `new-site.sh` as an
 *  argument vector. Nothing here is ever interpreted as a shell command or as an
 *  instruction to an agent, which is the whole difference between this and the
 *  tab-injection path. See src/lib/hosted-runner/new-site.ts. */
export type HostedNewSitePayload = {
  slug: string;
  title?: string;
  kind: string;
  status: string;
};
export async function enqueueHostedNewSiteCommand(
  userId: string,
  payload: HostedNewSitePayload,
): Promise<string> {
  return enqueuePendingCommand({ userId, type: "hosted_new_site", payload });
}

/** Taking a site down: the inverse of the payload above, same closed shape.
 *  `confirm:false` runs the script in plan mode, which touches nothing — that
 *  is what makes a preview safe to queue. See lib/hosted-runner/retire-site.ts. */
export type HostedRetireSitePayload = {
  slug: string;
  mode: string;
  repo: string;
  forceClient?: boolean;
  confirm: boolean;
};

export async function enqueueHostedRetireSiteCommand(
  userId: string,
  payload: HostedRetireSitePayload,
): Promise<string> {
  return enqueuePendingCommand({ userId, type: "hosted_retire_site", payload });
}

/**
 * How many sites this account has asked for since `since`.
 *
 * Counts REQUESTS, not successes, and that is deliberate: a caller firing ten
 * provisioning requests that all fail downstream has still done ten rounds of
 * work against a repo host, a DNS zone and a certificate authority, and a quota
 * that only counted the ones that worked would have stopped none of it. One no
 * builder ever took did none of that work, and is left out.
 */
export async function countRecentNewSiteCommands(userId: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        eq(pendingCommands.type, "hosted_new_site"),
        gte(pendingCommands.createdAt, since),
        sql`(${pendingCommands.result}->>'warning') IS DISTINCT FROM 'not-taken'`,
      ),
    );
  return row?.n ?? 0;
}

export async function enqueueSwitchAgentCommand(
  userId: string,
  payload: SwitchAgentPayload,
): Promise<string> {
  return enqueuePendingCommand({ userId, type: "switch_agent", payload });
}

export async function enqueueAutoContinueCommand(
  userId: string,
  payload: AutoContinuePayload,
): Promise<string> {
  return enqueuePendingCommand({ userId, type: "auto_continue", payload });
}

export async function enqueueTabCommand(
  userId: string,
  type: "close_tab",
  payload: TabPayload,
): Promise<string> {
  return enqueuePendingCommand({ userId, type, payload });
}

/**
 * The computer a shell lives on: the one its start named, or else the one
 * that took the start. A shell's tab name is made once and never reused, so
 * its start is the record of where it is. Null when no start is on record,
 * or when it was taken by an older app that names no computer.
 */
export async function shellComputer(userId: string, tab: string): Promise<string | null> {
  const [start] = await db
    .select({ payload: pendingCommands.payload })
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        eq(pendingCommands.type, "open_shell"),
        sql`${pendingCommands.payload}->>'tab' = ${tab}`,
      ),
    )
    .orderBy(desc(pendingCommands.createdAt))
    .limit(1);
  const payload = (start?.payload ?? {}) as { machineId?: string; takenBy?: string };
  return payload.machineId ?? payload.takenBy ?? null;
}

/**
 * Start a session. A start of the same session that still waits for a place is
 * changed to this one instead of queued beside it (R76): on 21 Dec 2026 a
 * second launch waited next to the held first. It keeps its place in line and
 * its task, when the new one brings none.
 */
export async function enqueueLaunchAgentCommand(
  userId: string,
  payload: LaunchAgentPayload,
): Promise<string> {
  const command = { userId, type: "launch_agent" as const, payload };
  await assertMayQueue(command);
  // Addressed first, as every new row is: the start it may replace is found
  // by the computer it is for.
  const addressed = { ...command, payload: await addressToMachine(command) };
  const machine = (addressed.payload as { machineId?: string }).machineId ?? null;
  const next = JSON.stringify(guardSinkRow("pending_commands", addressed).payload);
  const old = pendingCommands.payload;
  const [waiting] = await db
    .update(pendingCommands)
    .set({
      payload: sql`jsonb_strip_nulls(jsonb_build_object(
          'initialPrompt', ${old}->'initialPrompt',
          'notBefore', ${old}->'notBefore',
          'heldFor', ${old}->'heldFor',
          'heldReason', ${old}->'heldReason',
          'heldLane', ${old}->'heldLane',
          'heldSince', ${old}->'heldSince',
          'takenBy', ${old}->'takenBy'
        )) || ${next}::jsonb`,
    })
    .where(
      and(
        eq(pendingCommands.userId, userId),
        eq(pendingCommands.type, "launch_agent"),
        isNull(pendingCommands.claimedAt),
        isNull(pendingCommands.executedAt),
        sql`lower(${old}->>'tab') = ${payload.tab.toLowerCase()}`,
        sql`${old}->>'channel' IS NOT DISTINCT FROM ${payload.channel ?? null}::text`,
        // The same tab on another computer is another session. Without this
        // a start waiting for one computer was rewritten for the next one
        // asked, or lost its computer and went to whichever polled first.
        sql`${old}->>'machineId' IS NOT DISTINCT FROM ${machine}::text`,
      ),
    )
    .returning({ id: pendingCommands.id });
  return waiting?.id ?? enqueuePendingCommand(command);
}

/**
 * Drop a launch nobody claimed. The Terminal calls this when the opening
 * screen times out or the person goes back: an unclaimed launch_agent left
 * in the queue would start later as a session nobody is waiting for, and
 * would not show under Open, In flight, Compute or Activity until then.
 * Claimed or finished rows are left alone — the runner already has those.
 */
/** How the stored result of a cancelled start begins. */
export const LAUNCH_CANCELLED = "Cancelled:";

export async function cancelUnclaimedLaunch(userId: string, id: string): Promise<boolean> {
  const [row] = await db
    .update(pendingCommands)
    .set({
      claimedAt: new Date(),
      executedAt: new Date(),
      result: {
        ok: false,
        error: `${LAUNCH_CANCELLED} no runner picked this session up.`,
      },
    })
    .where(
      and(
        eq(pendingCommands.id, id),
        eq(pendingCommands.userId, userId),
        inArray(pendingCommands.type, ["launch_agent", "dispatch"]),
        isNull(pendingCommands.claimedAt),
        isNull(pendingCommands.executedAt),
      ),
    )
    .returning({ id: pendingCommands.id });
  return Boolean(row);
}

/** Open a plain shell on a builder. Called by /api/shell/open only, after the
 *  operator, PIN and rate-limit gates. */
export async function enqueueOpenShellCommand(
  userId: string,
  payload: OpenShellPayload,
): Promise<string> {
  return enqueuePendingCommand({ userId, type: "open_shell", payload });
}

/** Live terminal: tell the runner to start/stop streaming a tab's screen.
 *  See docs/architecture/embedded-terminal.md. */
export async function enqueuePeekCommand(
  userId: string,
  type: "peek_start" | "peek_stop",
  payload: TabPayload,
): Promise<string> {
  return enqueuePendingCommand({ userId, type, payload });
}

/** A form for Loki's browser window on the operator's own machine
 *  (config/browser-tasks.ts). Callers resolve the recipe first. */
export async function enqueueBrowserTaskCommand(
  userId: string,
  payload: BrowserTaskPayload,
): Promise<string> {
  return enqueuePendingCommand({ userId, type: "browser_task", payload });
}

/** Re-enqueues a failed (or delivered-but-unverified) command verbatim.
 *  Returns the new command id, or null when the source command doesn't
 *  exist, belongs to another user, or never actually failed. */
/** Not one the person cancelled (lib/run-cancel): that is no failure. */
const notCancelled = () =>
  sql`coalesce(${pendingCommands.result}->>'warning', '') <> ${CANCELLED_WARNING}`;

/**
 * What waiting left on a command. Sent again with it, a command kept the first
 * attempt's waiting time, and one that had used it up was refused at once.
 */
const HOLD_FACTS = [
  "notBefore",
  "heldFor",
  "heldReason",
  "heldLane",
  "heldSince",
  "offeredAt",
  "yieldsTo",
  "takenBy",
  "takenByPoller",
];

/**
 * Re-enqueue a failed command. With `agent`, the same command for another
 * agent — the fix for "Grok is not installed on the cloud builder", which a
 * verbatim retry would repeat forever. The old agent's model goes with it:
 * a Grok model name means nothing to Claude.
 */
export async function retryFailedCommand(
  userId: string,
  id: string,
  agent?: string,
): Promise<string | null> {
  const [row] = await db
    .select({ type: pendingCommands.type, payload: pendingCommands.payload })
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.id, id),
        eq(pendingCommands.userId, userId),
        isNotNull(pendingCommands.executedAt),
        sql`((${pendingCommands.result}->>'ok') = 'false' OR (${pendingCommands.result}->>'verified') = 'false')`,
        notCancelled(),
        // Work that finished, or that the person stopped, is not sent again.
        sql`NOT EXISTS (
          SELECT 1 FROM orchestration_runs r
          WHERE r.id::text = ${pendingCommands.payload}->>'runId'
            AND r.outcome IN ('success', 'user_abort')
        )`,
      ),
    )
    .limit(1);
  if (!row) return null;
  if (row.type === "remote_start" || row.type === "remote_stop") return null;
  const before = (row.payload ?? {}) as Record<string, unknown>;
  const payload = Object.fromEntries(
    Object.entries(before).filter(([key]) => !HOLD_FACTS.includes(key)),
  );
  if (agent && "agent" in payload) {
    delete payload.model;
    payload.agent = agent;
  }
  const runId = typeof payload.runId === "string" ? payload.runId : null;
  if (runId) {
    // Pressed twice, or already sent again elsewhere: it is in line once.
    const [waiting] = await db
      .select({ id: pendingCommands.id })
      .from(pendingCommands)
      .where(
        and(
          eq(pendingCommands.userId, userId),
          isNull(pendingCommands.executedAt),
          sql`${pendingCommands.payload}->>'runId' = ${runId}`,
        ),
      )
      .limit(1);
    if (waiting) return waiting.id;
    await reopenFailedRun(userId, runId);
  }
  // A command that ran had its screenshots moved to the bucket
  // (lib/media/command-images.ts); a runner needs the bytes again.
  return enqueuePendingCommand({
    userId,
    type: row.type,
    payload: await withAttachmentBytes(payload as NewPendingCommand["payload"]),
  });
}

// Atomically claims the next unclaimed command for one or more already
// authorized user IDs. API bearer routes must pass only the token owner's ID.
// FOR UPDATE SKIP LOCKED prevents two concurrent pollers from claiming the same row.
//
// Dispatch legitimately holds a claim while it launches an agent, verifies the
// prompt was submitted, and runs the delayed auth canary (normally 20-35s).
// A 10s lease reclaimed healthy work mid-handler, making Loki regress from
// "working" back to "queued" and handing the row to a second poller. Runner
// type filters now prevent the old incompatible-runner orphan case, so retain a
// 90s crash-recovery lease without duplicating live dispatches.
const STALE_CLAIM_SECONDS = 90;

// Hosted runs (Hermes clone→edit→PR) legitimately hold a claim for MINUTES —
// run-hermes has a 15-min timeout. The 90s local-dispatch lease would reclaim a
// healthy in-flight Hermes run, and a second drainer tick then re-runs it →
// duplicate branches/PRs (observed 2026-07-22). Give hosted command types a
// lease longer than the run timeout so only a genuinely dead run is reclaimed.
const HOSTED_STALE_CLAIM_SECONDS = 20 * 60;
// hosted_new_site belongs here for the same reason Hermes does: provisioning
// runs a repo creation, a box sync and a deploy, which takes minutes. On the 90s
// local-dispatch lease a healthy in-flight scaffold would be reclaimed and a
// second drainer would re-run it — and re-running THIS one does not duplicate a
// branch, it tries to create a second site on a slug the first is mid-way
// through claiming.
const HOSTED_COMMAND_TYPES = [
  "hosted_dispatch",
  "hosted_analyze",
  "hosted_new_site",
  "hosted_retire_site",
] as const;

// Commands queued while the runner was offline go stale fast: executing a
// days-old "inject into tab X" / "launch agent in Y" against a Zellij that has
// since changed just fails noisily and clutters Control. Purge unclaimed,
// unexecuted commands older than this before claiming, so the runner never
// drains an outdated backlog on reconnect. Generous enough that a healthy
// runner (drains in seconds) never trips it.
const STALE_COMMAND_MAX_AGE_MINUTES = 20;

/** Clear the offline backlog: unclaimed + unexecuted commands older than the
 *  staleness cutoff are deleted, a requested site is marked not taken. The
 *  original dispatch is still recorded in control_audit_events, so nothing
 *  auditable is lost. Returns the count. */
export async function purgeStalePendingCommands(userIds: string[]): Promise<number> {
  if (userIds.length === 0) return 0;
  const userFilter =
    userIds.length === 1
      ? eq(pendingCommands.userId, userIds[0])
      : inArray(pendingCommands.userId, userIds);
  const outdated = and(
    userFilter,
    isNull(pendingCommands.claimedAt),
    isNull(pendingCommands.executedAt),
    sql`${pendingCommands.createdAt} < NOW() - INTERVAL '1 minute' * ${STALE_COMMAND_MAX_AGE_MINUTES}`,
  );
  // A site somebody asked for has no run and no session to tell its story:
  // deleted, it left no trace, and the caller polling the command got a 404.
  // It is kept, marked with the reason, and the person is told.
  const untaken = await db
    .update(pendingCommands)
    .set({
      claimedAt: new Date(),
      executedAt: new Date(),
      result: { ok: false, error: NEW_SITE_NOT_TAKEN, warning: "not-taken" },
    })
    .where(and(outdated, eq(pendingCommands.type, "hosted_new_site")))
    .returning({
      id: pendingCommands.id,
      userId: pendingCommands.userId,
      payload: pendingCommands.payload,
    });
  // Awaited: a one-shot runner exits as soon as its queue is empty, and would
  // take an unfinished message with it. Rare enough not to slow a poll.
  await Promise.all(
    untaken.map((row) => {
      const site = row.payload as HostedNewSitePayload;
      return tellNewSiteEnding(row.userId, row.id, "not-taken", {
        title: site.title || site.slug,
      });
    }),
  );
  const deleted = await db
    .delete(pendingCommands)
    .where(
      and(
        outdated,
        // A dispatch/inject held by the per-project serialization gate is NOT an
        // offline backlog — it is legitimately waiting for the older run to close.
        // Purging it would silently drop the work AND leave its own open run
        // wedging the project.
        //
        // A queued command lives exactly as long as the run it belongs to, and
        // not one minute longer: the reaper is what bounds it
        // (RUN_WAIT_MAX_HOURS while it waits, MAX_RUN_HOURS once an agent has it),
        // so this needs no second timer of its own. It used to carry one — a flat
        // STALE_RUN_MINUTES from its own start — which did not match how long a
        // run may legitimately stay open. Real agent turns run for hours, so the
        // command was deleted at 60 min while the run ahead was still working
        // and the run behind it was still open. That dropped the user's work
        // silently, and the orphaned run then had nothing left to prove it was
        // undelivered (2026-08-24: four of five feedback fixes lost this way).
        sql`NOT (
        ${pendingCommands.type} IN ('dispatch','inject')
        AND ${pendingCommands.payload}->>'runId' IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM orchestration_runs own
          WHERE own.id = (${pendingCommands.payload}->>'runId')::uuid
            AND own.finished_at IS NULL
        )
      )`,
        // A start held for a free place was seen by a builder and told to wait.
        // A session started by hand has no run to speak for it, so it was
        // deleted from the queue after 20 minutes without a word. An hour past
        // the hold's own limit, so that the hold ends it, with its reason.
        sql`NOT coalesce(
        (${pendingCommands.payload}->>'heldSince')::timestamptz
          > now() - interval '1 millisecond' * ${SLOT_HOLD_MAX_MS + 60 * 60_000},
        false
      )`,
      ),
    )
    .returning({ id: pendingCommands.id });
  return deleted.length + untaken.length;
}

/** Commands claimed but never finished (runner crash/restart) become claimable again. */
export async function reclaimStalePendingCommands(userIds: string[]): Promise<number> {
  if (userIds.length === 0) return 0;
  const userFilter =
    userIds.length === 1
      ? eq(pendingCommands.userId, userIds[0])
      : inArray(pendingCommands.userId, userIds);
  // Type-aware lease in two typed batches (a CASE around the lease param leaves
  // it type-unknown → `interval * unknown` → 42883). Hosted (Hermes) runs get a
  // much longer grace so a healthy multi-minute run is never reclaimed mid-flight
  // and double-run; local dispatch keeps the short lease.
  const hostedTypes = [...HOSTED_COMMAND_TYPES];
  const reclaimBatch = (typeCond: ReturnType<typeof inArray>, seconds: number) =>
    db
      .update(pendingCommands)
      .set({ claimedAt: null })
      .where(
        and(
          userFilter,
          isNotNull(pendingCommands.claimedAt),
          isNull(pendingCommands.executedAt),
          typeCond,
          sql`${pendingCommands.claimedAt} < NOW() - INTERVAL '1 second' * ${seconds}`,
        ),
      )
      .returning({ id: pendingCommands.id });
  const [hosted, local] = await Promise.all([
    reclaimBatch(inArray(pendingCommands.type, hostedTypes), HOSTED_STALE_CLAIM_SECONDS),
    reclaimBatch(notInArray(pendingCommands.type, hostedTypes), STALE_CLAIM_SECONDS),
  ]);
  return hosted.length + local.length;
}

/**
 * Unclaimed dispatch/inject rows whose work is already over — the run closed,
 * or the feedback item it serves is done — are retired before any claim: the
 * row is marked executed with the reason and its run (if still open) closes as
 * superseded. Never delivered, so a restart or a released queue can never
 * re-run finished work (lib/dispatch-superseded).
 */
export async function retireSupersededDispatches(userIds: string[]): Promise<number> {
  if (userIds.length === 0) return 0;
  const list = await db.execute<{
    id: string;
    user_id: string;
    run_id: string;
    run_finished: boolean;
    feedback_status: string | null;
  }>(sql`
    SELECT pc.id, pc.user_id, pc.payload->>'runId' AS run_id,
           (r.finished_at IS NOT NULL) AS run_finished,
           f.status AS feedback_status
      FROM pending_commands pc
      JOIN orchestration_runs r ON r.id = (pc.payload->>'runId')::uuid
      LEFT JOIN site_feedback f ON f.dispatched_run_id = r.id AND f.user_id = pc.user_id
     WHERE pc.user_id IN (${sql.join(
       userIds.map((id) => sql`${id}::uuid`),
       sql`, `,
     )})
       AND pc.type IN ('dispatch','inject')
       AND pc.claimed_at IS NULL
       AND pc.executed_at IS NULL
       AND pc.payload->>'runId' ~ '^[0-9a-f-]{36}$'
       AND (r.finished_at IS NOT NULL OR f.status IN ('resolved','archived'))
     LIMIT 20`);
  let retired = 0;
  for (const row of list) {
    const reason = dispatchSupersededReason({
      runFinished: row.run_finished,
      feedbackStatus: row.feedback_status,
    });
    if (!reason) continue;
    const [done] = await db
      .update(pendingCommands)
      .set({
        claimedAt: new Date(),
        executedAt: new Date(),
        result: {
          ok: false,
          error: `Not delivered: ${redactSecrets(reason)}`,
          warning: "superseded",
        },
      })
      .where(and(eq(pendingCommands.id, row.id), isNull(pendingCommands.claimedAt)))
      .returning({ id: pendingCommands.id });
    if (!done) continue;
    retired++;
    if (!row.run_finished) await closeRunSuperseded(row.run_id, row.user_id, reason);
  }
  return retired;
}

export async function claimNextPendingCommand(
  userIds: string[],
  types?: string[],
  runnerChannel?: RunnerChannel,
  /**
   * Types that are claimable only once a row has waited this long: the
   * work-starters while a builder's update waits (lib/runner-update-hold).
   * With this set, `types` is exactly the list claimable at once, so an
   * empty list means none of them rather than all.
   */
  overdue?: { types: string[]; waitedMs: number },
  /** The polling computer's own id (lib/machines/identity). A command that
   *  names a computer is handed to that computer alone (R915). */
  runnerMachine?: string,
  /** A server the person added (lib/machines/server-role): only rows that name it. */
  addressedOnly = false,
  /** Which poller process asks and what it is handling (lib/command-poll).
   *  A claim whose reply never reached it is handed over again at once. */
  asker?: PollAsker,
) {
  if (addressedOnly && !runnerMachine) return null;
  if (userIds.length === 0) return null;
  await purgeStalePendingCommands(userIds);
  await reclaimStalePendingCommands(userIds);
  await retireSupersededDispatches(userIds).catch((e) =>
    console.error("[pending-commands] retire superseded failed:", e),
  );
  // Before the gate lets a task past an idle run: close that run, or the
  // task's own handoff closes both (db/queries/idle-run-close).
  await closeIdleRunsAhead(userIds).catch((e) =>
    console.error("[pending-commands] close idle runs ahead failed:", e),
  );
  const userFilter =
    userIds.length === 1
      ? eq(pendingCommands.userId, userIds[0])
      : inArray(pendingCommands.userId, userIds);
  const cleanTypes = types?.map((type) => type.trim()).filter(Boolean) ?? [];
  const overdueTypes = overdue?.types.map((type) => type.trim()).filter(Boolean) ?? [];
  const atOnce = cleanTypes.length > 0 ? inArray(pendingCommands.type, cleanTypes) : undefined;
  const typeFilter = overdue
    ? or(
        atOnce ?? sql`false`,
        overdueTypes.length > 0
          ? and(
              inArray(pendingCommands.type, overdueTypes),
              lt(pendingCommands.createdAt, new Date(Date.now() - overdue.waitedMs)),
            )
          : sql`false`,
      )
    : atOnce;
  const channelFilter = runnerChannel
    ? sql`(
        ${pendingCommands.payload}->>'channel' IS NULL
        OR ${pendingCommands.payload}->>'channel' = ${runnerChannel}
      )`
    : sql`${pendingCommands.payload}->>'channel' IS NULL`;
  const machineFilter = addressedOnly
    ? sql`${pendingCommands.payload}->>'machineId' = ${runnerMachine}`
    : runnerMachine
      ? sql`(
        ${pendingCommands.payload}->>'machineId' IS NULL
        OR ${pendingCommands.payload}->>'machineId' = ${runnerMachine}
      )`
      : sql`${pendingCommands.payload}->>'machineId' IS NULL`;
  // What the asking process is handling is never handed to it a second time,
  // however long that takes (a person may be answering a question there).
  const notHeld =
    asker && asker.holding.length > 0 ? notInArray(pendingCommands.id, asker.holding) : undefined;
  if (asker) {
    const lost = await handOverLostReply(userFilter, asker, runnerMachine, notHeld);
    if (lost) return lost;
  }
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(pendingCommands)
      .where(
        and(
          userFilter,
          typeFilter,
          channelFilter,
          machineFilter,
          notHeld,
          // Taken once and not answered: it may have begun there, and only that
          // computer knows. No other one does it a second time (R922).
          runnerMachine
            ? sql`coalesce(${pendingCommands.payload}->>'takenBy', ${runnerMachine}) = ${runnerMachine}`
            : sql`${pendingCommands.payload}->>'takenBy' IS NULL`,
          isNull(pendingCommands.claimedAt),
          isNull(pendingCommands.executedAt),
          // Held for a place on a full builder: not before its next try.
          sql`(${pendingCommands.payload}->>'notBefore' IS NULL OR (${pendingCommands.payload}->>'notBefore')::timestamptz <= now())`,
          // A busy project's rows are skipped so a different project's row is
          // claimed → cross-project parallelism intact. Runs INSIDE the FOR
          // UPDATE SKIP LOCKED tx (correct under concurrent pollers). Full gate
          // semantics documented on fifoEligibilitySql.
          fifoEligibilitySql(),
        ),
      )
      .orderBy(pendingCommands.createdAt)
      .limit(1)
      .for("update", { skipLocked: true });
    if (!row) return null;
    await tx
      .update(pendingCommands)
      .set({
        claimedAt: new Date(),
        // Which computer took it, and which process there. An earlier
        // process's mark goes: only the one that claimed last may be handed
        // it again.
        payload: sql`(${pendingCommands.payload} - 'takenByPoller') || ${JSON.stringify({
          ...(runnerMachine ? { takenBy: runnerMachine } : {}),
          ...(asker ? { takenByPoller: asker.poller } : {}),
        })}::jsonb`,
      })
      .where(eq(pendingCommands.id, row.id));
    return row;
  });
}

/**
 * The command this very process claimed and never received. It is claimed,
 * unanswered and not in that process's hands, so the reply carrying it was
 * lost on the way. Handed over again now; the lease counts from here. No
 * other process and no other computer can be given it: the id is made by the
 * process that claimed and is sent by nobody else.
 */
async function handOverLostReply(
  userFilter: ReturnType<typeof eq>,
  asker: PollAsker,
  runnerMachine: string | undefined,
  notHeld: ReturnType<typeof notInArray> | undefined,
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(pendingCommands)
      .where(
        and(
          userFilter,
          isNotNull(pendingCommands.claimedAt),
          isNull(pendingCommands.executedAt),
          sql`${pendingCommands.payload}->>'takenByPoller' = ${asker.poller}`,
          runnerMachine
            ? sql`${pendingCommands.payload}->>'takenBy' = ${runnerMachine}`
            : sql`${pendingCommands.payload}->>'takenBy' IS NULL`,
          notHeld,
        ),
      )
      .orderBy(pendingCommands.createdAt)
      .limit(1)
      .for("update", { skipLocked: true });
    if (!row) return null;
    await tx
      .update(pendingCommands)
      .set({ claimedAt: new Date() })
      .where(eq(pendingCommands.id, row.id));
    return row;
  });
}

export async function markCommandExecuted(
  id: string,
  userId: string,
  result: {
    ok: boolean;
    text?: string;
    error?: string;
    warning?: string;
    verified?: boolean;
    workspaceId?: string;
    /** open_shell: the runner holds the tab's key and types only sealed keys. */
    sealed?: boolean;
  },
): Promise<boolean> {
  const updated = await db
    .update(pendingCommands)
    // First ack wins: a double-claim's dedup re-ack ("already-done") once
    // clobbered the original rich result — including the "agent isn't
    // generating" warning — with a bare {ok:true}. COALESCE keeps the
    // earliest (richest) result; executedAt still updates so the claim clears.
    .set({
      executedAt: new Date(),
      // DB-write guard: the runner's {ok, error} is where a failing clone's
      // git error arrived (2026-12-13).
      result: sql`COALESCE(${pendingCommands.result}, ${JSON.stringify(redactSecretsDeep(result))}::jsonb)`,
      // An open_shell command carries the tab's key for the sealed key lane.
      // The runner has it now, so it does not stay in the table.
      payload: sql`CASE
        WHEN ${pendingCommands.type} = 'open_shell' THEN jsonb_set(${pendingCommands.payload}, '{fk}', 'null'::jsonb)
        WHEN ${pendingCommands.type} = 'review_run' THEN jsonb_set(${pendingCommands.payload}, '{token}', 'null'::jsonb)
        ELSE ${pendingCommands.payload}
      END`,
    })
    .where(and(eq(pendingCommands.id, id), eq(pendingCommands.userId, userId)))
    .returning({ id: pendingCommands.id });
  return updated.length > 0;
}

// Returns commands the user should know about: executed-and-failed (ok=false)
// PLUS executed-but-unverified inject commands (ok=true, verified=false — the
// keystrokes landed but the agent didn't react within the post-flight window).
// Limited to the last 10 minutes so a long-running runner doesn't keep
// surfacing stale errors after the user has moved on.
export async function getRecentFailedCommands(userIds: string[]): Promise<FailedCommand[]> {
  if (userIds.length === 0) return [];
  const userFilter =
    userIds.length === 1
      ? eq(pendingCommands.userId, userIds[0])
      : inArray(pendingCommands.userId, userIds);
  const rows = await db
    .select({
      id: pendingCommands.id,
      type: pendingCommands.type,
      payload: pendingCommands.payload,
      result: pendingCommands.result,
      executedAt: pendingCommands.executedAt,
    })
    .from(pendingCommands)
    .where(
      and(
        userFilter,
        isNotNull(pendingCommands.executedAt),
        sql`((${pendingCommands.result}->>'ok') = 'false' OR ((${pendingCommands.result}->>'ok') = 'true' AND (${pendingCommands.result}->>'verified') = 'false'))`,
        notCancelled(),
        sql`${pendingCommands.executedAt} > NOW() - INTERVAL '10 minutes'`,
      ),
    )
    .orderBy(desc(pendingCommands.executedAt))
    .limit(20);

  return rows
    .filter((r) => r.executedAt != null)
    .map((r) => {
      const result = (r.result ?? {}) as Record<string, unknown>;
      const isFailure = result.ok === false;
      const isUnverified = result.ok === true && result.verified === false;
      // Redacted on read too: a failure stored before the write guard (2026-12)
      // can carry a runner's raw git error, credential header and all.
      const error = redactSecrets(
        isFailure
          ? ((result.error as string) ?? "command failed")
          : ((result.warning as string) ?? "delivered but agent did not pick up"),
      );
      return {
        id: r.id,
        tab: ((r.payload as Record<string, unknown>)?.tab as string) ?? "unknown",
        type: r.type,
        error,
        executedAt: r.executedAt!.toISOString(),
        ...(isUnverified ? { unverified: true as const } : {}),
      };
    });
}

/** Open pending commands keyed by payload.runId — feedback Watch / Queued truth. */
export type PendingByRun = {
  id: string;
  type: string;
  claimedAt: Date | null;
  executedAt: Date | null;
  createdAt: Date;
  /** payload.channel — which builder may claim this row. */
  channel: RunnerChannel | null;
};

export async function getOpenPendingByRunIds(
  userId: string,
  runIds: string[],
): Promise<Map<string, PendingByRun>> {
  if (runIds.length === 0) return new Map();
  const wanted = new Set(runIds);
  // Inbox pages pass a small runId list; filter in memory so we never fight
  // jsonb→text casting in SQL for a handful of rows.
  const rows = await db
    .select({
      id: pendingCommands.id,
      type: pendingCommands.type,
      claimedAt: pendingCommands.claimedAt,
      executedAt: pendingCommands.executedAt,
      createdAt: pendingCommands.createdAt,
      payload: pendingCommands.payload,
    })
    .from(pendingCommands)
    .where(and(eq(pendingCommands.userId, userId), isNull(pendingCommands.executedAt)))
    .orderBy(desc(pendingCommands.createdAt))
    .limit(200);
  const out = new Map<string, PendingByRun>();
  for (const r of rows) {
    const payload = r.payload as { runId?: string; channel?: string } | null;
    const runId = payload?.runId;
    if (!runId || !wanted.has(runId) || out.has(runId)) continue;
    const ch = payload?.channel;
    out.set(runId, {
      id: r.id,
      type: r.type,
      claimedAt: r.claimedAt,
      executedAt: r.executedAt,
      createdAt: r.createdAt,
      channel: ch === "cloud" || ch === "local" ? ch : null,
    });
  }
  return out;
}

/** Latest executed inject ack per run — verified/ok/warning for work-phase,
 *  plus WHERE that attempt actually ran. */
export type InjectAckByRun = {
  ok: boolean | null;
  verified: boolean | null;
  warning: string | null;
  /**
   * The channel this attempt was handed to, read off the executed command row.
   *
   * This is the immutable execution identity of the ATTEMPT. The open pending
   * row carries the same fact but is gone for most of a run's life (the runner
   * stamps executedAt on its inject-ack), and the fallback after that was the
   * project's CURRENT routing preference — a setting the operator can change
   * afterwards, which cannot prove where a historical run went.
   */
  channel: RunnerChannel | null;
};

export async function getInjectAcksByRunIds(
  userId: string,
  runIds: string[],
): Promise<Map<string, InjectAckByRun>> {
  if (runIds.length === 0) return new Map();
  const wanted = new Set(runIds);
  const rows = await db
    .select({
      executedAt: pendingCommands.executedAt,
      result: pendingCommands.result,
      payload: pendingCommands.payload,
    })
    .from(pendingCommands)
    .where(and(eq(pendingCommands.userId, userId), isNotNull(pendingCommands.executedAt)))
    .orderBy(desc(pendingCommands.executedAt))
    .limit(300);
  const out = new Map<string, InjectAckByRun>();
  for (const r of rows) {
    const payload = r.payload as { runId?: string; channel?: string } | null;
    const runId = payload?.runId;
    if (!runId || !wanted.has(runId) || out.has(runId)) continue;
    const result = (r.result ?? {}) as {
      ok?: boolean;
      verified?: boolean;
      warning?: string;
    };
    out.set(runId, {
      ok: typeof result.ok === "boolean" ? result.ok : null,
      verified: typeof result.verified === "boolean" ? result.verified : null,
      warning: typeof result.warning === "string" ? result.warning : null,
      // Same validation as the open-row reader above: the channel lives in the
      // jsonb payload, so an unrecognised value is not a channel.
      channel: payload.channel === "cloud" || payload.channel === "local" ? payload.channel : null,
    });
  }
  return out;
}

/**
 * The newest transcript read of a session (a `peek_tab` carrying
 * `transcript`), answered or not. Its result is the durable copy of the
 * session's conversation: it still answers after the PTY is gone.
 */
export async function getLatestTranscriptRead(
  userId: string,
  tab: string,
  opts: { answeredOnly?: boolean } = {},
) {
  const [row] = await db
    .select()
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        eq(pendingCommands.type, "peek_tab"),
        sql`lower(${pendingCommands.payload}->>'tab') = lower(${tab})`,
        sql`${pendingCommands.payload}->'transcript' IS NOT NULL`,
        opts.answeredOnly ? sql`${pendingCommands.result}->>'ok' = 'true'` : undefined,
      ),
    )
    .orderBy(desc(pendingCommands.createdAt))
    .limit(1);
  return row ?? null;
}

/** How long a command held for a place waits before the builder tries again. */
export const SLOT_HOLD_SECONDS = 20;
/** After this long without a place, the hold ends and the refusal stands. */
export const SLOT_HOLD_MAX_MS = RUN_WAIT_MAX_HOURS * 60 * 60 * 1000;

/**
 * The builder was full: put the command back in the queue instead of failing
 * it. It is claimed again after SLOT_HOLD_SECONDS, and starts on the first
 * try that finds a place. False when it has waited SLOT_HOLD_MAX_MS — then
 * the caller records the refusal as a failure.
 */
export async function holdCommandForSlot(
  id: string,
  userId: string,
  reason: string,
  heldFor: "builder-full" | "next-idle" = "builder-full",
  laneHold: LaneHold | null = null,
) {
  const ownTabs = laneHold?.holding
    ? (await getRuntimeSnapshots(userId).catch(() => [])).flatMap((s) => s.openTabs ?? [])
    : [];
  const kept = laneHold && withOwnPlaces(laneHold, ownTabs);
  const rows = await db
    .update(pendingCommands)
    .set({
      claimedAt: null,
      // The computer said it did not begin: any one may take it next.
      payload: sql`(${pendingCommands.payload} - 'takenBy' - 'takenByPoller')
        || jsonb_build_object(
          'notBefore', to_char((now() + interval '1 second' * ${SLOT_HOLD_SECONDS}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          'heldFor', ${heldFor}::text,
          'heldReason', ${redactSecrets(reason)}::text,
          'heldLane', ${JSON.stringify(kept && { ...kept, detail: redactSecrets(kept.detail) })}::jsonb,
          'heldSince', coalesce(${pendingCommands.payload}->>'heldSince', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
        )`,
    })
    .where(
      and(
        eq(pendingCommands.id, id),
        eq(pendingCommands.userId, userId),
        isNull(pendingCommands.executedAt),
        inArray(pendingCommands.type, ["dispatch", "launch_agent"]),
        sql`coalesce((${pendingCommands.payload}->>'heldSince')::timestamptz, now()) > now() - interval '1 millisecond' * ${SLOT_HOLD_MAX_MS}`,
      ),
    )
    .returning({ id: pendingCommands.id });
  return rows.length > 0;
}

/**
 * Starts held for a place that this machine may claim: its builder channel,
 * addressed to it or to nobody (a server the person added: to it alone).
 * Counted for the runner's heartbeat; it changes nothing.
 */
export async function countQueuedForMachine(input: {
  userId: string;
  channel: RunnerChannel;
  machineId: string;
  addressedOnly: boolean;
}): Promise<number> {
  const addressed = sql`${pendingCommands.payload}->>'machineId' = ${input.machineId}`;
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, input.userId),
        isNull(pendingCommands.executedAt),
        inArray(pendingCommands.type, ["dispatch", "launch_agent"]),
        sql`${pendingCommands.payload}->>'heldFor' = 'builder-full'`,
        sql`coalesce(${pendingCommands.payload}->>'channel', ${input.channel}) = ${input.channel}`,
        input.addressedOnly
          ? addressed
          : sql`(${pendingCommands.payload}->>'machineId' IS NULL OR ${addressed})`,
      ),
    );
  return row?.count ?? 0;
}

/**
 * What the runner said when it opened a shell tab: `sealed` (it holds the
 * tab's key and types only sealed keys), `unsealed` (it opened the shell and
 * said nothing of the kind: a runner from before the sealed key lane), or
 * `pending` (no answer yet, or no such command). Read by the key route before
 * it sends sealed keys (lib/shell-key-lane.ts).
 */
export async function getOpenShellSealState(
  userId: string,
  tab: string,
): Promise<"sealed" | "unsealed" | "pending"> {
  const [row] = await db
    .select({ executedAt: pendingCommands.executedAt, result: pendingCommands.result })
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        eq(pendingCommands.type, "open_shell"),
        sql`${pendingCommands.payload}->>'tab' = ${tab}`,
      ),
    )
    .orderBy(desc(pendingCommands.createdAt))
    .limit(1);
  return openShellSealState(row ?? null);
}
