import { NextRequest, NextResponse } from "next/server";
import { getBearerUserId } from "@/lib/runner-auth";
import { jsonError, readJsonBody, z } from "@/lib/api/route-helpers";
import { claimGuestJob, closeStaleGuestJobs, noteGuestSeal } from "@/db/queries/guest-jobs";
import { SEAL_REASONS, type RunnerAnswer } from "@/lib/guest-work/contract";
import { tellGuestFinished } from "@/lib/guest-work/tell";
import { NOT_YOUR_COMPUTER } from "@/lib/machines/command-target";
import { MACHINE_ID_RE } from "@/lib/machines/identity";
import { computerSharingOpen } from "@/lib/machines/shares";

const Body = z.object({
  computer: z.string().regex(MACHINE_ID_RE),
  seal: z
    .object({
      ready: z.boolean(),
      check: z.number(),
      why: z.enum(SEAL_REASONS).optional(),
      failed: z.array(z.string().max(60)).max(40).optional(),
      tool: z.enum(["podman", "docker"]).optional(),
      packages: z.boolean().optional(),
      passed: z.number().int().min(0).max(1000).optional(),
      at: z.string().datetime(),
    })
    .nullable(),
  idle: z.boolean(),
  free: z.boolean(),
});

/** How soon the computer asks again: seldom while there is nothing to ask for. */
const NEXT_MS = { closed: 10 * 60_000, off: 60_000, on: 5_000 };

/**
 * A computer asks for a guest's job, with the token of the account it belongs
 * to and for its own id only. It is handed one only after it proved its seal
 * for the newest check, while the share is active and the owner's rule for
 * that person allows it now.
 */
export async function POST(req: NextRequest) {
  const userId = await getBearerUserId(req);
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const answer = (a: RunnerAnswer) => NextResponse.json(a);
  if (!computerSharingOpen()) return answer({ check: null, nextMs: NEXT_MS.closed, job: null });
  const machine = await noteGuestSeal(userId, body.computer, body.seal);
  if (!machine) return jsonError(NOT_YOUR_COMPUTER, 404);
  const check = machine.guestsOnAt?.getTime() ?? null;
  if (check === null) return answer({ check, nextMs: NEXT_MS.off, job: null });
  for (const lost of await closeStaleGuestJobs(userId, body.computer))
    await tellGuestFinished(lost);
  const sealed = body.seal?.ready === true && body.seal.check === check;
  const job = sealed && body.free ? await claimGuestJob(userId, body.computer, body.idle) : null;
  return answer({ check, nextMs: NEXT_MS.on, job });
}
