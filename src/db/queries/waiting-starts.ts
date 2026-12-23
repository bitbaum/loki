/**
 * The starts this account has in the queue and not on a computer yet, with
 * why each waits and its place in line (R134-15). A session being brought
 * back says so until it is open, wherever it is shown.
 */
import { and, asc, eq, gt, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { pendingCommands } from "@/db/schema";
import { waitingStartLine } from "@/lib/execution-status";

const LOOK_BACK_MS = 24 * 60 * 60_000;

export type WaitingStart = {
  tab: string;
  runId: string | null;
  resume: boolean;
  prompt: string;
  /** A computer has it now: it is starting, not waiting. */
  starting: boolean;
  /** It was held because there was no place or memory. */
  held: boolean;
  line: string;
};

export async function listWaitingStarts(userId: string, now = Date.now()): Promise<WaitingStart[]> {
  const rows = await db
    .select({ payload: pendingCommands.payload, claimedAt: pendingCommands.claimedAt })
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
  const ahead = new Map<string, number>();
  return rows.flatMap((r) => {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const tab = typeof p.tab === "string" ? p.tab : null;
    if (!tab) return [];
    const starting = r.claimedAt !== null;
    const where = typeof p.channel === "string" ? p.channel : "any";
    const position = (ahead.get(where) ?? 0) + 1;
    if (!starting) ahead.set(where, position);
    const reason = p.heldLane ?? p.heldReason ?? null;
    return [
      {
        tab,
        runId: typeof p.runId === "string" ? p.runId : null,
        resume: p.resume === true,
        prompt: typeof p.prompt === "string" ? p.prompt : "",
        starting,
        held: Boolean(reason),
        line: starting && !reason ? "Starting now." : waitingStartLine(reason, position),
      },
    ];
  });
}
