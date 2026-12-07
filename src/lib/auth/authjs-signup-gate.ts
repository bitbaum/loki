/**
 * The sign-up gate on the Auth.js runtime (the fallback when AUTH_RUNTIME is
 * not "accountkit"). See lib/auth/signup-gate.ts for the rule.
 *
 * Two layers, because Auth.js decides "new or existing" in two places:
 *
 * 1. The adapter's createUser is the one write that makes a new person on a
 *    first GitHub, Google or OrangeCat round trip. While closed it throws, so
 *    nothing can be created whatever the callback said. Linking a provider to
 *    a signed-in account never calls it.
 * 2. The signIn callback sends a first-time OAuth/OIDC visitor to the waitlist
 *    before Auth.js reaches the adapter, so they see a page and not an error.
 *    A request carrying a session cookie may be a signed-in person linking a
 *    second provider; it is let through to the adapter, where layer 1 still
 *    holds if the cookie was not a real session.
 *
 * While closed, an invitation opens both layers (lib/auth/signup-invites.ts):
 * the invite cookie's token AND the provider's address equal to the
 * invitation's. The callback only checks it would; createUser takes it.
 *
 * No address is an identity: GitHub and Google no longer link to an existing
 * account by email (allowDangerousEmailAccountLinking is false in src/auth.ts),
 * so a provider that is not linked yet is a NEW person here, and meets the gate.
 *
 * Password sign-ins resolve existing users only; X's (x-1a) gates itself
 * (db/queries/oauth-x.ts).
 */
import type { Adapter } from "next-auth/adapters";
import { isValidUuid } from "@/lib/utils";
import { WAITLIST_PATH, signupsOpen } from "./signup-gate";
import {
  admitNewAccount,
  INVITE_CONFIRM_EMAIL_PATH,
  inviteTokenFromCookieHeader,
  markInviteUsedBy,
  releaseInvite,
} from "./signup-invites";

/** The invite cookie's token for the request Auth.js is handling, if any. */
async function inviteTokenFromRequest(): Promise<string | null> {
  try {
    const { headers } = await import("next/headers");
    return inviteTokenFromCookieHeader((await headers()).get("cookie"));
  } catch {
    return null; // outside a request: no cookie, no invitation
  }
}

/**
 * Attach the invite to the account the adapter just made. The adapter's insert
 * is its own write, so this cannot share its transaction: one retry, then a
 * logged warning, never a silent drop (Skif DLE-24 N-S3c). An unattached
 * invite still never reopens, because its address now has an account
 * (signup-invites.ts notTaken).
 */
export async function attachOrLog(
  inviteId: string,
  userId: string,
  attach: (inviteId: string, userId: string) => Promise<boolean> = markInviteUsedBy,
): Promise<boolean> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (await attach(inviteId, userId)) return true;
      lastError = null; // matched nothing: someone else holds it; no retry helps
      break;
    } catch (error) {
      lastError = error;
    }
  }
  const { logDebug } = await import("@/db/queries/debug-logs");
  await logDebug({
    source: "auth.invite-attach",
    level: "warn",
    message: "invite not attached to the account it made",
    meta: {
      inviteId,
      userId,
      error: lastError instanceof Error ? lastError.message.slice(0, 300) : null,
    },
  }).catch(() => {});
  return false;
}

export const WAITLIST_SIGN_IN_REDIRECT = `${WAITLIST_PATH}?from=sign-in`;

/**
 * Wraps an adapter so its createUser refuses while sign-ups are closed,
 * unless an invitation for the new person's address is taken first.
 */
export function gateAdapterCreateUser<A extends Adapter>(
  adapter: A,
  env: NodeJS.ProcessEnv = process.env,
  inviteToken: () => Promise<string | null> = inviteTokenFromRequest,
): A {
  const createUser = adapter.createUser?.bind(adapter);
  if (!createUser) return adapter;
  return {
    ...adapter,
    createUser: async (user: Parameters<NonNullable<Adapter["createUser"]>>[0]) => {
      const admission = await admitNewAccount(
        { email: user.email, inviteToken: signupsOpen(env) ? null : await inviteToken() },
        undefined,
        env,
      );
      let created: Awaited<ReturnType<typeof createUser>>;
      try {
        created = await createUser(user);
      } catch (error) {
        // The create failed: never burn the invite (Skif DLE-24 S3c).
        if (admission.via === "invite") await releaseInvite(admission.inviteId).catch(() => {});
        throw error;
      }
      if (admission.via === "invite") await attachOrLog(admission.inviteId, created.id);
      return created;
    },
  };
}

export interface SignInGateInput {
  user: { id?: string | null; email?: string | null };
  account: { type?: string; provider?: string } | null | undefined;
  /** The request carries an Auth.js session cookie (maybe a person linking a provider). */
  hasSessionCookie: boolean;
}

export interface SignInGateDeps {
  userExists: (id: string) => Promise<boolean>;
  /** Would an invitation (the invite cookie's token) admit this address? */
  inviteAdmits: (email: string) => Promise<boolean>;
  /** Is the invite cookie's token live for ANOTHER address, and the provider's
   *  address verified? Records it on the invite (offerInviteRebind). */
  inviteForAnotherAddress?: (email: string) => Promise<boolean>;
}

/**
 * Where a sign-in goes instead of creating an account, or null to let it
 * continue. Only OAuth/OIDC round trips are judged: everything else either
 * resolves an existing user or gates itself.
 */
export async function authJsSignInRedirect(
  { user, account, hasSessionCookie }: SignInGateInput,
  deps: SignInGateDeps,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | null> {
  if (signupsOpen(env)) return null;
  if (account?.type !== "oauth" && account?.type !== "oidc") return null;
  if (hasSessionCookie) return null;
  // Auth.js passes the stored user (its uuid) when the provider account is already linked.
  if (user.id && isValidUuid(user.id) && (await deps.userExists(user.id))) return null;
  if (user.email && (await deps.inviteAdmits(user.email))) return null;
  // The invitee's own link, but the provider gave another address: confirm
  // step, not a refusal (Skif DLE-24 S3b).
  if (user.email && (await deps.inviteForAnotherAddress?.(user.email)))
    return INVITE_CONFIRM_EMAIL_PATH;
  return WAITLIST_SIGN_IN_REDIRECT;
}

/** Auth.js's session cookie, either spelling (secure prefix in production). */
export function hasAuthJsSessionCookie(names: Iterable<string>): boolean {
  for (const name of names) {
    if (/^(__Secure-)?(authjs|next-auth)\.session-token(\.\d+)?$/.test(name)) return true;
  }
  return false;
}
