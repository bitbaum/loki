import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * One kept change to one path of a walkthrough (src/lib/walkthrough/model.ts).
 *
 * The walkthrough itself is a file beside the project's PRD. A comment from
 * the owner produces a revised path; it is kept here, as that account's own
 * layer over the file, so the page can show it at once without Loki writing
 * to anyone's repository. The newest row for a path is what is shown; removing
 * it is "Undo". When the path is built, the agent writes it into the file.
 */
export const walkthroughRevisions = pgTable(
  "walkthrough_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** "owner/repo", as the PRD is found. */
    repoPath: text("repo_path").notNull(),
    slug: text("slug").notNull(),
    pathId: text("path_id").notNull(),
    /** What the person wrote. */
    comment: text("comment").notNull(),
    /** The whole revised path, already checked against the walkthrough shape. */
    path: jsonb("path").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("walkthrough_revisions_lookup").on(t.userId, t.repoPath, t.slug, t.createdAt)],
);

export type WalkthroughRevisionRow = typeof walkthroughRevisions.$inferSelect;
