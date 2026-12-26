/** What a start is waiting for, read from its command, its project's line and
 *  the builder's last report (lib/queue-wait says it). */
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { orchestrationRuns, pendingCommands } from "@/db/schema";
import { getBuilderPresence } from "@/db/queries/runner-presence";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { findQueueBlockers } from "@/db/queries/pending-commands";
import { isHeartbeatFresh } from "@/lib/builder-presence";
import { queuedBehindSentence } from "@/lib/dispatch-status";
import { priorityRank } from "@/lib/dispatch-priority";
import { queueWait, type QueueWait } from "@/lib/queue-wait";

const START_TYPES = ["dispatch", "launch_agent"];
const LIST_LIMIT = 50;

type StartRow = {
  id: string;
  type: string;
  payload: unknown;
  createdAt: Date;
  claimedAt: Date | null;
  executedAt: Date | null;
};

/** What decides a start's place in line. */
type InLine = Pick<StartRow, "id" | "payload" | "createdAt" | "claimedAt">;

export type WaitingStartInfo = {
  commandId: string;
  runId: string | null;
  tab: string;
  title: string | null;
  wait: QueueWait;
  /** What decides whether a computer may take it: for finding out why none does. */
  queue: {
    type: string;
    priority: string | null;
    channel: string | null;
    /** When it may be tried (again), ISO. Long past: it is passed over. */
    dueAt: string | null;
    /** Only one computer may take it. */
    oneMachine: boolean;
    /** A computer took it and never answered: only that one may go on. */
    takenBefore: boolean;
  };
};

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value : null;

const columns = {
  id: pendingCommands.id,
  type: pendingCommands.type,
  payload: pendingCommands.payload,
  createdAt: pendingCommands.createdAt,
  claimedAt: pendingCommands.claimedAt,
  executedAt: pendingCommands.executedAt,
};

/** Every start no computer has finished opening, in the order they were asked for. */
async function openStarts(userId: string): Promise<StartRow[]> {
  return db
    .select(columns)
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        inArray(pendingCommands.type, START_TYPES),
        isNull(pendingCommands.executedAt),
      ),
    )
    .orderBy(asc(pendingCommands.createdAt))
    .limit(LIST_LIMIT);
}

/** Its place among the starts the same builder still has to take (1 = next). */
export function placeOf(row: InLine, starts: readonly InLine[]): number | null {
  if (row.claimedAt) return null;
  const facts = (r: InLine) => {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    return {
      channel: text(p.channel) ?? "",
      rank: priorityRank(p.priority),
      at: r.createdAt.getTime(),
    };
  };
  const own = facts(row);
  const ahead = starts.filter((other) => {
    if (other.id === row.id || other.claimedAt) return false;
    const theirs = facts(other);
    if (theirs.channel !== own.channel) return false;
    return theirs.rank < own.rank || (theirs.rank === own.rank && theirs.at < own.at);
  });
  return ahead.length + 1;
}

/** The place of one start that no computer has taken yet, or null. */
export async function placeInLine(userId: string, commandId: string): Promise<number | null> {
  const starts = await openStarts(userId);
  const own = starts.find((s) => s.id === commandId);
  return own ? placeOf(own, starts) : null;
}

async function describe(
  userId: string,
  rows: readonly StartRow[],
  starts: readonly StartRow[],
  delivered: ReadonlySet<string>,
): Promise<WaitingStartInfo[]> {
  const now = Date.now();
  const payloads = rows.map((row) => (row.payload ?? {}) as Record<string, unknown>);
  const waitingRuns = rows.flatMap((row, i) => {
    const runId = text(payloads[i]!.runId);
    return runId && !row.claimedAt ? [runId] : [];
  });
  const [presence, snapshots, blockers] = await Promise.all([
    getBuilderPresence(userId),
    getRuntimeSnapshots(userId),
    findQueueBlockers(waitingRuns),
  ]);
  const fresh = snapshots.filter((s) => isHeartbeatFresh(s.observedAt, now));

  return rows.flatMap((row, i) => {
    const p = payloads[i]!;
    const tab = text(p.tab);
    // The home terminal is opened by the page that shows it, which says so.
    if (!tab || p.home === true) return [];
    const runId = text(p.runId);
    const channel = text(p.channel);
    const reports = fresh.filter((s) => !channel || s.channel === channel);
    const same = (name: string) => name.toLowerCase() === tab.toLowerCase();
    const blocker = runId ? blockers.get(runId) : undefined;
    const wait = queueWait({
      now,
      createdAt: row.createdAt.getTime(),
      claimedAt: row.claimedAt?.getTime() ?? null,
      executedAt: row.executedAt?.getTime() ?? null,
      delivered: Boolean(runId && delivered.has(runId)),
      heldFor: p.heldFor,
      heldLane: p.heldLane,
      heldReason: p.heldReason,
      connected: channel === "cloud" || channel === "local" ? presence[channel] : presence.any,
      laneOpen:
        // A task for a session that is already open waits for its turn, not
        // for a session.
        !row.claimedAt
          ? false
          : reports.length > 0
            ? reports.some((s) => (s.openTabs ?? []).some(same))
            : null,
      waitsForHeavyLock: reports.some((s) =>
        (s.panes ?? []).some((pane) => same(pane.tab) && Boolean(pane.heavyLockWaitSince)),
      ),
      behind: blocker ? queuedBehindSentence(blocker, new Date(now)) : null,
      position: placeOf(row, starts),
    });
    if (!wait) return [];
    return [
      {
        commandId: row.id,
        runId,
        tab,
        title: text(p.name) ?? text(p.promptLabel),
        wait,
        queue: {
          type: row.type,
          priority: text(p.priority),
          channel,
          dueAt: text(p.notBefore),
          oneMachine: text(p.machineId) !== null,
          takenBefore: text(p.takenBy) !== null,
        },
      },
    ];
  });
}

/** Every session and run asked for that is not open yet, with why it waits.
 *  The plain list of them is waiting-starts.listWaitingStarts. */
export async function explainWaitingStarts(userId: string): Promise<WaitingStartInfo[]> {
  const starts = await openStarts(userId);
  return starts.length > 0 ? describe(userId, starts, starts, new Set()) : [];
}

/** Why this run waits, or null when it does not. */
export async function waitOfRun(userId: string, runId: string): Promise<WaitingStartInfo | null> {
  const [[row], [run]] = await Promise.all([
    db
      .select(columns)
      .from(pendingCommands)
      .where(
        and(
          eq(pendingCommands.userId, userId),
          inArray(pendingCommands.type, START_TYPES),
          sql`${pendingCommands.payload}->>'runId' = ${runId}`,
        ),
      )
      .orderBy(desc(pendingCommands.createdAt))
      .limit(1),
    db
      .select({ payload: orchestrationRuns.payload, finishedAt: orchestrationRuns.finishedAt })
      .from(orchestrationRuns)
      .where(and(eq(orchestrationRuns.id, runId), eq(orchestrationRuns.userId, userId)))
      .limit(1),
  ]);
  if (!row || !run || run.finishedAt) return null;
  const arrived = Boolean(run.payload?.deliveredAt || run.payload?.lastProgressAt);
  const [info] = await describe(
    userId,
    [row],
    await openStarts(userId),
    new Set(arrived ? [runId] : []),
  );
  return info ?? null;
}
