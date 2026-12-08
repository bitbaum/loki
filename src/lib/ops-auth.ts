/**
 * Who may open the ops page at loki.orangecat.ch/ops — decided here, asked by
 * Caddy's `forward_auth` through GET /api/ops/auth (CADDY-PROPOSAL, Skif's
 * conditions of 6 Dec 2026).
 *
 * One person: the operator, named by user id in `LOKI_OPERATOR_USER_ID` (or
 * `LOKI_OPS_USER_ID`, and the APP_/COCKPIT_ aliases; lib/auth/operator.ts). Not `users.is_default`: that flag is a property a
 * reseed or a restore can hand to another row, and an id is not. Unset means
 * nobody — the page stays shut until the id is configured.
 *
 * A browser session only. A request that carries an Authorization header (a
 * Bearer, a `ck_` agent token, a runner token) is refused before any session
 * is read: the prompt-injectable agents on the box hold tokens, and a token is
 * never the operator in front of a screen. A browser session opened WITH a
 * token (lib/auth/token-session.ts) is refused the same way.
 *
 * Answers carry no body, `Cache-Control: no-store` and no CORS headers:
 *   204  the operator's own browser session (the only 2xx: forward_auth lets
 *        any 2xx through)
 *   401  signed out, or a token in the Authorization header
 *   403  any other signed-in account, or a token-opened session
 */
import { configuredOperatorUserId } from "@/lib/auth/operator";

export type OpsCaller = { userId: string; viaToken: boolean } | null;

export type OpsAuthDeps = {
  /** The cookie session's caller (lib/session.ts resolveSessionCaller). */
  resolveCaller: () => Promise<OpsCaller>;
  /** The operator's user id, or "" when not configured. */
  opsUserId: () => string;
};

/** The operator's id (lib/auth/operator.ts): LOKI_OPERATOR_USER_ID, or this
 *  page's own LOKI_OPS_USER_ID. One answer for the ops page and every other
 *  operator-only power. */
export function configuredOpsUserId(): string {
  return configuredOperatorUserId();
}

/** The verdict alone, for tests and for the handler. */
export function decideOpsAuth(input: {
  hasAuthorization: boolean;
  caller: OpsCaller;
  opsUserId: string;
}): 204 | 401 | 403 {
  if (input.hasAuthorization) return 401;
  if (!input.caller) return 401;
  if (input.caller.viaToken) return 403;
  const want = input.opsUserId.trim().toLowerCase();
  if (!want) return 403;
  return input.caller.userId.trim().toLowerCase() === want ? 204 : 403;
}

export function opsAuthResponse(status: 204 | 401 | 403): Response {
  return new Response(null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

/** The handler body: GET /api/ops/auth. */
export async function handleOpsAuth(req: Request, deps: OpsAuthDeps): Promise<Response> {
  // Checked before the session is read: a token never reaches the lookup.
  const hasAuthorization = req.headers.has("authorization");
  if (hasAuthorization) return opsAuthResponse(401);
  let caller: OpsCaller = null;
  try {
    caller = await deps.resolveCaller();
  } catch {
    // A session that cannot be read is no session: closed, not open.
    caller = null;
  }
  return opsAuthResponse(decideOpsAuth({ hasAuthorization, caller, opsUserId: deps.opsUserId() }));
}
