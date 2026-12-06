/**
 * GET /api/control/session-index — every agent session of this account, on
 * every machine: live PTYs on the cloud builder and on a computer, lanes that
 * ended and can be resumed, and CLI sessions the person started themselves.
 * Browser session or `ck_` token.
 *
 * `?machine=cloud|local`, `?provider=claude`, `?state=working`, `?project=`,
 * `?live=1`; `?limit=` (default 50, at most 200) and `?cursor=` page through
 * all of it — there is no cap on how many sessions can be read.
 *
 * Each row says what the session is (title, model, provider and whether that
 * provider is signed in), where (machine, folder, tab), and how it is doing:
 * `state`, `waitingReason`, `lastOutputAt`, `children` (processes it still
 * runs), `heavyLockSince`, `heavyLockWaitSince` (waiting its turn for the
 * builder's heavy-step lock) and `keptOpen` (why Loki did not close it when it
 * meant to). A plain shell is never a row.
 */
import { NextRequest, NextResponse } from "next/server";
import { getApiActor } from "@/lib/session";
import { loadSessionIndex } from "@/lib/session-index-load";
import { filterSessionIndex, pageSessionIndex } from "@/lib/session-index";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const actor = await getApiActor();
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const q = new URL(req.url).searchParams;
  try {
    const rows = filterSessionIndex(await loadSessionIndex(actor.userId), {
      machine: q.get("machine"),
      provider: q.get("provider"),
      state: q.get("state"),
      project: q.get("project"),
      live: q.get("live") === "1" || q.get("live") === "true",
    });
    const page = pageSessionIndex(rows, q.get("cursor"), Number(q.get("limit")) || undefined);
    return NextResponse.json(page, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[control/session-index] failed:", (err as Error).message);
    return NextResponse.json({ error: "session index failed" }, { status: 500 });
  }
}
