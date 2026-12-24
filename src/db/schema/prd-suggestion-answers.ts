import { pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * What a person answered to a suggestion the build made about a PRD (R5.5).
 * The suggestion itself lives in the build's file; `key` is taken from its
 * words, so one that comes back with a new reason is asked again.
 */
export const prdSuggestionAnswers = pgTable(
  "prd_suggestion_answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    repoPath: text("repo_path").notNull(),
    slug: text("slug").notNull(),
    key: text("key").notNull(),
    answer: text("answer").$type<"accepted" | "not-this">().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("prd_suggestion_answers_one").on(t.userId, t.repoPath, t.slug, t.key)],
);
