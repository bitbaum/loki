import { pgTable, uuid, text, timestamp, integer, primaryKey, index } from "drizzle-orm/pg-core";

/**
 * The waitlist: people who asked to be invited while sign-ups are closed
 * (lib/auth/signup-gate.ts, lib/waitlist.ts). It never makes an account.
 *
 * What the privacy text promises (legal/, /privacy#waitlist) and this table
 * keeps: the address, the optional name and use case, and the time the
 * address was confirmed. No IP address, no user agent, nothing else.
 *
 * - `email` is stored normalised (trimmed, lowercased) at the one write path
 *   (db/queries/waitlist.ts), so the plain unique constraint is case-blind.
 * - `token_hash` is the SHA-256 of the secret in the confirm and delete links;
 *   the secret itself is only ever in the email.
 * - `requested_at` is when the confirmation mail was last asked for; it drives
 *   the 30-day purge of unconfirmed entries and the resend throttle.
 * - `confirmed_at` is the consent record (double opt-in).
 * - `invited_at` is set when the invitation to sign up goes out.
 *
 * The daily purge (crons/purge-waitlist) deletes unconfirmed entries after 30
 * days, every entry 12 months after consent, and an entry as soon as its
 * address has an account.
 */
export const waitlistEntries = pgTable(
  "waitlist_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull().unique(),
    name: text("name"),
    useCase: text("use_case"),
    tokenHash: text("token_hash").notNull().unique(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).defaultNow().notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    invitedAt: timestamp("invited_at", { withTimezone: true }),
  },
  (t) => [index("idx_waitlist_entries_requested_at").on(t.requestedAt)],
);

/**
 * The waitlist form's rate limit, shared by every app process. `key_hash` is
 * an HMAC of the caller's network address keyed with the server secret AND
 * the window, so it is not an address, cannot be joined to any entry, and
 * does not even match itself across windows. Rows older than a day are
 * deleted by the same purge.
 */
export const waitlistRateLimits = pgTable(
  "waitlist_rate_limits",
  {
    keyHash: text("key_hash").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    hits: integer("hits").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.keyHash, t.windowStart] })],
);

export type WaitlistEntry = typeof waitlistEntries.$inferSelect;
