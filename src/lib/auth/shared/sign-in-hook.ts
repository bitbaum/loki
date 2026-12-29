/**
 * Every new session on the shared runtime gets what a Loki sign-in always
 * gets, whichever way the person came in: password (through the compat layer
 * or the sign-in card's second-factor step), passkey, the sign-in link, or an
 * OIDC round trip.
 *
 * - The person has a Loki `users` row under their AccountKit id. A sign-in
 *   link to a new address creates the AccountKit person without attaching a
 *   sign-in method, so `onAccountCreated` (ensureLokiUser) never ran for them;
 *   this is where they get their row.
 * - Onboarding heal and the personal org (bootstrapAfterSignIn).
 *
 * Both are idempotent and never block the sign-in: a throw is logged.
 *
 * One exception blocks it: while sign-ups are closed (lib/auth/signup-gate.ts)
 * a session for a person with no Loki row is a new account that slipped past
 * AccountKit's gate (./signup-gate-plugin.ts). The session is ended, a person
 * AccountKit made moments ago is removed again (no orphan), and the request
 * gets the same refusal every sign-up path gives.
 */
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { bootstrapAfterSignIn } from "../bootstrap";
import { signupsOpen } from "../signup-gate";
import { ensureLokiUser, hasLokiUser } from "./accounts";
import { isFreshOrphan, signupsPausedApiError } from "./signup-gate-plugin";

/** A callback that finishes while a session is already open is a link, not a sign-in. */
const linking = new WeakSet<object>();

export function lokiSignInHook(): BetterAuthPlugin {
  return {
    id: "loki-sign-in",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/link-social",
          handler: createAuthMiddleware(async (ctx) => {
            const current = await getSessionFromCtx(ctx).catch(() => null);
            if (!current?.user.id || !current.session.id) {
              throw new APIError("UNAUTHORIZED", { message: "Sign in as yourself." });
            }
            const { freshAuthAt, freshAuthHolds } = await import("@/lib/fresh-auth");
            const fresh = freshAuthHolds(
              await freshAuthAt(current.user.id, `accountkit:${current.session.id}`),
            );
            if (!fresh) {
              throw new APIError("FORBIDDEN", {
                message: "Sign in again, then connect that account.",
              });
            }
          }),
        },
        {
          matcher: (ctx) => Boolean(ctx.path?.startsWith("/callback/")),
          handler: createAuthMiddleware(async (ctx) => {
            const current = await getSessionFromCtx(ctx).catch(() => null);
            if (current?.session.id) linking.add(ctx);
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/sign-out",
          handler: createAuthMiddleware(async (ctx) => {
            const current = await getSessionFromCtx(ctx).catch(() => null);
            if (!current?.user.id || !current.session.id) return;
            try {
              const { clearFreshAuth } = await import("@/lib/fresh-auth");
              await clearFreshAuth(current.user.id, `accountkit:${current.session.id}`);
            } catch (error) {
              console.error(
                `[auth] fresh authentication was not cleared: ${(error as Error).name}`,
              );
            }
          }),
        },
      ],
      after: [
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            const created = ctx.context.newSession;
            if (!created) return;
            const { user, session } = created;
            try {
              await ensureLokiUser({
                userId: user.id,
                providerId: "session",
                accountId: user.id,
                tokens: {
                  accessToken: null,
                  refreshToken: null,
                  idToken: null,
                  accessTokenExpiresAt: null,
                  scope: null,
                },
              });
            } catch (error) {
              console.error(`[auth] Loki sign-in hook failed: ${(error as Error).name}`);
            }
            if (!signupsOpen() && !(await hasLokiUser(user.id).catch(() => true))) {
              const internal = ctx.context.internalAdapter;
              await internal.deleteSession(session.token).catch(() => {});
              if (isFreshOrphan(user.createdAt)) {
                await internal.deleteUser(user.id).catch(() => {});
              }
              throw signupsPausedApiError();
            }
            try {
              const email = user.email?.endsWith(".invalid") ? null : user.email;
              await bootstrapAfterSignIn({ id: user.id, name: user.name || null, email });
            } catch (error) {
              console.error(`[auth] Loki sign-in hook failed: ${(error as Error).name}`);
            }
            try {
              if (!linking.has(ctx)) {
                const { stampFreshAuthAfterSignIn } = await import("@/lib/fresh-auth");
                await stampFreshAuthAfterSignIn(ctx.path, user.id, session.id);
              }
            } catch (error) {
              console.error(
                `[auth] fresh authentication was not recorded: ${(error as Error).name}`,
              );
            }
          }),
        },
      ],
    },
  };
}
