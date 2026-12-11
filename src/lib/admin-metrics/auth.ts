import { timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";

/**
 * The door of the owner's metrics export (redesign PRD 9.2): the
 * `ADMIN_METRICS_TOKEN` as a bearer, held server-side by the admin that reads
 * every product, compared in constant time.
 *
 * It answers 404 to everything else, the same as a path that does not exist:
 * without the token, with a wrong one, and while the token is not set. Nobody
 * who is not the owner's admin learns that the address is there (9.2: "a
 * non-owner gets 404 … on the metrics endpoint without a token"). Returns the
 * refusal to send, or null to proceed (the cron-auth shape).
 */
export function requireAdminMetricsAuth(req: NextRequest): NextResponse | null {
  const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  const expected = process.env.ADMIN_METRICS_TOKEN?.trim();
  if (!expected) return notFound();
  const header = req.headers.get("authorization") ?? "";
  const supplied = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return notFound();
  return null;
}
