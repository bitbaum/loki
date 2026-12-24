import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { runEvents, type NewRunEvent, type RunEventKind } from "@/db/schema/run-events";
import { orchestrationRuns } from "@/db/schema/orchestration-runs";
import type { LedgerRun } from "@/lib/analyzer/waits";
import { RUN_TAB_SEPARATOR } from "@/lib/run-tab";
import { guardSinkRow, redactSecrets, redactSecretsDeep } from "@/lib/secret-redact";

// Dedup/plumbing acks that aren't a real cause — a re-claim of an already-done
// command emits a "blocked: already-done" event that would otherwise masquerade
// as the failure reason.
const NOISE_BLOCKED_REASON = /^already[ -]done$/i;

/**
 * The meaningful "why it failed" per run: the latest blocked-event reason that
 * isn't dedup noise. Reaped timeouts store a circular payload.error ("timed out
 * — exceeded max duration"); the ACTUAL cause ("agent isn't generating", "not
 * authenticated (401)") lives in these events. Batched so the Activity digest
 * can show the real reason in one page load instead of a transcript dig.
 */
export async function getBlockedReasonsForRuns(runIds: string[]): Promise<Map<string, string>> {
  if (runIds.length === 0) return new Map();
  const rows = await db
    .select({ runId: runEvents.runId, detail: runEvents.detail })
    .from(runEvents)
    .where(and(inArray(runEvents.runId, runIds), eq(runEvents.kind, "blocked")))
    .orderBy(asc(runEvents.createdAt));
  const out = new Map<string, string>();
  for (const r of rows) {
    const raw = (r.detail as { reason?: unknown } | null)?.reason;
    // Read-side net: rows written before the write guard (2026-12) can still
    // carry a runner's raw git error, credential header and all.
    const reason = typeof raw === "string" ? redactSecrets(raw.trim()) : "";
    if (!reason || NOISE_BLOCKED_REASON.test(reason)) continue;
    out.set(r.runId, reason); // ascending order → the last meaningful reason wins
  }
  return out;
}

/**
 * Append one hop to the run ledger. Fire-and-forget at call sites (never
 * block or fail the hop itself because telemetry hiccuped) — but callers
 * should `void emitRunEvent(...)` explicitly so intent is visible.
 */
export async function emitRunEvent(
  runId: string,
  userId: string,
  kind: RunEventKind,
  detail?: Record<string, unknown>,
): Promise<void> {
  // DB-write guard: a reason is often a runner's error text (2026-12-13).
  const row: NewRunEvent = guardSinkRow("run_events", {
    runId,
    userId,
    kind,
    detail: detail ?? null,
  });
  await db
    .insert(runEvents)
    .values(row)
    .catch((err) => {
      console.error("[run-events] emit failed:", kind, runId, err);
    });
}

/**
 * Latest hop per run — for feedback Watch step summaries. Ascending fetch then
 * last-write-wins so a small IN list stays one query.
 */
export async function getLatestRunEventKinds(runIds: string[]): Promise<Map<string, RunEventKind>> {
  if (runIds.length === 0) return new Map();
  const rows = await db
    .select({ runId: runEvents.runId, kind: runEvents.kind })
    .from(runEvents)
    .where(inArray(runEvents.runId, runIds))
    .orderBy(asc(runEvents.createdAt));
  const out = new Map<string, RunEventKind>();
  for (const r of rows) out.set(r.runId, r.kind);
  return out;
}

/** Full event trail for one run — progressive disclosure under Watch. */
export async function listRunEventsForRun(
  runId: string,
  userId: string,
  limit = 40,
): Promise<{ kind: RunEventKind; detail: Record<string, unknown> | null; createdAt: Date }[]> {
  const rows = await db
    .select({
      kind: runEvents.kind,
      detail: runEvents.detail,
      createdAt: runEvents.createdAt,
      userId: runEvents.userId,
    })
    .from(runEvents)
    .where(and(eq(runEvents.runId, runId), eq(runEvents.userId, userId)))
    .orderBy(asc(runEvents.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
  return rows.map((r) => ({
    kind: r.kind,
    detail: redactSecretsDeep((r.detail as Record<string, unknown> | null) ?? null),
    createdAt: r.createdAt,
  }));
}

/**
 * What Loki's watchdog did for this account since a time: each planned
 * resume, resume and pause, newest first, with the project it was about.
 * Activity lists them (redesign PRD 0A.2: every watchdog action is an
 * Activity line).
 */
export async function listWatchdogEvents(
  userId: string,
  since: Date,
  limit = 50,
): Promise<{ id: string; at: Date; action: string; text: string; projectKey: string | null }[]> {
  const rows = await db
    .select({
      id: runEvents.id,
      at: runEvents.createdAt,
      detail: runEvents.detail,
      projectKey: orchestrationRuns.projectKey,
    })
    .from(runEvents)
    .leftJoin(orchestrationRuns, eq(orchestrationRuns.id, runEvents.runId))
    .where(
      and(
        eq(runEvents.userId, userId),
        eq(runEvents.kind, "watchdog"),
        gt(runEvents.createdAt, since),
      ),
    )
    .orderBy(desc(runEvents.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    action: typeof r.detail?.action === "string" ? r.detail.action : "",
    text: typeof r.detail?.text === "string" ? r.detail.text : "",
    projectKey: r.projectKey ?? null,
  }));
}

/** A project's runs since a time, each with its ledger, for the time report
 *  (lib/analyzer/waits). Its extra sessions count as the project's. */
export async function listLedgerRuns(
  userId: string,
  projectName: string,
  since: Date,
): Promise<LedgerRun[]> {
  const runs = await db
    .select({
      id: orchestrationRuns.id,
      startedAt: orchestrationRuns.startedAt,
      finishedAt: orchestrationRuns.finishedAt,
    })
    .from(orchestrationRuns)
    .where(
      and(
        eq(orchestrationRuns.userId, userId),
        gt(orchestrationRuns.startedAt, since),
        sql`split_part(lower(${orchestrationRuns.projectKey}), ${RUN_TAB_SEPARATOR}, 1) = lower(${projectName})`,
      ),
    )
    .orderBy(desc(orchestrationRuns.startedAt))
    .limit(300);
  if (runs.length === 0) return [];
  const events = await db
    .select({
      runId: runEvents.runId,
      kind: runEvents.kind,
      at: runEvents.createdAt,
      reason: sql<string | null>`${runEvents.detail}->>'reason'`,
    })
    .from(runEvents)
    .where(
      and(
        eq(runEvents.userId, userId),
        inArray(
          runEvents.runId,
          runs.map((r) => r.id),
        ),
      ),
    )
    .orderBy(asc(runEvents.createdAt));
  const byRun = new Map<string, LedgerRun["events"][number][]>();
  for (const { runId, at, ...e } of events) {
    const list = byRun.get(runId) ?? [];
    list.push({ ...e, at: at.getTime() });
    byRun.set(runId, list);
  }
  return runs.map((r) => ({
    id: r.id,
    startedAt: r.startedAt.getTime(),
    finishedAt: r.finishedAt?.getTime() ?? null,
    events: byRun.get(r.id) ?? [],
  }));
}
