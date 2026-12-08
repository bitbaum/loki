/**
 * Invite-only account creation: while sign-ups are closed
 * (lib/auth/signup-gate.ts), a new account is made only with a valid invite.
 *
 * An invite is:
 * - made by the operator only (lib/auth/operator.ts), for ONE address;
 * - a 32-byte random token that exists in the mailed link and nowhere else:
 *   the table keeps its SHA-256 (`invitations.token_hash`), so a backup or a
 *   leaked row cannot be replayed as a link;
 * - single-use: taken by one atomic UPDATE … WHERE used_at IS NULL RETURNING,
 *   so two requests racing with the same link make at most one account;
 * - good for 72 hours, and revocable.
 *
 * Proof, every path: the raw token (from the link, or the httpOnly cookie the
 * invite page sets, INVITE_COOKIE) AND the new account's address equal to the
 * invite's (normalized). A provider's claim about an address is never enough
 * on its own (OrangeCat auto-confirms addresses; AccountKit gives OIDC people
 * a `.invalid` placeholder), and an address with no token is never enough.
 * X gives no address at all, so X opens no account while sign-ups are closed.
 *
 * Where it is asked (each with a test in scripts/test/signup-invites*.ts):
 * the invitation accept route (one transaction with the insert), the register
 * route, AccountKit's user-create hook (./shared/signup-gate-plugin.ts) and its
 * Loki-row backstop (./shared/accounts.ts), Auth.js's adapter createUser and
 * signIn callback (./authjs-signup-gate.ts), OrangeCat's first sign-in
 * (./orangecat-store.ts), and createUser itself.
 */
import { createHash, createHmac, randomBytes } from "node:crypto";
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, not, or, sql } from "drizzle-orm";
import type { db as Db } from "@/db";
import { invitations, users } from "@/db/schema";
import { SIGNUP_INVITE_TTL_HOURS } from "@/config/invites";
import { SignupsPausedError, signupsOpen } from "./signup-gate";
import { emailColumnsMatchSql, emailMatchesSql, normalizeEmail } from "@/lib/email-normalize";

/** How long an invite works. */
export { SIGNUP_INVITE_TTL_HOURS };
export const SIGNUP_INVITE_TTL_MS = SIGNUP_INVITE_TTL_HOURS * 60 * 60 * 1000;

/** The httpOnly cookie the invite page sets, carrying the raw token to the
 *  sign-up, sign-in-link and OAuth paths. */
export const INVITE_COOKIE = "loki_invite";

/** Rate limits, DB-backed (db/queries/action-rate-limits.ts). */
export const INVITE_CREATE_LIMIT = 20;
export const INVITE_ACCEPT_LIMIT = 20;
export const INVITE_RATE_WINDOW_MS = 60 * 60 * 1000;

/** A window after the token is taken in which AccountKit's Loki-row
 *  backstop may attach the new person to it (the same 10 minutes as the
 *  orphan window in ./shared/signup-gate-plugin.ts). */
export const INVITE_CLAIM_WINDOW_MS = 10 * 60 * 1000;

export function newInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInviteToken(raw: string): string {
  return createHash("sha256").update(raw.trim()).digest("hex");
}

export function normalizeInviteEmail(email: string | null | undefined): string | null {
  const e = normalizeEmail(email);
  if (!e || e.endsWith(".invalid") || !e.includes("@")) return null;
  return e;
}

/** A token as a link carries it: base64url, 43 chars. Anything else is not one. */
export function looksLikeInviteToken(raw: string | null | undefined): raw is string {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{32,128}$/.test(raw.trim());
}

export type InviteRow = {
  id: string;
  email: string | null;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
};

export type InviteState = "valid" | "used" | "expired" | "revoked" | "missing";

/** Pure: what a stored invite is worth right now. */
export function inviteState(row: InviteRow | null | undefined, now = new Date()): InviteState {
  if (!row) return "missing";
  if (row.revokedAt) return "revoked";
  if (row.usedAt) return "used";
  if (row.expiresAt.getTime() <= now.getTime()) return "expired";
  if (!normalizeInviteEmail(row.email)) return "missing"; // legacy open link: never a way in
  return "valid";
}

/** Pure: may this invite open an account for this address? */
export function inviteAdmits(
  row: InviteRow | null | undefined,
  email: string | null | undefined,
  now = new Date(),
): boolean {
  const want = normalizeInviteEmail(email);
  return inviteState(row, now) === "valid" && !!want && normalizeInviteEmail(row!.email) === want;
}

