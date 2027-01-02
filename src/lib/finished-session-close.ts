/**
 * A session whose change is live closes by itself (R151), in every project.
 *
 * It asks where the change of each finished run is (the ledger every surface
 * reads, lib/feedback/fix-shipping), and closes the session once the site
 * serves it. The close is Loki's own kind (`auto`): the builder ends only that
 * session, and keeps one that is at work or holds work that is nowhere else
 * (lib/session-keep, R149). What it did stays under Earlier, with its proof.
 */
import type { SessionRecord } from "@/lib/session-index";
import type { FixShipping } from "@/lib/feedback/fix-shipping";

/** Quiet this long before it is closed: somebody may be reading or typing. */
export const LIVE_CLOSE_QUIET_MS = 30 * 60_000;
/** Runs older than this are no longer followed. */
const FOLLOW_MS = 7 * 24 * 60 * 60_000;
const MAX_PER_TICK = 20;

type Row = Pick<
  SessionRecord,
  | "tab"
  | "runId"
  | "origin"
  | "liveness"
  | "state"
  | "lastOutputAt"
  | "lastActivityAt"
  | "unsentInput"
  | "keptOpen"
  | "machine"
>;

/** Whether this open session has nothing left but its finished run. Pure. */
export function mayCloseWhenLive(row: Row, runId: string, now: number): boolean {
  const last = Date.parse(row.lastOutputAt ?? row.lastActivityAt ?? "");
  return (
    // Its newest run: a session given something else since is not finished.
    row.runId === runId &&
    // A session made for one piece of work; a project's own session stays.
    Boolean(row.tab?.includes("~")) &&
    row.origin === "loki_pty" &&
    row.liveness === "live_pty" &&
    (row.state === "idle" || row.state === "done") &&
    row.unsentInput !== true &&
    // The builder has this one on its own list to close.
    !row.keptOpen &&
    Number.isFinite(last) &&
    now - last >= LIVE_CLOSE_QUIET_MS
  );
}

/** Close the sessions whose change went live. Returns how many were told to. */
export async function closeLiveSessions(now = Date.now()): Promise<number> {
  const { db } = await import("@/db");
  const { ORCHESTRATION_OUTCOME, orchestrationRuns } =
    await import("@/db/schema/orchestration-runs");
  const { and, desc, gt, inArray } = await import("drizzle-orm");
  const { FIX_SHIP_STATE, fixNeedsRefresh } = await import("@/lib/feedback/fix-shipping");
  const { refreshFixShipping } = await import("@/lib/feedback/fix-shipping-refresh");
  const { reportedPrEvidence } = await import("@/lib/repo-evidence");
  const { runBranches, runReportedBranches, runEvidenceUntilMs, runHandoffCommit } =
    await import("@/lib/run-branches");
  const { loadSessionIndex } = await import("@/lib/session-index-load");
  const { getUserProjectByEntityId } = await import("@/db/queries/user-projects");
  const { enqueueTabCommand } = await import("@/db/queries/pending-commands");

  const runs = await db
    .select()
    .from(orchestrationRuns)
    .where(
      and(
        gt(orchestrationRuns.finishedAt, new Date(now - FOLLOW_MS)),
        inArray(orchestrationRuns.outcome, [
          ORCHESTRATION_OUTCOME.SUCCESS,
          ORCHESTRATION_OUTCOME.PARTIAL,
        ]),
      ),
    )
    .orderBy(desc(orchestrationRuns.finishedAt))
    .limit(500);
  const byUser = new Map<string, typeof runs>();
  for (const run of runs) byUser.set(run.userId, [...(byUser.get(run.userId) ?? []), run]);

  let looked = 0;
  let closed = 0;
  for (const [userId, mine] of byUser) {
    const rows = await loadSessionIndex(userId, now).catch(() => []);
    for (const run of mine) {
      const row = rows.find((r) => mayCloseWhenLive(r, run.id, now));
      if (!row?.tab || looked >= MAX_PER_TICK) continue;
      try {
        const payload = (run.payload ?? {}) as {
          fix?: FixShipping;
          evidence?: { kind: string; url: string; title: string };
          prUrl?: unknown;
        };
        let fix: FixShipping | null = payload.fix ?? null;
        if (fixNeedsRefresh(fix)) {
          looked += 1;
          const project = run.projectId
            ? await getUserProjectByEntityId(userId, run.projectId).catch(() => null)
            : null;
          fix = await refreshFixShipping({
            runId: run.id,
            userId,
            cached: fix,
            summaryDone: (run.summary as { done?: string } | null)?.done ?? null,
            evidence: payload.evidence ?? reportedPrEvidence(payload, run.finishedAt!.getTime()),
            gitUrl: project?.gitUrl ?? null,
            // Only read here: whether Loki may merge is decided elsewhere.
            autoShip: null,
            deployBroken: false,
            runStartedAt: run.startedAt,
            runBranches: { own: runBranches(run), reported: runReportedBranches(run) },
            runWork: { commit: runHandoffCommit(run), untilMs: runEvidenceUntilMs(run) },
            reportedPrUrl: typeof payload.prUrl === "string" ? payload.prUrl : null,
            liveUrl: project?.liveUrl ?? null,
          });
        }
        if (fix?.state !== FIX_SHIP_STATE.DEPLOYED || fix.unverified) continue;
        await enqueueTabCommand(userId, "close_tab", {
          tab: row.tab,
          auto: true,
          channel: row.machine === "cloud" ? "cloud" : "local",
        });
        closed += 1;
      } catch (e) {
        console.error(`[live-close] ${run.id}: ${(e as Error).message}`);
      }
    }
  }
  return closed;
}
