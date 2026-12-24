import { configuredOperatorUserId, isOperatorId } from "@/lib/auth/operator";
import type { BuildEngineChoice } from "@/db/schema/users";
import { db } from "@/db";
import { accountPrefixes } from "@/lib/media/objects";
import { forgetMedia } from "@/lib/media/r2";
import { users, invitations, sites, userProjects, waitlistEntries } from "@/db/schema";
import { eq, count, desc, sql, inArray } from "drizzle-orm";
import type { Plan, PlanStatus } from "@/db/schema/users";
import { USER_PURGE_ORDER } from "@/db/queries/user-purge-tables";
import { SignupsPausedError, signupsOpen } from "@/lib/auth/signup-gate";
import { admitNewAccount, looksLikeInviteToken, attachInviteInTx } from "@/lib/auth/signup-invites";
import { emailMatchesSql, normalizeEmail } from "@/lib/email-normalize";

export async function getUserById(id: string) {
  return db.query.users.findFirst({ where: eq(users.id, id) }) ?? null;
}

export async function getUserByUsername(username: string) {
  return db.query.users.findFirst({ where: eq(users.username, username) }) ?? null;
}

/** NFKC + lowercase on both sides (lib/email-normalize.ts, Skif DLE-24 S2). */
export async function getUserByEmail(email: string) {
  return db.query.users.findFirst({ where: emailMatchesSql(users.email, email) }) ?? null;
}

/**
 * A self-service sign-up. While sign-ups are closed it needs an invitation
 * for exactly this address (lib/auth/signup-invites.ts); the invitation is
 * taken and the person inserted in one transaction. Otherwise it throws
 * SignupsPausedError, before anything is written.
 */
export async function createUser(data: {
  name: string;
  email: string;
  passwordHash: string;
  inviteToken?: string | null;
}) {
  const email = normalizeEmail(data.email);
  if (!signupsOpen() && !looksLikeInviteToken(data.inviteToken)) throw new SignupsPausedError();
  return db.transaction(async (tx) => {
    const admission = await admitNewAccount({ email, inviteToken: data.inviteToken }, tx);
    const [user] = await tx
      .insert(users)
      .values({
        name: data.name,
        email,
        passwordHash: data.passwordHash,
        // The invitation came by mail to this address.
        ...(admission.via === "invite" ? { emailVerified: new Date() } : {}),
        // onboardedAt set server-side by POST /api/onboarding when username is valid
      })
      .returning({ id: users.id });
    if (admission.via === "invite") await attachInviteInTx(admission.inviteId, user.id, tx);
    return user;
  });
}

export async function getDefaultUser() {
  return db.query.users.findFirst({ where: eq(users.isDefault, true) }) ?? null;
}

/**
 * Does this account run THIS Loki instance? The operator, named by id in the
 * environment (lib/auth/operator.ts) — never `users.is_default`, which a
 * reseed or a restore can hand to another row (Skif M1, 2026-12-06).
 *
 * Featuring, plan grants, private builders, the whole-server views: the
 * operator's decisions, not any tenant's. Unset config: nobody.
 */
export async function isSiteOperator(userId: string): Promise<boolean> {
  return isOperatorId(userId);
}

/**
 * The operator's own row, by the configured id; null when it is unset or
 * names no account. For work done in the operator's name (an OrangeCat
 * notice, the instant preview's AI budget, the box builder's health) — not
 * for the landing page's public face, which getDefaultUser still answers.
 */
export async function getOperatorUser() {
  const id = configuredOperatorUserId();
  if (!id) return null;
  return (await db.query.users.findFirst({ where: eq(users.id, id) })) ?? null;
}

/**
 * Every account with its plan, paid first then newest — the operator's view
 * for granting, extending and revoking passes by hand (System → Plans).
 */
export async function listUsersWithPlans(limit = 200) {
  return db
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      email: users.email,
      plan: users.plan,
      planStatus: users.planStatus,
      planExpiresAt: users.planExpiresAt,
      isDefault: users.isDefault,
      privateBuilder: users.privateBuilder,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(sql`case when ${users.plan} = 'free' then 1 else 0 end`, desc(users.createdAt))
    .limit(limit);
}

/**
 * Every account for the operator's People list: plan, when it joined, and
 * what it drew from Loki's AI in the last 30 days (ai_spend, the same rows
 * the admission gate counts). Newest first.
 */
export async function listPeopleForOperator(limit = 200, now: Date = new Date()) {
  const fromDay = new Date(now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
  return db
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      email: users.email,
      plan: users.plan,
      planStatus: users.planStatus,
      planExpiresAt: users.planExpiresAt,
      createdAt: users.createdAt,
      tokens30d: sql<number>`coalesce((select sum(s.tokens) from ai_spend s where s.user_id = ${users.id} and s.day >= ${fromDay}::date), 0)::int`,
      turns30d: sql<number>`coalesce((select sum(s.turns) from ai_spend s where s.user_id = ${users.id} and s.day >= ${fromDay}::date), 0)::int`,
      lastActiveDay: sql<
        string | null
      >`(select max(s.day)::text from ai_spend s where s.user_id = ${users.id})`,
    })
    .from(users)
    .orderBy(desc(users.createdAt))
    .limit(limit);
}

/** The operator gives an account a private builder on the cloud, or takes it
 *  away; the box reconciles the flag (scripts/hetzner/reconcile-tenants.sh). */