/** The raw token from a Cookie header, or null. */
export function inviteTokenFromCookieHeader(header: string | null | undefined): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === INVITE_COOKIE) {
      const value = decodeURIComponent(rest.join("="));
      return looksLikeInviteToken(value) ? value.trim() : null;
    }
  }
  return null;
}

/** The invite page's cookie: httpOnly, this site only, until the invite expires. */
export function inviteCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true as const,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

/** The rate limit's key for an anonymous caller: never the address itself. */
export function inviteRateKey(kind: "accept", clientAddress: string, secret: string): string {
  const h = createHmac("sha256", secret).update(`invite-${kind}:${clientAddress}`).digest("hex");
  return `invite-${kind}:${h.slice(0, 32)}`;
}
export const inviteCreateRateKey = (userId: string) => `invite-create:${userId}`;

// ── Database ────────────────────────────────────────────────────────────────

type Tx = Parameters<Parameters<typeof Db.transaction>[0]>[0];
type Runner = typeof Db | Tx;

/** The database, loaded on first use: the pure half of this module (and the
 *  AccountKit plugin that imports it) must load without a DATABASE_URL. */
async function database(): Promise<typeof Db> {
  return (await import("@/db")).db;
}

export async function findInviteByToken(raw: string, run?: Runner): Promise<InviteRow | null> {
  if (!looksLikeInviteToken(raw)) return null;
  const [row] = await (run ?? (await database()))
    .select({
      id: invitations.id,
      email: invitations.email,
      expiresAt: invitations.expiresAt,
      usedAt: invitations.usedAt,
      revokedAt: invitations.revokedAt,
    })
    .from(invitations)
    .where(eq(invitations.tokenHash, hashInviteToken(raw)))
    .limit(1);
  return row ?? null;
}

/**
 * Take the invite, atomically: one UPDATE that matches only an unused,
 * unrevoked, unexpired invite for exactly this address. Null when it did not
 * match (wrong token, other address, used, revoked, expired, or a race lost).
 */
export async function consumeInvite(
  input: { rawToken: string; email: string; usedBy?: string | null },
  run?: Runner,
): Promise<{ id: string } | null> {
  const email = normalizeInviteEmail(input.email);
  if (!email || !looksLikeInviteToken(input.rawToken)) return null;
  const rows = await consumeInviteStatement(run ?? (await database()), { ...input, email });
  return rows[0] ?? null;
}

/**
 * Not taken: never used, or taken by a create that never finished (Skif
 * DLE-24 S3c). AccountKit takes the invite in user.create.before, BEFORE its
 * own insert, and has no hook on a failed insert; every successful create
 * attaches the new person within INVITE_CLAIM_WINDOW_MS (createUser and the
 * accept route in the same transaction, AccountKit's Loki-row backstop,
 * OrangeCat's insert). So a taken invite that nobody was attached to by then
 * was burned by a failure, and is good again. Paths that can, give it back at
 * once (releaseInvite).
 *
 * Unless an account with the invite's address exists (Skif DLE-24 N-S3c): then
 * the create DID finish and only the attach failed (Auth.js attaches after the
 * adapter's own insert, outside any shared transaction). Reopening it would
 * let one invite make a second account; it stays taken.
 */
function notTaken(now: Date) {
  return or(
    isNull(invitations.usedAt),
    and(
      isNull(invitations.usedBy),
      lt(invitations.usedAt, new Date(now.getTime() - INVITE_CLAIM_WINDOW_MS)),
      sql`not exists (select 1 from ${users} where ${emailColumnsMatchSql(users.email, invitations.email)})`,
    ),
  )!;
}

/** Give back an invite a failed create took (only while nobody holds it). */
export async function releaseInvite(inviteId: string, run?: Runner): Promise<void> {
  await (run ?? (await database()))
    .update(invitations)
    .set({ usedAt: null })
    .where(and(eq(invitations.id, inviteId), isNull(invitations.usedBy)));
}

/**
 * Take a live invite for an address the request has PROVEN it owns (a sign-in
 * link or code that reached that inbox), with no token (Skif DLE-24 S3a): the
 * invitee who opens the mail in another browser or a mail app's webview has no
 * invite cookie there, and the inbox is what the invite was sent to anyway.
 * Never for a provider's claim about an address (OrangeCat auto-confirms,
 * OIDC people get a placeholder): only the inbox-proven paths call this.
 */
