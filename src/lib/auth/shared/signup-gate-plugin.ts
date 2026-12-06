/**
 * The sign-up gate on the AccountKit runtime (src/lib/auth/signup-gate.ts).
 *
 * Production runs here (AUTH_RUNTIME=accountkit), and every way a new person
 * can appear in AccountKit ends in one write: better-auth's user create. A
 * password sign-up, a sign-in link or code to a new address, a first OAuth or
 * OIDC round trip (OrangeCat, GitHub, the shared sign-in), a Lightning login.
 * So the gate sits on that write (`databaseHooks.user.create.before`): while
 * sign-ups are closed it throws before the person exists, and no orphan
 * AccountKit person is ever left behind. People who already exist never reach
 * that write and sign in as before.
 *
 * Two refinements:
 * - The password sign-up endpoint is refused up front, before better-auth
 *   looks the address up: otherwise a taken address would answer "already
 *   exists" and a free one "paused", which tells a stranger who has an account.
 * - A browser round trip (an OAuth callback, a link) that hits the gate lands
 *   on the waitlist instead of a JSON error page.
 *
 * While closed, an invitation opens it (lib/auth/signup-invites.ts): the
 * invite cookie's raw token AND the new person's address equal to the
 * invitation's. The create write TAKES the invitation (atomic, single-use);
 * the sign-up endpoint only checks it would, so a stranger without one still
 * meets the same refusal before any address lookup.
 *
 * Loki rows created by Loki's own writers (/setup's first account, the demo
 * reseed) reach `auth_users` through the database mirror, not through this
 * hook, so they are unaffected.
 */
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import {
  SIGNUPS_PAUSED_CODE,
  SIGNUPS_PAUSED_MESSAGE,
  WAITLIST_PATH,
  isSignupsPausedError,
  signupsOpen,
} from "../signup-gate";
import { admitNewAccount, inviteTokenFromCookieHeader, inviteWouldAdmit } from "../signup-invites";

/** The invite cookie's token on a better-auth endpoint context, if any. */
type CtxLike = { headers?: Headers; request?: Request } | null | undefined;
export function inviteTokenFromContext(ctx: CtxLike): string | null {
  const header = ctx?.headers?.get?.("cookie") ?? ctx?.request?.headers?.get?.("cookie") ?? null;
  return inviteTokenFromCookieHeader(header);
}

export function signupsPausedApiError(): APIError {
  return new APIError("FORBIDDEN", { message: SIGNUPS_PAUSED_MESSAGE, code: SIGNUPS_PAUSED_CODE });
}

/**
 * The backstop (./sign-in-hook.ts) removes a person with no Loki row only when
 * AccountKit made them this recently: an orphan of the very request it refuses.
 */
export const ORPHAN_WINDOW_MS = 10 * 60 * 1000;

export function isFreshOrphan(createdAt: Date | string | undefined, now = Date.now()): boolean {
  if (!createdAt) return false;
  const at = new Date(createdAt).getTime();
  return Number.isFinite(at) && now - at < ORPHAN_WINDOW_MS;
}

/** The sign-up endpoints, refused whole while closed (no lookup, no enumeration). */
export function isSignUpPath(path: string | undefined): boolean {
  return typeof path === "string" && path.startsWith("/sign-up");
}

/** Duck-typed: better-auth's APIError can come from more than one module copy. */
function isPausedError(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { body?: { code?: unknown } }).body?.code === SIGNUPS_PAUSED_CODE
  );
}

export function lokiSignupGate(env: NodeJS.ProcessEnv = process.env): BetterAuthPlugin {
  return {
    id: "loki-signup-gate",
    init: () => ({
      options: {
        databaseHooks: {
          user: {
            create: {
              before: async (user, ctx) => {
                if (signupsOpen(env)) return;
                try {
                  await admitNewAccount(
                    {
                      email: (user as { email?: string | null }).email,
                      inviteToken: inviteTokenFromContext(ctx as CtxLike),
                    },
                    undefined,
                    env,
                  );
                } catch (error) {
                  if (isSignupsPausedError(error)) throw signupsPausedApiError();
                  throw error;
                }
              },
            },
          },
        },
      },
    }),
    hooks: {
      before: [
        {
          matcher: (ctx) => isSignUpPath(ctx.path) && !signupsOpen(env),
          handler: createAuthMiddleware(async (ctx) => {
            // Refused whole unless an invitation would admit this address.
            const email = (ctx.body as { email?: unknown } | undefined)?.email;
            const ok = await inviteWouldAdmit(
              inviteTokenFromContext(ctx as CtxLike),
              typeof email === "string" ? email : null,
              env,
            ).catch(() => false);
            if (!ok) throw signupsPausedApiError();
          }),
        },
      ],
      after: [
        {
          // A browser navigation (GET: an OAuth callback, a sign-in link) that
          // the gate refused goes to the waitlist, not to a JSON body.
          matcher: (ctx) =>
            (ctx.method ?? ctx.request?.method) === "GET" && isPausedError(ctx.context?.returned),
          handler: createAuthMiddleware(async (ctx) => {
            const origin = new URL(ctx.context.baseURL).origin;
            // A Response, not ctx.redirect: a thrown redirect here keeps the
            // refusal's 403 status, and a browser does not follow a 403.
            return new Response(null, {
              status: 302,
              headers: { location: new URL(`${WAITLIST_PATH}?from=sign-in`, origin).toString() },
            });
          }),
        },
      ],
    },
  };
}
