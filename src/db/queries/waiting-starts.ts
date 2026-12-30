/**
 * The starts this account has in the queue and not on a computer yet, with
 * why each waits and its place in line (R134-15). A session being brought
 * back says so until it is open, wherever it is shown.
 */
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { pendingCommands } from "@/db/schema";
import { LAUNCH_CANCELLED } from "@/db/queries/pending-commands";
import { placeOf } from "@/db/queries/queue-wait";
import type { LaunchFacts, TakeOverFacts } from "@/lib/activity-system-lines";
import { builderSlotWaitLine, executionLineFor, waitingStartLine } from "@/lib/execution-status";
import { providerLabel } from "@/lib/agent-labels";
import { projectTitle } from "@/lib/project-display";
import { baseProjectKey } from "@/lib/run-tab";
import { heldReasons, waitEstimate } from "@/lib/queue-wait";
import { sessionTitleFor } from "@/lib/session-model";

const LOOK_BACK_MS = 24 * 60 * 60_000;

export type WaitingStart = {
  /** The command that waits; cancelling a start with no run needs it. */
  id: string;
  tab: string;
  channel: string | null;
  agent: string | null;
  model: string | null;
  effort: string | null;
  /** The name the person gave it, or what it was asked. */
  title: string | null;
  askedAt: string;
  runId: string | null;
  resume: boolean;
  prompt: string;
  /** A computer has it now: it is starting, not waiting. */
  starting: boolean;
  /** It was held because there was no place or memory. */
  held: boolean;
  line: string;
};

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

export async function listWaitingStarts(userId: string, now = Date.now()): Promise<WaitingStart[]> {
  const rows = await db
    .select({
      id: pendingCommands.id,
      createdAt: pendingCommands.createdAt,
      payload: pendingCommands.payload,
      claimedAt: pendingCommands.claimedAt,
    })
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        inArray(pendingCommands.type, ["dispatch", "launch_agent"]),
        isNull(pendingCommands.executedAt),
        gt(pendingCommands.createdAt, new Date(now - LOOK_BACK_MS)),
      ),
    )
    .orderBy(asc(pendingCommands.createdAt))
    .limit(100);
  const isHeld = (r: (typeof rows)[number]) => {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    return r.claimedAt === null && Boolean(p.heldLane ?? p.heldReason);
  };
  // Only asked when something is held: this list is read on every page.
  const waits = rows.some(isHeld) ? await lastHeldWaits(userId, now).catch(() => []) : [];
  const reasonNow = heldReasons(rows.filter(isHeld));
  return rows.flatMap((r) => {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const tab = typeof p.tab === "string" ? p.tab : null;
    if (!tab) return [];
    const starting = r.claimedAt !== null;
    const reason = reasonNow.get(r) ?? p.heldLane ?? p.heldReason ?? null;
    return [
      {
        id: r.id,
        tab,
        channel: text(p.channel),
        agent: text(p.agent),
        model: text(p.model),
        effort: text(p.effort),
        title:
          sessionTitleFor({
            title: text(p.name),
            request: text(p.initialPrompt) ?? text(p.prompt),
          }) ?? null,
        askedAt: r.createdAt.toISOString(),
        runId: typeof p.runId === "string" ? p.runId : null,
        resume: p.resume === true,
        prompt: typeof p.prompt === "string" ? p.prompt : "",
        starting,
        held: Boolean(reason),
        line:
          starting && !reason
            ? "Starting now."
            : [
                waitingStartLine(reason, placeOf(r, rows) ?? 1),
                isHeld(r) ? waitEstimate(waits, now - r.createdAt.getTime()) : null,
              ]
                .filter(Boolean)
                .join(" "),
      },
    ];
  });
}

