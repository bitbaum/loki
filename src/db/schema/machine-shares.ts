import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * One of an account's own computers, shared with one invited person
 * (lib/machines/shares). The computer is named by its owner and its id
 * together, never by the id alone: the id is a label its runner chose.
 *
 * Only a SHA-256 of the token is stored; the raw token exists in the link and
 * nowhere else.
 */
export const machineShares = pgTable(
  "machine_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    machineId: text("machine_id").notNull(),
    /** Lower-cased. Null: an open link, taken once by whoever accepts first. */
    email: text("email"),
    /** ask, idle or trusted (lib/machines/shares SHARE_MODES). */
    mode: text("mode").notNull().default("ask"),
    tokenHash: text("token_hash").notNull().unique(),
    guestUserId: uuid("guest_user_id").references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    /** When an accepted share stops by itself. Null: until somebody ends it. */
    endsAt: timestamp("ends_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_machine_shares_owner").on(t.ownerUserId, t.machineId),
    index("idx_machine_shares_guest").on(t.guestUserId),
  ],
);

export type MachineShareRow = typeof machineShares.$inferSelect;
