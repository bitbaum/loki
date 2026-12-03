// SSE ticket helpers for the bridge. Mirrors src/lib/sse-ticket.ts in the web
// app (a separate package, so a copy); scripts/test/sse-ticket.ts keeps the two
// prefixes and hashes identical.
import { createHash } from "node:crypto";

export const SSE_TICKET_PREFIX = "sst_";
export const TICKET_RE = /^sst_[a-f0-9]{64}$/;

export function hashTicket(ticket: string): string {
  return createHash("sha256").update(ticket).digest("hex");
}
