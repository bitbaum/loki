/**
 * A person AccountKit created itself (a first OrangeCat or bitbaum sign-in)
 * gets Loki's `users` row under the same id and their personal org, so every
 * Loki table can reference them. Linking OrangeCat to an existing person
 * records the actor id, as the Auth.js signIn event does. OrangeCat's and
 * GitHub's tokens go to Loki's `accounts`, where publish, promote, the wallet
 * and the GitHub features read them (AccountKit itself stores no provider
 * token). Idempotent: AccountKit may call this more than once for one person.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import type { CreatedAccount } from "@bitbaum/accountkit/auth/server";
import { ORANGECAT_PROVIDER_ID } from "@bitbaum/accountkit/orangecat";
import { db } from "@/db";
import { authUsers } from "@/db/schema/accountkit";
import { accounts, users } from "@/db/schema";
import { isValidUuid } from "@/lib/utils";
import { bootstrapAfterSignIn } from "../bootstrap";
import { signupsOpen } from "../signup-gate";
import { claimRecentlyConsumedInvite } from "../signup-invites";

export async function ensureLokiUser(account: CreatedAccount): Promise<void> {
  if (!(await ensureRow(account))) return;
  await keepProviderTokens(account);
}

/** Does this person have a Loki row? */
export async function hasLokiUser(userId: string): Promise<boolean> {
  const [row] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
  return Boolean(row);
}

/**
 * The person's Loki row, made if missing. False when there is none and none
 * may be made: sign-ups are closed (lib/auth/signup-gate.ts) and no
 * invitation was taken for this person (lib/auth/signup-invites.ts). AccountKit's own
 * gate (./signup-gate-plugin.ts) refuses the person before they exist; this is
 * the backstop, so a person who got past it still gets no Loki account, and
 * the sign-in hook ends their session.
 */
async function ensureRow(account: CreatedAccount): Promise<boolean> {
  const actorId =
    account.providerId === ORANGECAT_PROVIDER_ID && isValidUuid(account.accountId)
      ? account.accountId
      : null;
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, account.userId))
    .limit(1);
  if (existing) {
    if (actorId) {
      await db
        .update(users)
        .set({ orangecatActorId: actorId, updatedAt: new Date() })
        .where(and(eq(users.id, account.userId), isNull(users.orangecatActorId)));
    }
    return true;
  }
  const [shared] = await db
    .select({ email: authUsers.email, name: authUsers.name, verified: authUsers.emailVerified })
    .from(authUsers)
    .where(eq(authUsers.id, account.userId))
    .limit(1);
  if (!shared) return false;
  // An address from a provider is never proof (AccountKit gives OIDC people a
  // `.invalid` placeholder), and Loki keeps no placeholder: such a person has
  // no address until they add one.
  const email = shared.email.endsWith(".invalid") ? null : shared.email;
  const row = {
    id: account.userId,
    email,
    name: shared.name || null,
    emailVerified: shared.verified && email ? new Date() : null,
    orangecatActorId: actorId,
  };
  if (signupsOpen()) {
    await db.insert(users).values(row).onConflictDoNothing();
  } else {
    // Closed: only a person whose invitation AccountKit's gate took moments
    // ago (./signup-gate-plugin.ts) gets a row, and the invitation is attached
    // to them in the same transaction, so one invitation makes one account.
    const made = await db
      .transaction(async (tx) => {
        await tx.insert(users).values(row).onConflictDoNothing();
        if (!(await claimRecentlyConsumedInvite(shared.email, account.userId, tx)))
          throw new NoInvitation();
        return true;
      })
      .catch((error) => {
        if (error instanceof NoInvitation) return false;
        throw error;
      });
    if (!made) {
      console.warn("[auth] no Loki row made: sign-ups are closed");
      return false;
    }
  }
  await bootstrapAfterSignIn({ id: account.userId, name: shared.name, email });
  return true;
}

class NoInvitation extends Error {}

/** The Auth.js account type each provider whose token Loki acts with was stored under. */
const TOKEN_PROVIDERS: Record<string, "oidc" | "oauth"> = {
  [ORANGECAT_PROVIDER_ID]: "oidc",
  github: "oauth",
};

/**
 * A provider's token set, as the Auth.js adapter kept it. A refresh token is
 * replaced, never blanked.
 */
async function keepProviderTokens({ userId, providerId, accountId, tokens }: CreatedAccount) {
  const type = TOKEN_PROVIDERS[providerId];
  if (!type || !tokens?.accessToken) return;
  const expiresAt = tokens.accessTokenExpiresAt
    ? Math.floor(tokens.accessTokenExpiresAt.getTime() / 1000)
    : null;
  await db
    .insert(accounts)
    .values({
      userId,
      type,
      provider: providerId,
      providerAccountId: accountId,
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken,
      expires_at: expiresAt,
      token_type: "bearer",
      scope: tokens.scope,
      id_token: tokens.idToken,
    })
    .onConflictDoUpdate({
      target: [accounts.provider, accounts.providerAccountId],
      set: {
        access_token: tokens.accessToken,
        refresh_token: sql`coalesce(excluded.refresh_token, ${accounts.refresh_token})`,
        expires_at: sql`coalesce(excluded.expires_at, ${accounts.expires_at})`,
        scope: sql`coalesce(excluded.scope, ${accounts.scope})`,
        id_token: sql`coalesce(excluded.id_token, ${accounts.id_token})`,
      },
    });
}