export async function consumeInviteForProvenEmail(
  email: string,
  run?: Runner,
  now = new Date(),
): Promise<{ id: string } | null> {
  const e = normalizeInviteEmail(email);
  if (!e) return null;
  const r = run ?? (await database());
  const live = and(
    emailMatchesSql(invitations.email, e),
    notTaken(now),
    isNull(invitations.revokedAt),
    gt(invitations.expiresAt, now),
  );
  const pick = r
    .select({ id: invitations.id })
    .from(invitations)
    .where(live)
    .orderBy(desc(invitations.createdAt))
    .limit(1)
    .for("update", { skipLocked: true });
  const rows = await r
    .update(invitations)
    .set({ usedAt: now, usedBy: null })
    .where(and(inArray(invitations.id, pick), live))
    .returning({ id: invitations.id });
  return rows[0] ?? null;
}

/** How long a refused sign-in's verified address may be confirmed (S7). */
export const INVITE_REBIND_WINDOW_MS = 15 * 60 * 1000;

/** A live invite that may still be rebound: unused, unrevoked, unexpired,
 *  never rebound (one rebind per invite, Skif DLE-24 S7). */
function rebindable(rawToken: string, now: Date) {
  return and(
    eq(invitations.tokenHash, hashInviteToken(rawToken)),
    isNull(invitations.usedAt),
    isNull(invitations.revokedAt),
    isNull(invitations.reboundAt),
    gt(invitations.expiresAt, now),
  );
}

/**
 * The invite cookie's token is live, but a provider gave ANOTHER address
 * (Skif DLE-24 S3b/S7). When the provider marked that address VERIFIED, it is
 * recorded on the invite, server-side, as the one address the confirm step
 * may bind, for INVITE_REBIND_WINDOW_MS. True = show the confirm step.
 * An unverified address, a used/revoked/expired/already-rebound invite, or
 * the same address: false (the caller refuses as before).
 */
export async function offerInviteRebind(
  rawToken: string | null | undefined,
  email: string | null | undefined,
  emailVerified: boolean,
  run?: Runner,
  now = new Date(),
): Promise<boolean> {
  const want = normalizeInviteEmail(email);
  if (!emailVerified || !want || !looksLikeInviteToken(rawToken)) return false;
  const rows = await (run ?? (await database()))
    .update(invitations)
    .set({ pendingEmail: want, pendingEmailAt: now })
    .where(and(rebindable(rawToken, now), not(emailMatchesSql(invitations.email, want))))
    .returning({ id: invitations.id });
  return rows.length > 0;
}

/** The confirm step's offer: the live invite and the verified address a refused
 *  sign-in recorded for it (offerInviteRebind), or null when there is none. */
export async function pendingInviteRebind(
  rawToken: string | null | undefined,
  run?: Runner,
  now = new Date(),
): Promise<{ id: string; email: string; pendingEmail: string } | null> {
  if (!looksLikeInviteToken(rawToken)) return null;
  const [row] = await (run ?? (await database()))
    .select({
      id: invitations.id,
      email: invitations.email,
      pendingEmail: invitations.pendingEmail,
    })
    .from(invitations)
    .where(
      and(
        rebindable(rawToken, now),
        gt(invitations.pendingEmailAt, new Date(now.getTime() - INVITE_REBIND_WINDOW_MS)),
      ),
    )
    .limit(1);
  if (!row?.email || !row.pendingEmail) return null;
  return { id: row.id, email: row.email, pendingEmail: row.pendingEmail };
}

/**
 * Bind a live invite to the verified address its holder's refused sign-in
 * recorded (never an address from the request), on the holder's confirmation:
 * the raw token is the proof. Once per invite; the original address is kept
 * in invited_email; single-use and the expiry are untouched. The rebound
 * invite (id, from, to), or null.
 */
export async function rebindInvite(
  rawToken: string,
  run?: Runner,
  now = new Date(),
): Promise<{ id: string; from: string | null; to: string } | null> {
  if (!looksLikeInviteToken(rawToken)) return null;
  const [row] = await (run ?? (await database()))
    .update(invitations)
    .set({
      // Postgres reads the OLD row on the right of SET: email moves to
      // invited_email, the recorded pending address becomes email.
      invitedEmail: sql`${invitations.email}`,
      email: sql`${invitations.pendingEmail}`,
      reboundAt: now,
      pendingEmail: null,
      pendingEmailAt: null,
    })
    .where(
      and(
        rebindable(rawToken, now),
        isNotNull(invitations.pendingEmail),
        gt(invitations.pendingEmailAt, new Date(now.getTime() - INVITE_REBIND_WINDOW_MS)),
      ),
    )
    .returning({ id: invitations.id, from: invitations.invitedEmail, to: invitations.email });
  if (!row?.to) return null;
  return { id: row.id, from: row.from, to: row.to };
}

