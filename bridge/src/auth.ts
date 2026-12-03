// Authenticate an SSE connection against the existing agent_tokens table.
//
// The web app and Fleet Runner desktop already mint ck_*-prefixed tokens
// via Settings → Agent tokens; this just validates that the incoming
// token is one of those, bound to which user. We re-use the same lookup
// the cloud API uses (see src/db/queries/agent-tokens.ts) so the token
// surface is genuinely shared — there is no separate auth system that
// can drift.
//
// Tokens are stored as SHA-256 (agent_tokens.token_hash) with a scope and an
// optional expiry; see src/lib/agent-token-scope.ts. The bridge accepts the
// scopes in BRIDGE_TOKEN_SCOPES only.
//
// Two ways in, and only two:
//   1. `?ticket=sst_…`: a ~5 minute, SSE-only ticket the web app mints from the
//      signed-in session (sse_tickets, stored as a SHA-256). This is what a
//      browser uses, because EventSource cannot set headers.
//   2. `Authorization: Bearer ck_…`: an agent token, for Node clients (the
//      desktop runner) that can set headers.
// A token in the query string (`?token=ck_…`) is a LEGACY path, honoured only
// until LEGACY_QUERY_TOKEN_UNTIL so Fleet Runner builds that predate the header
// keep their live updates while they update. URLs end up in proxy logs, history
// and referrers, so after that date it is refused (401) with no deploy needed.

import type { Pool } from "pg";
import { TICKET_RE, hashTicket } from "./ticket.js";

const TOKEN_RE = /^ck_[a-f0-9]{48,}$/;

/**
 * The single source of truth for the legacy `?token=ck_*` window: 14 days after
 * the planned merge. After this instant the bridge refuses ?token= on its own.
 *
 * Remove the ?token= fallback (this constant, legacyQueryTokenAllowed, the
 * counter and the legacy branch in authenticateSse) when legacy uses reach 0 or
 * on 2026-12-18, whichever comes first.
 */
export const LEGACY_QUERY_TOKEN_UNTIL = new Date("2026-12-18T00:00:00Z");

/** Is the legacy ?token= fallback still switched on at `now`? Pure. */
export function legacyQueryTokenAllowed(now: Date | number = new Date()): boolean {
  return new Date(now).getTime() < LEGACY_QUERY_TOKEN_UNTIL.getTime();
}

// Count-only: how many times a legacy ?token= was accepted since this process
// started. Never holds, and is never logged next to, the token or the URL.
let legacyQueryTokenUses = 0;
export function legacyQueryTokenUseCount(): number {
  return legacyQueryTokenUses;
}
/** Test hook. */
export function resetLegacyQueryTokenUses(): void {
  legacyQueryTokenUses = 0;
}

export interface AuthResult {
  ok: true;
  userId: string;
  tokenId: string;
}

export interface AuthFail {
  ok: false;
  reason: "missing" | "malformed" | "not-found" | "expired" | "token-in-query" | "wrong-scope";
}

/** The part of pg's Pool the validators use, so tests can pass a fake. */
export type Queryable = Pick<Pool, "query">;

/** Scopes the bridge's Bearer path accepts. Mirrors SURFACE_SCOPES.bridge (src/lib/agent-token-scope.ts). */
export const BRIDGE_TOKEN_SCOPES: readonly string[] = ["legacy", "runner"];

interface TokenRow {
  id: string;
  user_id: string;
  scope: string;
  expires_at: string | null;
}

/**
 * Validate a plaintext ck_* token (Authorization: Bearer) and return the bound
 * user_id. Looked up by SHA-256 (agent_tokens.token_hash); a plaintext fallback
 * exists only for rows whose token_hash is still null (written by an old app
 * instance mid-deploy), which it backfills. Expired tokens and scopes the
 * bridge does not accept are refused.
 *
 * Best-effort updates `last_used_at`; never blocks the response on it.
 */
export async function validateToken(
  pool: Queryable,
  rawToken: string | undefined | null,
): Promise<AuthResult | AuthFail> {
  if (!rawToken) return { ok: false, reason: "missing" };
  if (!TOKEN_RE.test(rawToken)) return { ok: false, reason: "malformed" };

  const byHash = await pool.query<TokenRow>(
    `SELECT id, user_id, scope, expires_at
       FROM agent_tokens
      WHERE token_hash = $1
      LIMIT 1`,
    [hashTicket(rawToken)],
  );
  let row = byHash.rows[0];
  if (!row) {
    const legacy = await pool.query<TokenRow>(
      `SELECT id, user_id, scope, expires_at
         FROM agent_tokens
        WHERE token_hash IS NULL AND token = $1
        LIMIT 1`,
      [rawToken],
    );
    row = legacy.rows[0];
    if (row) {
      pool
        .query(
          `UPDATE agent_tokens SET token_hash = $2, token_prefix = $3, token = NULL WHERE id = $1`,
          [row.id, hashTicket(rawToken), rawToken.slice(0, 8)],
        )
        .catch(() => {});
    }
  }
  if (!row) return { ok: false, reason: "not-found" };

  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    return { ok: false, reason: "expired" };
  }
  if (!BRIDGE_TOKEN_SCOPES.includes(row.scope)) return { ok: false, reason: "wrong-scope" };

  // Touch last_used_at without blocking the auth response.
  pool
    .query("UPDATE agent_tokens SET last_used_at = NOW() WHERE id = $1", [row.id])
    .catch(() => {});

  return { ok: true, userId: row.user_id, tokenId: row.id };
}

/** Validate a `?ticket=sst_…` value against sse_tickets (hash lookup, not expired). */
export async function validateTicket(
  pool: Queryable,
  rawTicket: string | undefined | null,
): Promise<AuthResult | AuthFail> {
  if (!rawTicket) return { ok: false, reason: "missing" };
  if (!TICKET_RE.test(rawTicket)) return { ok: false, reason: "malformed" };

  const { rows } = await pool.query<{ id: string; user_id: string; expires_at: string }>(
    `SELECT id, user_id, expires_at
       FROM sse_tickets
      WHERE ticket_hash = $1
        AND scope = 'sse'
      LIMIT 1`,
    [hashTicket(rawTicket)],
  );
  if (rows.length === 0) return { ok: false, reason: "not-found" };
  const row = rows[0]!;
  if (new Date(row.expires_at).getTime() <= Date.now()) return { ok: false, reason: "expired" };
  return { ok: true, userId: row.user_id, tokenId: row.id };
}

/**
 * Authenticate an /sse request from its URL and headers.
 * `?token=` is accepted only while legacyQueryTokenAllowed(now) and only on its
 * own (never alongside a ticket or Bearer header); otherwise it is refused with
 * reason "token-in-query", whatever its value.
 */
export async function authenticateSse(
  pool: Queryable,
  url: URL,
  headers: { authorization?: string | string[] | undefined },
  now: Date | number = new Date(),
): Promise<AuthResult | AuthFail> {
  const ticket = url.searchParams.get("ticket");
  const header = Array.isArray(headers.authorization)
    ? headers.authorization[0]
    : headers.authorization;

  if (url.searchParams.has("token")) {
    // Legacy: only alone, only before the cut-off date.
    if (!legacyQueryTokenAllowed(now) || ticket || header) {
      return { ok: false, reason: "token-in-query" };
    }
    const r = await validateToken(pool, url.searchParams.get("token"));
    if (r.ok) legacyQueryTokenUses++;
    return r;
  }

  if (ticket) return validateTicket(pool, ticket);

  if (header && /^Bearer /i.test(header)) {
    return validateToken(pool, header.slice(7).trim());
  }
  return { ok: false, reason: "missing" };
}
