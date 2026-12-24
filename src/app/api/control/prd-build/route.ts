import { NextRequest, NextResponse } from "next/server";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { getApiUserId } from "@/lib/session";
import { listOpenRuns, mergeRunPayload } from "@/db/queries/orchestration-runs";
import { recordControlAuditEvent } from "@/db/queries/control-audit-events";
import { emitRunEvent } from "@/db/queries/run-events";
import {
  buildRunInTab,
  buildRunsOfPrd,
  markGoOn,
  markPausedByOwner,
} from "@/lib/prd-build/owner-pause";

const Body = z.object({
  action: z.enum(["pause", "go-on"]),
  /** One session's build. */
  tab: z.string().trim().min(1).max(200).optional(),
  /** Or every open build of one PRD in one project: "Pause the whole build". */
  slug: z.string().trim().min(1).max(120).optional(),
  project: z.string().trim().min(1).max(200).optional(),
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
  const one = body.tab ? buildRunInTab(mine, body.tab) : null;
  const runs = body.tab
    ? one
      ? [one]
      : []
    : body.slug && body.project
      ? buildRunsOfPrd(mine, body.slug, body.project)
      : [];
  if (!runs.length) {
    return NextResponse.json(
      { error: body.tab ? "No PRD build is open in that tab." : "No build of this PRD is open." },
      { status: 404 },
    );
  }

  const pause = body.action === "pause";
  const now = Date.now();
  // Only the ones this changes: "go on" is not sent to a session that never stopped.
  const changing = body.tab
    ? runs
    : runs.filter((run) => Boolean(run.payload.prdBuild.pausedByOwnerAt) !== pause);
  const tabs: string[] = [];
  for (const run of changing) {
    const mark = run.payload.prdBuild;
    const next = pause ? markPausedByOwner(mark, now) : markGoOn(mark);
    if (!(await mergeRunPayload(run.id, { prdBuild: next }))) continue;
    tabs.push(mark.tab);
    // Activity lists it beside what the watchdog did with the same build.
    void emitRunEvent(run.id, userId, "watchdog", {
      action: pause ? "owner-paused" : "owner-go-on",
      text: pause
        ? `${mark.item}: paused by you. It waits until you say go on.`
        : `${mark.item}: you said go on.`,
    });
    recordControlAuditEvent({
      userId,
      event: "prd_build",
      source: "api/control/prd-build",
      action: pause ? "paused" : "resumed",
      reason: pause
        ? `Paused the build of ${mark.item} (${mark.slug})`
        : `Said go on to the build of ${mark.item} (${mark.slug})`,
      meta: { tab: mark.tab, item: mark.item, runId: run.id },
    });
  }
  if (changing.length && !tabs.length)
    return NextResponse.json({ error: "That build has just ended." }, { status: 409 });
  return NextResponse.json({
    ok: true,
    paused: pause,
    item: runs[0]!.payload.prdBuild.item,
    /** The sessions to tell. */
    tabs,
  });
}
