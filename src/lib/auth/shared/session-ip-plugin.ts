/**
 * The client's address on every new AccountKit session (auth_sessions.ip_address).
 *
 * AccountKit turns better-auth's IP tracking off for every product ("an IP
 * address next to a session is personal data the product does not need").
 * Loki now needs it: sign-ups reopen by invitation (DLE-24), and when a
 * fresh account misbehaves the operator must be able to say where its
 * sessions came from, beside the shell's own audit trail
 * (shell_audit_events.ip). Kept only as long as the session row: AccountKit
 * sessions expire after 14 days.
 *
 * Read the way every Loki rate limit reads it (limitkit clientIp: the hop
 * Caddy wrote, counted from the right), never the caller-chosen leftmost
 * X-Forwarded-For entry.
 */
import type { BetterAuthPlugin } from "better-auth";
import { clientIp } from "@bitbaum/limitkit";

type CtxLike = { headers?: Headers; request?: Request } | null | undefined;

/** The address for a session being created, or null when there is no request. */
export function sessionClientIp(ctx: CtxLike): string | null {
  const headers = ctx?.headers ?? ctx?.request?.headers;
  if (!headers) return null;
  const ip = clientIp(headers);
  return ip && ip !== "unknown" ? ip.slice(0, 64) : null;
}

export function lokiSessionIp(): BetterAuthPlugin {
  return {
    id: "loki-session-ip",
    init: () => ({
      options: {
        databaseHooks: {
          session: {
            create: {
              before: async (session, ctx) => {
                const ip = sessionClientIp(ctx as CtxLike);
                if (!ip) return;
                return { data: { ...session, ipAddress: ip } };
              },
            },
          },
        },
      },
    }),
  };
}
