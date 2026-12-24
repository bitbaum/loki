import { integer, pgTable, primaryKey, real, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * What a person says about the servers they rent (lib/machines/own-servers).
 *
 * provider "hetzner": the server is read from their Hetzner account and only
 * `name` and `note` are kept here. They stay when the key is taken away, so a
 * server that comes back is still called the same.
 * provider "own": a server somewhere else. Everything known of it is here,
 * typed by the person, and `server_id` is an id Loki made.
 */
export const ownServers = pgTable(
  "own_servers",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<"hetzner" | "own">().notNull(),
    serverId: text("server_id").notNull(),
    name: text("name"),
    note: text("note"),
    company: text("company"),
    place: text("place"),
    cores: integer("cores"),
    memoryGb: real("memory_gb"),
    diskGb: integer("disk_gb"),
    graphics: text("graphics"),
    /** A month's price in hundredths of `currency`. */
    priceCents: integer("price_cents"),
    currency: text("currency"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.provider, t.serverId] })],
);

export type OwnServerRow = typeof ownServers.$inferSelect;
