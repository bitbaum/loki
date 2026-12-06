/**
 * The global monthly cap on Loki's own key (config/welcome-changes.ts
 * LOKI_KEY_MONTHLY_CAP_CHF), kept by reservation:
 *
 *   spent this month = Σ over this month's reservations of countedUsd:
 *                        max(reserve, reported cost) while the run is open
 *                        or its final usage is not in; the recorded cost
 *                        once it is finished, final and fully priced
 *                    + Σ recorded cost of this month's runs on a Loki engine
 *                        that have no reservation (runs from before the
 *                        reservations existed: counted, never forgotten)
 *
 * reserveLokiKeyRun takes a transaction-scoped advisory lock, reads that sum,
 * and inserts the reservation only if sum + reserve fits under the cap. Two
 * dispatches starting at the same instant are serialized by the lock, so the
 * second sees the first's reserve: the cap cannot be overshot by starting
 * runs.
 *
 * Why not "the reported cost replaces the reserve" (Skif DLE-24 B2): runners
 * post cumulative usage every heartbeat, so the first one, seconds in at a
 * few cents, freed the whole USD 2 under the lock and let N more runs start;
 * each then grew without bound. And usage is self-reported with the owner's
 * own token (a tenant's agent on a private builder can post low numbers), so
 * a report may only RAISE what an open run counts, never lower it below its
 * reserve. The provider-side monthly spend limit on the key is the backstop.
 */
import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { lokiKeyReservations, orchestrationRuns } from "@/db/schema";
import { RUN_ENGINE, LOKI_KEY_ENGINES } from "@/lib/build-engine/allowance";
import {
  CHF_PER_USD,
  LOKI_KEY_MONTHLY_CAP_CHF,
  LOKI_KEY_RUN_RESERVE_USD,
} from "@/config/welcome-changes";
import { monthStart } from "@/db/queries/build-allowance";

type Runner = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The cap in USD at list rates, the unit run costs are recorded in. */
export const lokiKeyCapUsd = () => LOKI_KEY_MONTHLY_CAP_CHF / CHF_PER_USD;

/** Would one more run's reserve still fit? Pure. */
export function fitsUnderCap(spentUsd: number, reserveUsd = LOKI_KEY_RUN_RESERVE_USD): boolean {
  return spentUsd + reserveUsd <= lokiKeyCapUsd() + 1e-9;
}

/**
 * What one reservation counts against the cap, in USD. Pure; the SQL in
 * lokiKeySpentUsdThisMonth is the same rule (scripts/test/loki-key-cap.ts
 * holds them together).
 */
export function countedReservationUsd(r: {
  reservedUsd: number;
  costUsd: number | null;
  finished: boolean;
  final: boolean;
  unpriced: boolean;
}): number {
  const settled = r.finished && r.final && !r.unpriced && r.costUsd != null;
  if (settled) return r.costUsd as number;
  return Math.max(r.costUsd ?? 0, r.reservedUsd);
}

/** What Loki's key has spent or holds reserved this month, in USD. */
export async function lokiKeySpentUsdThisMonth(
  now = new Date(),
  run: Runner = db,
): Promise<number> {
  const month = monthStart(now);
  const [reserved] = await run
    .select({
      usd: sql<number>`coalesce(sum(case
        when ${orchestrationRuns.finishedAt} is not null
          and ${orchestrationRuns.usageDetail}->>'final' = 'true'
          and ${orchestrationRuns.usageDetail}->'unpricedModels' is null
          and ${orchestrationRuns.costUsd} is not null
        then ${orchestrationRuns.costUsd}
        else greatest(coalesce(${orchestrationRuns.costUsd}, 0), ${lokiKeyReservations.reservedUsd})
      end), 0)::float`,
    })
    .from(lokiKeyReservations)
    .leftJoin(orchestrationRuns, eq(orchestrationRuns.id, lokiKeyReservations.runId))
    .where(eq(lokiKeyReservations.month, month));
  const [unreserved] = await run
    .select({ usd: sql<number>`coalesce(sum(${orchestrationRuns.costUsd}), 0)::float` })
    .from(orchestrationRuns)
    .leftJoin(lokiKeyReservations, eq(lokiKeyReservations.runId, orchestrationRuns.id))
    .where(
      and(
        gte(orchestrationRuns.startedAt, month),
        inArray(sql`${orchestrationRuns.payload}->>'engine'`, [...LOKI_KEY_ENGINES]),
        isNull(lokiKeyReservations.id),
      ),
    );
  return (reserved?.usd ?? 0) + (unreserved?.usd ?? 0);
}

/** Is the month's cap reached (no room for one more run's reserve)? */
export async function lokiKeyCapReached(now = new Date()): Promise<boolean> {
  return !fitsUnderCap(await lokiKeySpentUsdThisMonth(now));
}

/** The lock every reservation takes: one key, one queue. */
export const LOKI_KEY_LOCK = "loki-key-monthly-cap";

/**
 * Reserve one run's estimated cost against the cap, or null when it does not
 * fit. Serialized by a transaction-scoped advisory lock (released at commit).
 */
export async function reserveLokiKeyRun(
  input: { userId: string; engine: string; reserveUsd?: number },
  now = new Date(),
): Promise<{ id: string } | null> {
  const reserveUsd = input.reserveUsd ?? LOKI_KEY_RUN_RESERVE_USD;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${LOKI_KEY_LOCK}))`);
    const spent = await lokiKeySpentUsdThisMonth(now, tx);
    if (!fitsUnderCap(spent, reserveUsd)) return null;
    const [row] = await tx
      .insert(lokiKeyReservations)
      .values({
        userId: input.userId,
        engine: input.engine,
        reservedUsd: reserveUsd,
        month: monthStart(now),
      })
      .returning({ id: lokiKeyReservations.id });
    return row ?? null;
  });
}

/** The run a reservation was for, once it is open: its cost settles the reserve
 *  when the run is finished with final usage (countedReservationUsd). */
export async function attachLokiKeyReservation(reservationId: string, runId: string) {
  await db
    .update(lokiKeyReservations)
    .set({ runId })
    .where(and(eq(lokiKeyReservations.id, reservationId), isNull(lokiKeyReservations.runId)));
}

/** A reservation whose run never started: give the room back. */
export async function releaseLokiKeyReservation(reservationId: string) {
  await db
    .delete(lokiKeyReservations)
    .where(and(eq(lokiKeyReservations.id, reservationId), isNull(lokiKeyReservations.runId)));
}

export { RUN_ENGINE };
