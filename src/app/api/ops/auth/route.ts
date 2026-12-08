/**
 * GET /api/ops/auth — Caddy `forward_auth` for loki.orangecat.ch/ops.
 *
 * 204 for the operator's own browser session, 401 signed out or with a token
 * in the Authorization header, 403 for anyone else or a token-opened session.
 * No body, `Cache-Control: no-store`, no CORS. The rules live in
 * src/lib/ops-auth.ts. This path is outside the session proxy (src/proxy.ts)
 * so that its own empty 401 is the only answer, never the proxy's JSON one.
 */
import { resolveSessionCaller } from "@/lib/session";
import { configuredOpsUserId, handleOpsAuth } from "@/lib/ops-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return handleOpsAuth(req, {
    resolveCaller: resolveSessionCaller,
    opsUserId: configuredOpsUserId,
  });
}
