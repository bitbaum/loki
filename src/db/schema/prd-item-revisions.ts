import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { ItemChangeKind, ItemPlace } from "@/lib/prd/item-layer";
import { users } from "./users";

/**
 * One kept change to one PRD item's text (src/lib/prd/revise-item.ts): the
 * same idea as walkthrough_revisions, for the requirement itself. A comment
 * from the owner returns the item reworded; it is kept here as that account's
 * own layer over PRD.md and shown at once. The newest row for an item is what
 * is shown; removing it is "Undo". It reaches the file when the item is built.
 *
 * `kind` says what the change is: the item reworded, added to the list, taken
 * out of it, or moved (src/lib/prd/item-layer.ts lays them over the file).
 */
export const prdItemRevisions = pgTable(
  "prd_item_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    repoPath: text("repo_path").notNull(),
    slug: text("slug").notNull(),
    /** "R12". */
    itemId: text("item_id").notNull(),
    comment: text("comment").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    kind: text("kind").$type<ItemChangeKind>().notNull().default("reword"),
    /** Where an added or moved item stands. */
    place: jsonb("place").$type<ItemPlace>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("prd_item_revisions_lookup").on(t.userId, t.repoPath, t.slug, t.createdAt)],
);

export type PrdItemRevisionRow = typeof prdItemRevisions.$inferSelect;