/** How long the held starts of the last two weeks waited until a computer took them. */
async function lastHeldWaits(userId: string, now: number): Promise<number[]> {
  const rows = await db
    .select({ createdAt: pendingCommands.createdAt, executedAt: pendingCommands.executedAt })
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        inArray(pendingCommands.type, ["dispatch", "launch_agent"]),
        isNotNull(pendingCommands.executedAt),
        gt(pendingCommands.createdAt, new Date(now - 14 * LOOK_BACK_MS)),
        sql`${pendingCommands.payload}->>'heldSince' is not null`,
        sql`${pendingCommands.result}->>'ok' = 'true'`,
      ),
    )
    .orderBy(desc(pendingCommands.createdAt))
    .limit(15);
  return rows.flatMap((r) =>
    r.executedAt ? [r.executedAt.getTime() - r.createdAt.getTime()] : [],
  );
}

/** The New session starts of this account since a time, for Activity (R33). */
export async function listLaunches(userId: string, since: Date): Promise<LaunchFacts[]> {
  const rows = await db
    .select({
      id: pendingCommands.id,
      createdAt: pendingCommands.createdAt,
      executedAt: pendingCommands.executedAt,
      payload: pendingCommands.payload,
      result: pendingCommands.result,
    })
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        eq(pendingCommands.type, "launch_agent"),
        gt(pendingCommands.createdAt, since),
      ),
    )
    .orderBy(desc(pendingCommands.createdAt))
    .limit(40);
  return rows.flatMap((r) => {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const tab = text(p.tab);
    const result = r.result as { ok?: unknown; error?: unknown } | null;
    // The home terminal opens by itself; it is not a start somebody made. Work
    // handed on has a line of its own (listTakeOvers), unless it could not start.
    if (!tab || p.home === true) return [];
    if (text(p.takeOverFrom) && r.executedAt && result?.ok !== false) return [];
    const error = text(result?.error);
    const heldAt = Date.parse(text(p.heldSince) ?? "");
    const reason = p.heldLane ?? p.heldReason ?? null;
    return [
      {
        id: r.id,
        tab,
        title: projectTitle({ name: baseProjectKey(tab) }) + (text(p.name) ? ` · ${p.name}` : ""),
        askedAt: r.createdAt,
        heldAt: Number.isFinite(heldAt) ? new Date(heldAt) : null,
        heldLine: reason ? builderSlotWaitLine(reason) : null,
        endedAt: r.executedAt,
        ok: result?.ok !== false,
        cancelled: Boolean(error?.startsWith(LAUNCH_CANCELLED)),
        // The machine's own text is paths and codes: the session shows it.
        error: executionLineFor(error),
      },
    ];
  });
}

/**
 * Work another AI tool took over since a time, when the first ran out (R13).
 * Only what a machine took and did not refuse. A move to another machine is a
 * record of its own (listMachineMoves).
 */
export async function listTakeOvers(
  userId: string,
  since: Date,
  machineName: (channel: string) => string | null,
): Promise<TakeOverFacts[]> {
  const rows = await db
    .select({
      id: pendingCommands.id,
      executedAt: pendingCommands.executedAt,
      payload: pendingCommands.payload,
      result: pendingCommands.result,
    })
    .from(pendingCommands)
    .where(
      and(
        eq(pendingCommands.userId, userId),
        gt(pendingCommands.createdAt, since),
        isNotNull(pendingCommands.executedAt),
        eq(pendingCommands.type, "launch_agent"),
        sql`coalesce(${pendingCommands.payload}->>'handoffFrom', ${pendingCommands.payload}->>'takeOverFrom') is not null`,
      ),
    )
    .orderBy(desc(pendingCommands.createdAt))
    .limit(40);
  return rows.flatMap((r) => {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const tab = text(p.tab);
    const agent = text(p.agent);
    const fromTool = text(p.handoffFrom) ?? text(p.takeOverFrom);
    const channel = text(p.channel);
    const result = r.result as { ok?: unknown } | null;
    if (!tab || !agent || !fromTool || !r.executedAt || result?.ok === false) return [];
    return [
      {
        id: r.id,
        tab,
        at: r.executedAt,
        tool: providerLabel(agent),
        fromTool: providerLabel(fromTool),
        channel,
        until: typeof p.handoffUntil === "number" ? p.handoffUntil : null,
        machine: channel ? machineName(channel) : null,
      },
    ];
  });
}
