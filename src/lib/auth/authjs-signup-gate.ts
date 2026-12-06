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
 * Password sign-ins resolve existing users only; X's (x-1a) gates itself
 * (db/queries/oauth-x.ts).
 */
import type { Adapter } from "next-auth/adapters";
import { isValidUuid } from "@/lib/utils";
import { WAITLIST_PATH, assertSignupsOpen, signupsOpen } from "./signup-gate";

export const WAITLIST_SIGN_IN_REDIRECT = `${WAITLIST_PATH}?from=sign-in`;

/** Wraps an adapter so its createUser refuses while sign-ups are closed. */
export function gateAdapterCreateUser<A extends Adapter>(
  adapter: A,
  env: NodeJS.ProcessEnv = process.env,
): A {
  const createUser = adapter.createUser?.bind(adapter);
  if (!createUser) return adapter;
  return {
    ...adapter,
    createUser: async (user: Parameters<NonNullable<Adapter["createUser"]>>[0]) => {
      assertSignupsOpen(env);
      return createUser(user);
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
  userExistsByEmail: (email: string) => Promise<boolean>;
}

/** Providers Auth.js links to an existing account by verified address (allowDangerousEmailAccountLinking). */
const EMAIL_LINKING_PROVIDERS = new Set(["github", "google"]);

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
  if (
    account.provider &&
    EMAIL_LINKING_PROVIDERS.has(account.provider) &&
    user.email &&
    (await deps.userExistsByEmail(user.email))
  ) {
    return null;
  }
  return WAITLIST_SIGN_IN_REDIRECT;
}

/** Auth.js's session cookie, either spelling (secure prefix in production). */
export function hasAuthJsSessionCookie(names: Iterable<string>): boolean {
  for (const name of names) {
    if (/^(__Secure-)?(authjs|next-auth)\.session-token(\.\d+)?$/.test(name)) return true;
  }
  return false;
}
