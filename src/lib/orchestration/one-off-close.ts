import type { RunnerChannel } from "@/db/schema/pending-commands";

/**
 * A fresh one-off session (inject `session: "fresh"`) is closed when its run
 * closes, however it closes, EXCEPT a successful one: that stays open idle
 * (ONE_OFF_IDLE_TIMEOUT_MS, below).
 *
 * It was closed only when its own handoff closed the run. A one-off that never
 * reported, was reaped, ended on a refused ack or a runner restart kept its
 * agent open in its lane: free to go on to something else, and holding one of
 * the project's lanes and one of the builder's agent sessions until somebody
 * closed it by hand.
 *
 * Called from notifyRunClosed, which every close path calls once per closed
 * run (the funnel, the reaper, refusals, the runner's own reports).
 */

/**
 * Idle lanes: a one-off that FINISHED SUCCESSFULLY stays open, idle, so its
 * session can be read and followed up. It closes on POST /api/control/close-tab
 * or after this long (swept hourly by crons/reap-stale-runs). Failed runs close
 * with their run. An idle lane holds no run row that counts as open, so it is
 * not a working lane against the lane cap; the agent is at its prompt, running
 * nothing heavy.
 */
export const ONE_OFF_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

/** A run's tab closes with the run unless the run succeeded. Pure. */
export function closesWithRun(outcome: unknown): boolean {
  return outcome !== "success";
}

/** The tab to close and the builder it is on, for a closed one-off run. Pure. */
export function oneOffTabToClose(
  payload: unknown,
): { tab: string; channel?: RunnerChannel } | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as { oneOff?: unknown; sessionTab?: unknown; oneOffChannel?: unknown };
  if (p.oneOff !== true) return null;
  if (typeof p.sessionTab !== "string" || !p.sessionTab.includes("~")) return null;
  const channel =
    p.oneOffChannel === "cloud" || p.oneOffChannel === "local" ? p.oneOffChannel : undefined;
  return { tab: p.sessionTab, ...(channel ? { channel } : {}) };
}

/**
 * The builder to close a one-off on: the one its dispatch command names now,
 * else the one recorded when it was queued. A queued dispatch can be moved to
 * the other builder (the one-tap reroute rewrites the command's channel), and
 * a close sent to the first one would answer "nothing to close" and leave the
 * session running on the second. Pure.
 */
export function closeChannelFor(
  commandChannel: unknown,
  recorded: RunnerChannel | undefined,
): RunnerChannel | undefined {
  return commandChannel === "cloud" || commandChannel === "local" ? commandChannel : recorded;
}

/**
 * What the builder is told when Loki closes a one-off by itself. `auto` is
 * the difference from a person's close: the builder does not end a session
 * that is waiting for the heavy-step lock, holds it, or has uncommitted or
 * unpushed work in its own folder; it closes it later, once it is free and
 * quiet (lib/session-keep). On 2026-12-05 this close ended a lane with 144
 * uncommitted files while it waited for another lane's verify. Pure.
 */
export function oneOffClosePayload(
  tab: string,
  channel: RunnerChannel | undefined,
): { tab: string; auto: true; channel?: RunnerChannel } {
  return { tab, auto: true, ...(channel ? { channel } : {}) };
}

/** Queue close_tab for a closed one-off run. Best effort; never throws. */
export async function closeOneOffSession(
  run: {
    userId: string;
    payload: unknown;
    outcome?: unknown;
  },
  opts: { force?: boolean } = {},
): Promise<boolean> {
  if (!opts.force && !closesWithRun(run.outcome)) return false;
  const target = oneOffTabToClose(run.payload);
  if (!target) return false;
  try {
    const { enqueueTabCommand, getCommandById } = await import("@/db/queries/pending-commands");
    const commandId = (run.payload as { commandId?: unknown }).commandId;
    const command =
      typeof commandId === "string" ? await getCommandById(commandId).catch(() => null) : null;
    const channel = closeChannelFor(
      command && command.userId === run.userId
        ? (command.payload as { channel?: unknown } | null)?.channel
        : undefined,
      target.channel,
    );
    await enqueueTabCommand(run.userId, "close_tab", oneOffClosePayload(target.tab, channel));
    return true;
  } catch (err) {
    console.error("[one-off-close] close_tab failed:", err);
    return false;
  }
}

/**
 * Close one-offs that finished successfully and have sat idle past
 * ONE_OFF_IDLE_TIMEOUT_MS. The window is bounded (one hour wide) so an hourly
 * sweep reaches each once or twice; closing a closed tab is a no-op.
 */
export async function sweepIdleOneOffs(now = Date.now()): Promise<number> {
  try {
    const { db } = await import("@/db");
    const { orchestrationRuns } = await import("@/db/schema/orchestration-runs");
    const { and, eq, gt, lt, sql } = await import("drizzle-orm");
    const rows = await db
      .select()
      .from(orchestrationRuns)
      .where(
        and(
          eq(orchestrationRuns.outcome, "success"),
          sql`${orchestrationRuns.payload} ->> 'oneOff' = 'true'`,
          lt(orchestrationRuns.finishedAt, new Date(now - ONE_OFF_IDLE_TIMEOUT_MS)),
          gt(
            orchestrationRuns.finishedAt,
            new Date(now - ONE_OFF_IDLE_TIMEOUT_MS - 60 * 60 * 1000),
          ),
        ),
      );
    let n = 0;
    for (const r of rows) if (await closeOneOffSession(r, { force: true })) n++;
    return n;
  } catch (err) {
    console.error("[one-off-close] idle sweep failed:", err);
    return 0;
  }
}
