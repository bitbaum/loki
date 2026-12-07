import { pgTable, uuid, text, timestamp, index } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * An invitation to make ONE account, for ONE address, while sign-ups are
 * closed (lib/auth/signup-invites.ts).
 *
 * Only the operator makes them. Only the SHA-256 of the token is stored: the
 * raw token is in the mailed link and nowhere else. Used once (`used_at`,
 * taken atomically), good for 72 hours (`expires_at`), revocable
 * (`revoked_at`). A row with no email is a legacy open link and admits
 * nobody (migration 0144 revoked every pending one).
 */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    /** Lower-cased. The new account's address must equal it. */
    email: text("email"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    usedBy: uuid("used_by").references(() => users.id, { onDelete: "set null" }),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** The address the operator invited, kept when the invite is rebound
     *  (Skif DLE-24 S7). Null = never rebound; `email` is then the original. */
    invitedEmail: text("invited_email"),
    /** When the one allowed rebind happened. Set = no further rebind. */
    reboundAt: timestamp("rebound_at", { withTimezone: true }),
    /** A provider-VERIFIED address the invite holder signed in with, recorded
     *  server-side when that sign-in was refused for the mismatch. The confirm
     *  step may bind only this, and only while it is fresh. */
    pendingEmail: text("pending_email"),
    pendingEmailAt: timestamp("pending_email_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_invitations_created_by").on(t.createdBy),
    index("idx_invitations_email").on(t.email),
  ],
);

export type Invitation = typeof invitations.$inferSelect;
export type NewInvitation = typeof invitations.$inferInsert;
