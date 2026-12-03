// Mint a short-lived SSE ticket for the signed-in user so the browser can
// authenticate to the SSE bridge.
//
// EventSource cannot set headers, so the bridge accepts `?ticket=sst_…`. The
// ticket is NOT an agent token: it lasts ~5 minutes, works only on the bridge,
// and is stored hashed (lib/sse-ticket.ts). This route never returns or mints a
// ck_* token; the client calls it again on every (re)connect.
//
// Auth is the session cookie only (getSessionUserId), never a bearer token, so
// an agent token cannot be traded for anything here.

import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { mintSseTicket } from "@/db/queries/sse-tickets";

export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { ticket, expiresAt } = await mintSseTicket(userId);

  return NextResponse.json(
    { ticket, expiresAt: expiresAt.toISOString() },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate, private" } },
  );
}
