/**
 * Loki Desktop's window, signed in after its person said "Yes, it's mine" in
 * the browser (lib/machines/desktop-connect.ts). GET
 * /api/auth/loki/desktop-window?code=… works once, within two minutes, and
 * opens that person's own session: they said yes while signed in, for the
 * computer they sit at. Anything else lands on the sign-in page.
 * The new session is not a fresh authentication. AccountKit would treat its
 * creation time as recent; Loki's stamp is what adding a passkey and changing
 * the email require, and this handoff does not write that stamp.
 */
import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";
import { ROUTES } from "@/config/auth";
import { takeWindowCode } from "@/db/queries/machine-pairings";
import { DESKTOP_WINDOW_PATH } from "@/lib/machines/desktop-connect";

export function lokiDesktopWindow(): BetterAuthPlugin {
  return {
    id: "loki-desktop-window",
    endpoints: {
      lokiDesktopWindowOpen: createAuthEndpoint(
        DESKTOP_WINDOW_PATH,
        { method: "GET", query: z.object({ code: z.string().min(1).max(200) }) },
        async (ctx) => {
          const to = (path: string) =>
            ctx.redirect(new URL(path, new URL(ctx.context.baseURL).origin).toString());
          const userId = await takeWindowCode(ctx.query.code);
          const user = userId && (await ctx.context.internalAdapter.findUserById(userId));
          if (!userId || !user) throw to(ROUTES.SIGN_IN);
          const session = await ctx.context.internalAdapter.createSession(userId);
          if (!session) throw to(ROUTES.SIGN_IN);
          await setSessionCookie(ctx, { session, user });
          throw to(ROUTES.APP_HOME);
        },
      ),
    },
  };
}
