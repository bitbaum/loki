import { type NextRequest, NextResponse } from "next/server";
import { requireAdminMetricsAuth } from "@/lib/admin-metrics/auth";
import { loadAdminMetrics } from "@/lib/admin-metrics/load";

export const dynamic = "force-dynamic";

const DAY = 24 * 3_600_000;

/**
 * GET /api/admin/metrics?from=<ISO>&to=<ISO> — Loki's numbers for the owner's
 * unified admin, in the shape every product exports (schema
 * `bitbaum.admin-metrics/v1`; redesign PRD 9.2).
 *
 * Auth: the `ADMIN_METRICS_TOKEN` as a bearer, held server-side by that
 * admin. Without it, with a wrong one, or while it is not set, the answer is
 * 404, the same as an address that does not exist.
 *
 * The period is the last 30 days unless `from` and `to` say otherwise (at
 * most a year). A figure Loki does not record is null, never zero. Read-only.
 */
export async function GET(req: NextRequest) {
  const refusal = requireAdminMetricsAuth(req);
  if (refusal) return refusal;

  const now = new Date();
  const params = req.nextUrl.searchParams;
  const read = (name: string, fallback: Date): Date | null => {
    const raw = params.get(name);
    if (!raw) return fallback;
    const at = Date.parse(raw);
    return Number.isFinite(at) ? new Date(at) : null;
  };
  const to = read("to", now);
  const from = read("from", new Date((to ?? now).getTime() - 30 * DAY));
  if (!from || !to || from >= to || to.getTime() - from.getTime() > 366 * DAY) {
    return NextResponse.json(
      { error: "from and to must be dates, from before to, at most a year apart" },
      { status: 400 },
    );
  }
  return NextResponse.json(await loadAdminMetrics({ from, to, now }), {
    headers: { "Cache-Control": "no-store" },
  });
}
