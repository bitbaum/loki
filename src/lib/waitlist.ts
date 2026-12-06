/**
 * The waitlist while sign-ups are closed (lib/auth/signup-gate.ts): the rules,
 * kept pure so every one of them has a test (scripts/test/waitlist.ts).
 *
 * The promises in the privacy text (/privacy#waitlist) are made here:
 * - consent is the submit plus a click on the emailed link (double opt-in);
 *   nothing is pre-ticked, and only the confirmation TIME is recorded;
 * - no IP address is stored. The rate limit keys on an HMAC of the address,
 *   the server secret and the window, in its own table, never with an entry;
 * - unconfirmed entries go after 30 days, every entry 12 months after
 *   consent, and an entry as soon as its address has an account;
 * - every email carries a working delete link.
 *
 * Nothing here creates an account.
 */
import { createHash, createHmac, randomBytes } from "node:crypto";
import { z } from "zod";

export const WAITLIST_UNCONFIRMED_DAYS = 30;
export const WAITLIST_RETENTION_MONTHS = 12;
/** A confirmation mail is re-sent to the same address at most this often. */
export const WAITLIST_RESEND_MINUTES = 10;
/** Submissions per network address per window. */
export const WAITLIST_RATE_LIMIT = 5;
export const WAITLIST_RATE_WINDOW_MS = 60 * 60 * 1000;
/** Rate-limit rows older than this are deleted. */
export const WAITLIST_RATE_ROW_TTL_MS = 24 * 60 * 60 * 1000;

/** The honeypot's field name: a plausible field a person never sees. */
export const WAITLIST_HONEYPOT_FIELD = "website";

export const WaitlistJoinBody = z.object({
  email: z.string().trim().toLowerCase().email("Please enter a valid email address.").max(254),
  name: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => v || null),
  useCase: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => v || null),
  [WAITLIST_HONEYPOT_FIELD]: z.string().max(500).optional(),
});
export type WaitlistJoin = z.infer<typeof WaitlistJoinBody>;

export const WaitlistTokenBody = z.object({ token: z.string().min(20).max(200) });

/** A bot filled the field no person can see. */
export function isHoneypotFilled(body: { [WAITLIST_HONEYPOT_FIELD]?: string }): boolean {
  return Boolean(body[WAITLIST_HONEYPOT_FIELD]?.trim());
}

/** The secret in the confirm and delete links. Only its hash is stored. */
export function newWaitlistToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashWaitlistToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** The start of the fixed rate-limit window `now` falls in. */
export function rateWindowStart(now: Date, windowMs = WAITLIST_RATE_WINDOW_MS): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

/**
 * The rate limit's key: not an address. Keyed with the server secret and the
 * window, so it cannot be reversed, cannot be joined to an entry, and the same
 * caller gets an unrelated key in the next window.
 */
export function rateKeyHash(clientAddress: string, windowStart: Date, secret: string): string {
  return createHmac("sha256", secret)
    .update(`waitlist:${windowStart.toISOString()}:${clientAddress}`)
    .digest("hex");
}

let processSecret: string | null = null;
/** The server secret for the rate key; a per-process random one where none is set (dev). */
export function rateKeySecret(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.BETTER_AUTH_SECRET || env.AUTH_SECRET || env.NEXTAUTH_SECRET;
  if (configured) return configured;
  processSecret ??= randomBytes(32).toString("hex");
  return processSecret;
}

export interface PurgeCutoffs {
  /** Unconfirmed entries requested before this go. */
  unconfirmedBefore: Date;
  /** Every entry whose consent (or request) is older than this goes. */
  retainedBefore: Date;
  /** Rate-limit rows from windows before this go. */
  rateRowsBefore: Date;
}

export function purgeCutoffs(now: Date): PurgeCutoffs {
  const retainedBefore = new Date(now);
  retainedBefore.setUTCMonth(retainedBefore.getUTCMonth() - WAITLIST_RETENTION_MONTHS);
  return {
    unconfirmedBefore: new Date(now.getTime() - WAITLIST_UNCONFIRMED_DAYS * 86_400_000),
    retainedBefore,
    rateRowsBefore: new Date(now.getTime() - WAITLIST_RATE_ROW_TTL_MS),
  };
}

export interface PurgeableEntry {
  email: string;
  requestedAt: Date;
  confirmedAt: Date | null;
}

/** Why an entry goes, or null when it stays. The SQL in db/queries/waitlist.ts mirrors this. */
export function purgeReason(
  entry: PurgeableEntry,
  now: Date,
  hasAccount: boolean,
): "unconfirmed" | "retention" | "signed-up" | null {
  const cut = purgeCutoffs(now);
  if (hasAccount) return "signed-up";
  if (!entry.confirmedAt && entry.requestedAt < cut.unconfirmedBefore) return "unconfirmed";
  if ((entry.confirmedAt ?? entry.requestedAt) < cut.retainedBefore) return "retention";
  return null;
}

/** May a new confirmation mail go to an unconfirmed entry requested at `requestedAt`? */
export function mayResend(requestedAt: Date, now: Date): boolean {
  return now.getTime() - requestedAt.getTime() >= WAITLIST_RESEND_MINUTES * 60_000;
}

/** The links in the confirmation mail. Both carry the same secret; each page asks before acting. */
export function waitlistLinks(baseUrl: string, token: string): { confirm: string; leave: string } {
  const base = baseUrl.replace(/\/$/, "");
  const t = encodeURIComponent(token);
  return {
    confirm: `${base}/waitlist/confirm?token=${t}`,
    leave: `${base}/waitlist/leave?token=${t}`,
  };
}

/** The one answer to every accepted submit, whatever happened behind it (no enumeration). */
export const WAITLIST_JOINED_MESSAGE =
  "Check your inbox: we sent you a link to confirm your address.";
