/**
 * Changing the address of an account, on AccountKit's own verified change: a
 * link goes to the NEW address and nothing changes until it is opened. The
 * database's mirror then carries the address to Loki's `users` row.
 *
 * Two rules of Loki's around it, since the address can reset the password:
 * a person proves who they are again first (a session older than AccountKit's
 * `freshAge` is asked to sign in), and the address in use now is told.
 */
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { isDemoEmail } from "@/config/demo";
import { emailChangeAskedTemplate, sendEmailFire } from "@/lib/email";

export const EMAIL_CHANGE_PATH = "/change-email";
export const SIGN_IN_AGAIN =
  "To change your email, sign out and in again first. That shows it is you.";

/** Whether a session is recent enough to change what the account hangs on. */
export function isRecentSession(createdAt: Date | string, freshAgeSeconds: number, now: number) {
  const at = new Date(createdAt).getTime();
  return Number.isFinite(at) && now - at < freshAgeSeconds * 1000;
}

const matcher = (ctx: { path?: string }) => ctx.path === EMAIL_CHANGE_PATH;

export function lokiEmailChange(): BetterAuthPlugin {
  return {
    id: "loki-email-change",
    hooks: {
      before: [
        {
          matcher,
          handler: createAuthMiddleware(async (ctx) => {
            const current = await getSessionFromCtx(ctx);
            if (!current) return; // The endpoint refuses it itself.
            if (isDemoEmail(current.user.email))
              throw new APIError("FORBIDDEN", { message: "The demo account keeps its address." });
            const { freshAge } = ctx.context.sessionConfig;
            if (!isRecentSession(current.session.createdAt, freshAge, Date.now()))
              throw new APIError("FORBIDDEN", { message: SIGN_IN_AGAIN });
          }),
        },
      ],
      after: [
        {
          matcher,
          handler: createAuthMiddleware(async (ctx) => {
            if (ctx.context.returned instanceof APIError) return;
            const current = await getSessionFromCtx(ctx);
            const to = current?.user.email;
            if (!to || to.endsWith(".invalid")) return;
            const { subject, html, text } = emailChangeAskedTemplate();
            sendEmailFire(to, subject, html, text);
          }),
        },
      ],
    },
  };
}
