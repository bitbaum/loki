// Authenticate an SSE connection against the existing agent_tokens table.
//
// The web app and Fleet Runner desktop already mint ck_*-prefixed tokens
// via Settings → Agent tokens; this just validates that the incoming
// token is one of those, bound to which user. We re-use the same lookup
// the cloud API uses (see src/db/queries/agent-tokens.ts) so the token
// surface is genuinely shared — there is no separate auth system that
// can drift.
//
// IMPORTANT: tokens are stored in plaintext in the `token` column today,
// keyed by the token itself rather than a hash. That's the existing
// scheme; we mirror it. When the cloud rotates to hashed storage (a
// follow-up), this validator updates in lockstep.
//
// Two ways in, and only two:
//   1. `?ticket=sst_…`: a ~5 minute, SSE-only ticket the web app mints from the
//      signed-in session (sse_tickets, stored as a SHA-256). This is what a
//      browser uses, because EventSource cannot set headers.
//   2. `Authorization: Bearer ck_…`: an agent token, for Node clients (the
//      desktop runner) that can set headers.
// A token in the query string (`?token=ck_…`) is refused: URLs end up in proxy
// logs, history and referrers, and a ck_ token never expires on its own.

import type { Pool } from "pg";
import { TICKET_RE, hashTicket } from "./ticket.js";

const TOKEN_RE = /^ck_[a-f0-9]{48,}$/;

export interface AuthResult {
  ok: true;
  userId: string;
  tokenId: string;
}

export interface AuthFail {
  ok: false;
  reason: "missing" | "malformed" | "not-found" | "expired" | "token-in-query";
}

/** The part of pg's Pool the validators use, so tests can pass a fake. */
export type Queryable = Pick<Pool, "query">;

/**
 * Validate a plaintext ck_* token and return the bound user_id.
 *
 * Best-effort updates `last_used_at` for visibility; never blocks the
 * response on it.
 */
export async function validateToken(
  pool: Queryable,
  rawToken: string | undefined | null,
): Promise<AuthResult | AuthFail> {
  if (!rawToken) return { ok: false, reason: "missing" };
  if (!TOKEN_RE.test(rawToken)) return { ok: false, reason: "malformed" };

  const { rows } = await pool.query<{ id: string; user_id: string; expires_at: string | null }>(
    `SELECT id, user_id, expires_at
       FROM agent_tokens
      WHERE token = $1
      LIMIT 1`,
    [rawToken],
  );

  if (rows.length === 0) return { ok: false, reason: "not-found" };
  const row = rows[0]!;

  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    return { ok: false, reason: "expired" };
  }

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
 * `?token=` is refused outright (reason "token-in-query"), whatever its value.
 */
export async function authenticateSse(
  pool: Queryable,
  url: URL,
  headers: { authorization?: string | string[] | undefined },
): Promise<AuthResult | AuthFail> {
  if (url.searchParams.has("token")) return { ok: false, reason: "token-in-query" };

  const ticket = url.searchParams.get("ticket");
  if (ticket) return validateTicket(pool, ticket);

  const header = Array.isArray(headers.authorization)
    ? headers.authorization[0]
    : headers.authorization;
  if (header && /^Bearer /i.test(header)) {
    return validateToken(pool, header.slice(7).trim());
  }
  return { ok: false, reason: "missing" };
}
