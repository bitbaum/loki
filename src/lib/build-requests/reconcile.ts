import {
  listBuildingRequests,
  listProjectRunsSince,
  settleBuildRequest,
} from "@/db/queries/build-requests";
import type { BuildRequest } from "@/db/schema/build-requests";
import { judgeBuild } from "@/lib/build-requests/judge";
import { tellBuildRequest } from "@/lib/build-requests/tell";

/**
 * Give a building request its verdict, if its runs have one.
 *
 * Why here and not in a run-end hook: a run is closed in half a dozen places
 * (pushed handoff, agent exit, undelivered, superseded, the reaper), and none
 * of them knows build requests exist. The verdict is a pure function of the
 * runs' own records (judgeBuild), so it is read where the answer is wanted —
 * the visitor's page, the operator's /approvals — and swept hourly right after
 * the run reaper (api/crons/reap-stale-runs), so a visitor who never comes
 * back is still told by email. Racing readers are safe: the move only
 * succeeds from `building`, so one of them settles it and mails once.
 *
 * Returns the row as it now stands. Never throws: a request page must still
 * open when the runs cannot be read.
 */
export async function reconcileBuildRequest(
  row: BuildRequest,
  now: Date = new Date(),
): Promise<BuildRequest> {
  if (row.status !== "building") return row;
  try {
    const runs =
      row.projectId && row.decidedAt
        ? await listProjectRunsSince(row.projectId, row.decidedAt)
        : [];
    const verdict = judgeBuild({ decidedAt: row.decidedAt, runs, now });
    if (!verdict) return row;
    const settled = await settleBuildRequest(row.id, verdict.to, verdict.note);
    if (!settled) return row; // another reader got there first
    void tellBuildRequest(settled);
    return settled;
  } catch {
    return row;
  }
}

/** The hourly sweep: every building request, judged. Returns how many settled. */
export async function reconcileBuildingRequests(now: Date = new Date()): Promise<number> {
  const building = await listBuildingRequests();
  let settled = 0;
  for (const row of building) {
    if ((await reconcileBuildRequest(row, now)).status !== "building") settled++;
  }
  return settled;
}
