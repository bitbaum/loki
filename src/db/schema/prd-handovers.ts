import { sql } from "drizzle-orm";
import { jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/** The AI tool and machine a hand-over's sessions start on. */
export type HandoverTool = { agent: string; channel: "cloud" | "local"; model: string | null };

/**
 * The one yes to build a whole PRD (R5.2): who gave it, when, and for which
 * version. While a row is open the PRD watchdog starts the plan's next item by
 * itself, one at a time. The same person takes it back at any time
 * (`withdrawnAt`); `doneAt` is set when every item is proven.
 */
export const prdHandovers = pgTable(
  "prd_handovers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The project's entity id. */
    projectId: uuid("project_id").notNull(),
    slug: text("slug").notNull(),
    version: text("version"),
    versionWhen: text("version_when"),
    /** Null: the project's own AI tool. */
    tool: jsonb("tool").$type<HandoverTool>(),
    /** How often each item was started under this yes. */
    attempts: jsonb("attempts").$type<Record<string, number>>().notNull().default({}),
    /** What the owner was already told, so nothing is said twice. */
    told: jsonb("told").$type<string[]>().notNull().default([]),
    /** What it is doing or waiting for, in a sentence. */
    nowText: text("now_text"),
    lookedAt: timestamp("looked_at", { withTimezone: true }),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    doneAt: timestamp("done_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("prd_handovers_open")
      .on(t.userId, t.projectId, t.slug)
      .where(sql`${t.withdrawnAt} is null and ${t.doneAt} is null`),
  ],
);

export type PrdHandoverRow = typeof prdHandovers.$inferSelect;
