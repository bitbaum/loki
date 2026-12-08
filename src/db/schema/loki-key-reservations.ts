import { pgTable, uuid, text, timestamp, doublePrecision, index } from "drizzle-orm/pg-core";
import { users } from "./users";
import { orchestrationRuns } from "./orchestration-runs";

/**
 * One row per run started on Loki's own key, made BEFORE the run starts
 * (db/queries/loki-key-spend.ts reserveLokiKeyRun). The month's spend on the
 * key is each row's run cost once recorded, else its reserve — so the global
 * cap (config/welcome-changes.ts LOKI_KEY_MONTHLY_CAP_CHF) holds against
 * concurrent starts and against runs whose cost is not known yet.
 *
 * Kept when the account or the run goes (set null): it is what Loki spent.
 */
export const lokiKeyReservations = pgTable(
  "loki_key_reservations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    runId: uuid("run_id").references(() => orchestrationRuns.id, { onDelete: "set null" }),
    /** lib/build-engine/allowance.ts RUN_ENGINE: loki-welcome, loki-plan, loki-operator. */
    engine: text("engine").notNull(),
    reservedUsd: doublePrecision("reserved_usd").notNull(),
    /** The first instant of the UTC month the reservation counts against. */
    month: timestamp("month", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_loki_key_reservations_month").on(t.month),
    index("idx_loki_key_reservations_run").on(t.runId),
  ],
);

export type LokiKeyReservation = typeof lokiKeyReservations.$inferSelect;
