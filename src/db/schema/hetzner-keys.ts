import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * The read-only Hetzner key a person gave Loki, so the Machines page can show
 * their own servers (src/lib/machines/hetzner.ts). One per account: every
 * account sees only the servers its own key reaches — Agata hers, George his.
 *
 * `sealed` is the key under secret-box.ts — never returned to a browser.
 */
export const hetznerKeys = pgTable("hetzner_keys", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  sealed: text("sealed").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type HetznerKeyRow = typeof hetznerKeys.$inferSelect;
