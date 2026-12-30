import { boolean, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * A machine waiting to be added by its short code (lib/machines/pairing).
 * Written by a stranger's machine, so nothing in it is trusted until a person
 * types the code: `userId` is empty until then.
 */
export const machinePairings = pgTable(
  "machine_pairings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    codeHash: text("code_hash").notNull().unique(),
    secretHash: text("secret_hash").notNull().unique(),
    machineName: text("machine_name").notNull(),
    /** True only when the client asked to pair and receive a machine key. */
    wantsHostKey: boolean("wants_host_key").notNull().default(false),
    /** An existing machine the person chose to replace. Null means a new row. */
    replaceMachineId: text("replace_machine_id"),
    /** Who said yes, and when. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    /** The machine has its token. A pairing gives exactly one. */
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_machine_pairings_expires_at").on(t.expiresAt)],
);
