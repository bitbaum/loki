/**
 * SSE tickets: the only credential a browser ever puts in an EventSource URL.
 *
 * EventSource cannot set a header, so the browser used to open the bridge with
 * `?token=ck_…`, a never-expiring agent token with full API power, in the URL
 * (proxy logs, history, referrers). A ticket replaces it:
 *
 * - minted by /api/event-stream-token from the signed-in session cookie;
 * - lives SSE_TICKET_TTL_SECONDS, then is useless; the client mints a fresh one
 *   on every (re)connect;
 * - stored only as a SHA-256 (sse_tickets.ticket_hash), like token_sessions;
 * - prefixed `sst_`, never `ck_`, and checked only by the bridge. Every other
 *   bearer path (agent tokens, MCP, the runner) refuses the prefix on sight.
 *
 * The bridge (bridge/src/ticket.ts) keeps its own copy of the prefix and hash
 * because it is a separate package; scripts/test/sse-ticket.ts keeps them equal.
 */
import { createHash, randomBytes } from "crypto";

export const SSE_TICKET_PREFIX = "sst_";
export const SSE_TICKET_TTL_SECONDS = 5 * 60;

export function isSseTicket(value: string): boolean {
  return value.startsWith(SSE_TICKET_PREFIX);
}

export function generateSseTicket(): string {
  return SSE_TICKET_PREFIX + randomBytes(32).toString("hex");
}

export function hashSseTicket(ticket: string): string {
  return createHash("sha256").update(ticket).digest("hex");
}
