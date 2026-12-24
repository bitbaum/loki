import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import {
  answerGuestJob,
  closeStaleGuestJobs,
  getGuestJobFor,
  stopGuestJob,
} from "@/db/queries/guest-jobs";
import { tellGuestFinished, tellOwnerWaiting } from "@/lib/guest-work/tell";
import { guestJobView, type GuestJobView } from "@/lib/guest-work/views";

type Params = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

export type GuestJobResponse = { job: GuestJobView; output: string };

const Body = z.object({ action: z.enum(["allow", "refuse", "stop"]) });

/** One answer for a job that is gone and one of somebody else. */
const GONE = "That job is no longer there.";

/** One job and its output: its guest, or the owner of the computer. */
export async function GET(_req: NextRequest, { params }: Params) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  let job = await getGuestJobFor(userId, id);
  if (job?.state === "running" && job.leaseUntil && job.leaseUntil.getTime() < Date.now()) {
    for (const lost of await closeStaleGuestJobs(job.ownerUserId, job.machineId))
      await tellGuestFinished(lost);
    job = await getGuestJobFor(userId, id);
  }
  if (!job) return jsonError(GONE, 404);
  const body: GuestJobResponse = { job: guestJobView(job), output: job.output };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}

/** The owner allows or refuses; either side stops. A signed-in person only. */
export async function PATCH(req: NextRequest, { params }: Params) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const job =
    body.action === "stop"
      ? await stopGuestJob(userId, id)
      : await answerGuestJob(userId, id, body.action === "allow");
  if (!job) return jsonError(GONE, 404);
  await tellOwnerWaiting(job.ownerUserId);
  if (job.finishedAt && userId === job.ownerUserId) await tellGuestFinished(job);
  return jsonOk({ job: guestJobView(job) });
}
