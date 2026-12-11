import { NextRequest, NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { isOperatorId } from "@/lib/auth/operator";
import { loadBusinessModel } from "@/lib/admin/business-model";
import { ledgerCsv, unitsCsv } from "@/lib/business/model";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/business-model?table=ledger|plans — the financial model's
 * two tables as CSV, for the owner (redesign PRD 9.2 point 4).
 *
 * Only the owner's account. Anyone else, signed in or not, gets the answer
 * of an address that does not exist (PRD 9.2 "Access"); so does the owner
 * when the inputs are not on this server, because there is nothing to send.
 */
export async function GET(req: NextRequest) {
  const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  const userId = await getApiUserId();
  if (!userId || !isOperatorId(userId)) return notFound();

  const loaded = loadBusinessModel();
  if (loaded.state !== "ready") return notFound();
  const table = req.nextUrl.searchParams.get("table") === "plans" ? "plans" : "ledger";
  const body = table === "plans" ? unitsCsv(loaded.model) : ledgerCsv(loaded.model);
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="loki-${table}-${loaded.model.asOf || "model"}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
