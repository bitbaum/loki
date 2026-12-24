import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { LiveStep } from "@/lib/live-check/rules";
import { entities } from "./entities";
import { users } from "./users";

/**
 * Each time a plan's item was looked at on the live site (R49, R52): what was
 * opened, what was seen, on which commit. Rows are only ever added, so an item
 * that breaks keeps its earlier proof beside the new failure. Only the newest
 * few keep their pictures.
 */
export const liveChecks = pgTable(
  "live_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Whose check it is: the person who asked, or the plan's owner. */
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => entities.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    item: text("item").notNull(),
    ok: boolean("ok").notNull(),
    /** "loki": its browser. "person": someone tried it. Never the building session. */
    seenBy: text("seen_by").$type<"loki" | "person">().notNull(),
    /** What was wrong, or what the person wrote. */
    notes: jsonb("notes").$type<string[]>().notNull().default([]),
    steps: jsonb("steps").$type<LiveStep[]>().notNull().default([]),
    /** The item's merge commit when it was checked. */
    commit: text("commit"),
    /** JPEG, base64: the page at 390 and at 1280 wide. */
    phonePicture: text("phone_picture"),
    computerPicture: text("computer_picture"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_live_checks_item").on(t.projectId, t.slug, t.item, t.createdAt)],
);
