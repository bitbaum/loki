import { pgTable, text, timestamp, integer, primaryKey } from "drizzle-orm/pg-core";

/**
 * A DB-backed counter for actions that cost Loki something real, shared by
 * every app process (db/queries/action-rate-limits.ts). One row per key per
 * fixed window: `key` names the action and the account (e.g.
 * `repo-create:<user id>`), never an address. Rows older than a day are
 * deleted as the same key is counted again.
 */
export const actionRateLimits = pgTable(
  "action_rate_limits",
  {
    key: text("key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    hits: integer("hits").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);
