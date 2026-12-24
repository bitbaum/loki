import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { closeStaleGuestJobs, listGuestJobsOnMachine, setGuestsOn } from "@/db/queries/guest-jobs";
import { getOwnMachine } from "@/db/queries/machines";
import type { SealReport } from "@/lib/guest-work/contract";
import { tellGuestFinished } from "@/lib/guest-work/tell";
import { guestJobView, type GuestJobView } from "@/lib/guest-work/views";
import { NOT_YOUR_COMPUTER } from "@/lib/machines/command-target";
import { MACHINE_ID_RE, MACHINE_ONLINE_MS } from "@/lib/machines/identity";
import { SHARING_NOT_OPEN, computerSharingOpen } from "@/lib/machines/shares";
import { maskEmail } from "@/lib/project-invites";

export const dynamic = "force-dynamic";

export type GuestWorkResponse = {
  on: boolean;
  online: boolean;
  /** Null while the computer has not answered the newest question yet. */
  seal: SealReport | null;
  jobs: (GuestJobView & { who: string })[];
};

const Body = z.object({ computer: z.string().regex(MACHINE_ID_RE), on: z.boolean() });

/** Guest work on one of this account's own computers. */
export async function GET(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const computer = req.nextUrl.searchParams.get("computer") ?? "";
  const machine = MACHINE_ID_RE.test(computer) ? await getOwnMachine(userId, computer) : null;
  if (!machine || machine.channel !== "local") return jsonError(NOT_YOUR_COMPUTER, 404);
  for (const lost of await closeStaleGuestJobs(userId, computer)) await tellGuestFinished(lost);
  const jobs = await listGuestJobsOnMachine(userId, computer);
  const seal = machine.guestSeal ?? null;
  const body: GuestWorkResponse = {
    on: machine.guestsOnAt !== null,
    online: Date.now() - machine.lastSeenAt.getTime() <= MACHINE_ONLINE_MS,
    seal: seal && seal.check === machine.guestsOnAt?.getTime() ? seal : null,
    jobs: jobs.map((j) => ({
      ...guestJobView(j),
      who: j.guestName?.trim() || (j.guestEmail ? maskEmail(j.guestEmail) : "A guest"),
    })),
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}

/** Guests on or off here; on again asks for a new check. A person only. */
export async function PATCH(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  if (body.on && !computerSharingOpen()) return jsonError(SHARING_NOT_OPEN, 403);
  return (await setGuestsOn(userId, body.computer, body.on))
    ? jsonOk()
    : jsonError(NOT_YOUR_COMPUTER, 404);
}
