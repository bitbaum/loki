import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { IdeaLink, IdeaSource, IdeaStatus, IdeaStep, IdeaType } from "@/lib/ideas/rules";
import { entities } from "./entities";
import { users } from "./users";

/** One idea in the person's own words (R30). Never deleted: dropped with a reason. */
export const ideas = pgTable(
  "ideas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** As it was said or typed. */
    words: text("words").notNull(),
    source: text("source").$type<IdeaSource>().notNull(),
    /** The project it is for; null: not set. */
    projectId: uuid("project_id").references(() => entities.id, { onDelete: "set null" }),
    type: text("type").$type<IdeaType>(),
    status: text("status").$type<IdeaStatus>().notNull().default("captured"),
    /** Where it landed: a plan item. */
    link: jsonb("link").$type<IdeaLink>(),
    /** Every change of status, oldest first. */
    history: jsonb("history").$type<IdeaStep[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_ideas_user").on(t.userId, t.createdAt)],
);

export type IdeaRow = typeof ideas.$inferSelect;
