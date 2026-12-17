import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * A decision about work nobody touched for 14 days (src/lib/left-behind):
 * parked with a reason, or dropped. One row per thing in the state it was in
 * (`mark`: a branch's tip, or the time of a drawing's newest change), so work
 * that resumes and stops again is asked about again. Removing the row puts
 * the thing back on the open list. Loki's own record: nothing is written to,
 * or deleted from, anyone's repository.
 */
export const leftBehindDecisions = pgTable(
  "left_behind_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** "owner/repo". */
    repoPath: text("repo_path").notNull(),
    /** "branch" or "piece". */
    kind: text("kind").notNull(),
    /** The branch's name, or "<prd slug>/<path id>". */
    ref: text("ref").notNull(),
    mark: text("mark").notNull(),
    /** "parked" or "dropped". */
    decision: text("decision").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("left_behind_decisions_one").on(t.userId, t.repoPath, t.kind, t.ref, t.mark),
    index("left_behind_decisions_lookup").on(t.userId, t.repoPath),
  ],
);

export type LeftBehindDecisionRow = typeof leftBehindDecisions.$inferSelect;
