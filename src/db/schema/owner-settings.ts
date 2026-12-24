import { boolean, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users, type Plan } from "./users";

/**
 * What the owner changes from Business instead of on the server (R16, R16.2).
 * Both tables ship empty, and empty changes nothing: the server's setting and
 * the plans in config/plans.ts stand until the owner makes a change.
 */
export const serverSwitches = pgTable("server_switches", {
  /** Which switch ("signups"). */
  name: text("name").primaryKey(),
  isOn: boolean("is_on").notNull(),
  changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
  changedAt: timestamp("changed_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Changes to a plan's price or AI time, one row each, never edited: the newest
 * row of a plan is the one in force. A null is "as in config/plans.ts".
 */
export const planSettings = pgTable(
  "plan_settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    plan: text("plan").$type<Plan>().notNull(),
    /** Whole francs a month. */
    priceMonthly: integer("price_monthly"),
    /** Whole US dollars of AI time in a pass. */
    engineUsd: integer("engine_usd"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_plan_settings_plan_time").on(t.plan, t.createdAt)],
);
