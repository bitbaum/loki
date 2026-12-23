import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { entities } from "./entities";
import { promptHistory } from "./prompt-history";
import { users } from "./users";

/**
 * One commit made in a session's folder, and the prompt and PRD items it was
 * for (R138.3). Read by the machine from the folder's own history. Its
 * trailers (`PRD: R74`, `Prompt: 1a2b3c4d`) say both; without them the prompt
 * is the last one the session had been given.
 */
export const workCommits = pgTable(
  "work_commits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => entities.id, { onDelete: "set null" }),
    projectKey: text("project_key").notNull(),
    sha: text("sha").notNull(),
    subject: text("subject").notNull(),
    folder: text("folder").notNull(),
    branch: text("branch"),
    items: jsonb("items").$type<string[]>().notNull(),
    promptId: uuid("prompt_id").references(() => promptHistory.id, { onDelete: "set null" }),
    /** How the prompt is known: named in the commit, or the session's last one. */
    promptBy: text("prompt_by").$type<"trailer" | "time">(),
    committedAt: timestamp("committed_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("work_commits_sha").on(t.userId, t.sha),
    index("idx_work_commits_project").on(t.userId, t.projectId, t.committedAt),
    index("idx_work_commits_prompt").on(t.promptId),
  ],
);

export type WorkCommitRow = typeof workCommits.$inferSelect;
