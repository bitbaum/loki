import { NextRequest, NextResponse } from "next/server";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { getApiUserId } from "@/lib/session";
import { listOpenRuns, mergeRunPayload } from "@/db/queries/orchestration-runs";
import { recordControlAuditEvent } from "@/db/queries/control-audit-events";
import { buildRunInTab, markGoOn, markPausedByOwner } from "@/lib/prd-build/owner-pause";

const Body = z.object({
  tab: z.string().trim().min(1).max(200),
  action: z.enum(["pause", "go-on"]),
});

/**
 * POST /api/control/prd-build — the owner pauses a PRD build in a tab, or
 * says go on (redesign PRD 0A.5, R5.3).
 *
 * This records it on the build's own run, which is what the watchdog reads:
 * a paused build is not resumed. Telling the session is the caller's second
 * step, through the route that steers a session; a control is a command to
 * Loki, carried to whichever machine holds the work.
 *
 * Only the person's own builds: the run is looked for among their open runs.
 */
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;

  const mine = (await listOpenRuns(0)).filter((run) => run.userId === userId);
  const run = buildRunInTab(mine, body.tab);
  if (!run) {
    return NextResponse.json({ error: "No PRD build is open in that tab." }, { status: 404 });
  }

  const now = Date.now();
  const mark = run.payload.prdBuild;
  const next = body.action === "pause" ? markPausedByOwner(mark, now) : markGoOn(mark);
  const saved = await mergeRunPayload(run.id, { prdBuild: next });
  if (!saved) return NextResponse.json({ error: "That build has just ended." }, { status: 409 });

  recordControlAuditEvent({
    userId,
    event: "prd_build",
    source: "api/control/prd-build",
    action: body.action === "pause" ? "paused" : "resumed",
    reason:
      body.action === "pause"
        ? `Paused the build of ${mark.item} (${mark.slug})`
        : `Said go on to the build of ${mark.item} (${mark.slug})`,
    meta: { tab: mark.tab, item: mark.item, runId: run.id },
  });
  return NextResponse.json({ ok: true, paused: body.action === "pause", item: mark.item });
}
