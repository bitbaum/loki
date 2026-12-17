import { jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * A project's plan while it has no repository (src/lib/walkthrough/draft.ts):
 * the walkthrough drawn from what the person wrote, kept as that account's
 * own. One per account and project; drawing again replaces it. Once the
 * project has a repository the plan lives beside its PRD and this row is no
 * longer read.
 */
export const projectPlans = pgTable(
  "project_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").notNull(),
    /** What the person wrote. */
    brief: text("brief").notNull(),
    /** The whole walkthrough, already checked against its shape. */
    walkthrough: jsonb("walkthrough").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("project_plans_one").on(t.userId, t.projectId)],
);

export type ProjectPlanRow = typeof projectPlans.$inferSelect;