/** Where the confirm step lives (app/invite/confirm-email). It carries no
 *  address: the page reads the recorded one from the invite. */
export const INVITE_CONFIRM_EMAIL_PATH = "/invite/confirm-email";

/** The one UPDATE, built but not run (a test reads its SQL). */
export function consumeInviteStatement(
  run: Runner,
  input: { rawToken: string; email: string; usedBy?: string | null },
  now = new Date(),
) {
  return run
    .update(invitations)
    .set({ usedAt: now, ...(input.usedBy ? { usedBy: input.usedBy } : {}) })
    .where(
      and(
        eq(invitations.tokenHash, hashInviteToken(input.rawToken)),
        emailMatchesSql(invitations.email, input.email),
        notTaken(now),
        isNull(invitations.revokedAt),
        gt(invitations.expiresAt, now),
      ),
    )
    .returning({ id: invitations.id });
}

/** Record who an invite made, once the account's id exists. True = attached. */
export async function markInviteUsedBy(
  inviteId: string,
  userId: string,
  run?: Runner,
): Promise<boolean> {
  const rows = await (run ?? (await database()))
    .update(invitations)
    .set({ usedBy: userId })
    .where(and(eq(invitations.id, inviteId), isNull(invitations.usedBy)))
    .returning({ id: invitations.id });
  return rows.length > 0;
}

/**
 * markInviteUsedBy inside the transaction that made the account: throws when
 * nothing was attached, so the account is rolled back with it and an invite
 * can never have made an account it does not record (Skif DLE-24 N-S3c).
 */
export async function attachInviteInTx(inviteId: string, userId: string, tx: Runner) {
  if (!(await markInviteUsedBy(inviteId, userId, tx)))
    throw new Error("invite could not be attached to the new account");
}

/**
 * AccountKit's Loki-row backstop: was an invite for this address taken in the
 * last few minutes and not yet attached to anyone? Attaches it to `userId`
 * atomically, so one taken invite admits exactly one Loki row. Run it in the
 * transaction that inserts that row (used_by references it).
 */
export async function claimRecentlyConsumedInvite(
  email: string | null | undefined,
  userId: string,
  run?: Runner,
  now = new Date(),
): Promise<boolean> {
  const e = normalizeInviteEmail(email);
  if (!e) return false;
  const rows = await (run ?? (await database()))
    .update(invitations)
    .set({ usedBy: userId })
    .where(
      and(
        emailMatchesSql(invitations.email, e),
        isNull(invitations.usedBy),
        gt(invitations.usedAt, new Date(now.getTime() - INVITE_CLAIM_WINDOW_MS)),
      ),
    )
    .returning({ id: invitations.id });
  return rows.length > 0;
}

/** How a new account was let in: sign-ups open, or one invite taken. */
export type Admission = { via: "open" } | { via: "invite"; inviteId: string };

/**
 * The one gate for a new account. Open: let in, nothing taken. Closed: the
 * raw token must take an invite for exactly this address, or it throws the
 * same SignupsPausedError every refusal gives (nothing about the address).
 */
export async function admitNewAccount(
  input: {
    email: string | null | undefined;
    inviteToken: string | null | undefined;
    /** The request proved it owns `email` (a sign-in link or code that
     *  reached the inbox): a live invite for it admits with no token. */
    emailProven?: boolean;
  },
  run?: Runner,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Admission> {
  if (signupsOpen(env)) return { via: "open" };
  const email = normalizeInviteEmail(input.email);
  if (!email) throw new SignupsPausedError();
  const taken =
    (looksLikeInviteToken(input.inviteToken)
      ? await consumeInvite({ rawToken: input.inviteToken, email }, run)
      : null) ??
    // A failed lookup admits nobody: the same refusal (fail closed).
    (input.emailProven ? await consumeInviteForProvenEmail(email, run).catch(() => null) : null);
  if (!taken) throw new SignupsPausedError();
  return { via: "invite", inviteId: taken.id };
}

/**
 * Would this token admit this address (without taking it)? For the screens
 * that decide where to send someone before the write happens.
 */
export async function inviteWouldAdmit(
  rawToken: string | null | undefined,
  email: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  if (signupsOpen(env)) return true;
  if (!looksLikeInviteToken(rawToken)) return false;
  return inviteAdmits(await findInviteByToken(rawToken), email);
}