export async function setPrivateBuilder(id: string, enabled: boolean): Promise<void> {
  await db
    .update(users)
    .set({ privateBuilder: enabled, updatedAt: new Date() })
    .where(eq(users.id, id));
}

/** What the person's builds run on: their own engine, or Loki's within its builds. */
export async function setBuildEngine(id: string, choice: BuildEngineChoice): Promise<void> {
  await db
    .update(users)
    .set({ buildEngine: choice, updatedAt: new Date() })
    .where(eq(users.id, id));
}

export async function getUserCount(): Promise<number> {
  const [{ value }] = await db.select({ value: count() }).from(users);
  return value;
}

export interface CreateInitialUserInput {
  name: string;
  passwordHash: string;
}

export async function createInitialUser(data: CreateInitialUserInput) {
  const [user] = await db
    .insert(users)
    .values({
      name: data.name,
      passwordHash: data.passwordHash,
      isDefault: true,
      onboardedAt: new Date(),
    })
    .returning({ id: users.id });
  return user;
}

export interface UpdateUserInput {
  username?: string;
  name?: string;
  profilePublic?: boolean;
  email?: string | null;
  image?: string | null;
  onboardedAt?: Date;
  emailVerified?: Date | null;
}

export interface UpdateUserBillingInput {
  plan?: Plan;
  planStatus?: PlanStatus | null;
  /** OrangeCat/BTC-rail pass expiry (now + period). Null clears it (e.g. the
   *  expiry cron reverting to free). */
  planExpiresAt?: Date | null;
}

export async function updateUserBilling(id: string, patch: UpdateUserBillingInput) {
  const [updated] = await db
    .update(users)
    .set({
      ...(patch.plan !== undefined && { plan: patch.plan }),
      ...(patch.planStatus !== undefined && { planStatus: patch.planStatus }),
      ...(patch.planExpiresAt !== undefined && { planExpiresAt: patch.planExpiresAt }),
      updatedAt: new Date(),
    })
    .where(eq(users.id, id))
    .returning();
  return updated ?? null;
}

/**
 * `keepSession`: on the staged AccountKit runtime, the shared session that is
 * making this change. The mirror trigger (migration 0130) ends every other
 * session of this person and keeps that one, so changing your own password
 * does not sign you out. Without it the write is exactly what it always was.
 */
export async function updateUserPasswordHash(
  id: string,
  passwordHash: string,
  keepSession?: string | null,
) {
  if (!keepSession) {
    await db.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, id));
    return;
  }
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('loki.keep_session', ${keepSession}, true)`);
    await tx.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, id));
  });
}

/**
 * Link (or clear) the user's OrangeCat actor — set on every "Login with
 * OrangeCat" sign-in (id_token.sub), see events.signIn in src/auth.ts.
 */
export async function setUserOrangeCatActorId(id: string, orangecatActorId: string | null) {
  await db.update(users).set({ orangecatActorId, updatedAt: new Date() }).where(eq(users.id, id));
}

/** Map an OrangeCat actor id → the Loki user. The entitlement webhook uses
 *  this to resolve which account a Bitcoin payment on OC belongs to. */
export async function getUserByOrangeCatActorId(orangecatActorId: string) {
  return db.query.users.findFirst({ where: eq(users.orangecatActorId, orangecatActorId) }) ?? null;
}

export async function updateUser(id: string, patch: UpdateUserInput) {
  const [updated] = await db
    .update(users)
    .set({
      ...(patch.username !== undefined && { username: patch.username }),
      ...(patch.name !== undefined && { name: patch.name }),
      ...(patch.profilePublic !== undefined && { profilePublic: patch.profilePublic }),
      ...(patch.email !== undefined && { email: patch.email }),
      ...(patch.image !== undefined && { image: patch.image }),
      ...(patch.onboardedAt !== undefined && { onboardedAt: patch.onboardedAt }),
      ...(patch.emailVerified !== undefined && { emailVerified: patch.emailVerified }),
      updatedAt: new Date(),
    })
    .where(eq(users.id, id))
    .returning();
  return updated ?? null;
}

/**
 * Permanently delete a user and everything they own (Settings → Danger zone).
 *
 * Everything runs in one transaction: the account is either fully gone or
 * untouched. After the hand-cleared tables above, deleting the users row
 * purges every onDelete:"cascade" table with it.
 */
export async function deleteUserAccount(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    for (const table of USER_PURGE_ORDER) {
      await tx.delete(table).where(eq(table.userId, userId));
    }
    await tx.update(invitations).set({ usedBy: null }).where(eq(invitations.usedBy, userId));
    // A data site holds its project with ON DELETE RESTRICT (so a project
    // cannot vanish from under a live site by accident). Deleting the account
    // is not an accident: its sites, their versions and builds go first.
    await tx
      .delete(sites)
      .where(
        inArray(
          sites.projectId,
          tx
            .select({ id: userProjects.id })
            .from(userProjects)
            .where(eq(userProjects.userId, userId)),
        ),
      );
    // Their place on the waitlist is kept by address, not by account.
    const [gone] = await tx.delete(users).where(eq(users.id, userId)).returning({
      email: users.email,
    });
    if (gone?.email) {
      await tx
        .delete(waitlistEntries)
        .where(eq(waitlistEntries.email, gone.email.trim().toLowerCase()));
    }
  });
  // Their pictures in the bucket (chat, reports' screenshots, commands') go
  // with them, by prefix: no row is left to name them.
  await forgetMedia({ prefixes: accountPrefixes(userId) });
}
