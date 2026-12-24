import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { createGuestJob, listGuestJobsOnShare } from "@/db/queries/guest-jobs";
import { DemoBlockedError } from "@/lib/demo-guard";
import { GUEST_LIMITS, isGuestRef, parseGuestRepo, repoAddress } from "@/lib/guest-work/contract";
import { tellOwnerWaiting } from "@/lib/guest-work/tell";
import { guestJobView, type GuestJobView } from "@/lib/guest-work/views";
import { SHARING_NOT_OPEN, computerSharingOpen } from "@/lib/machines/shares";
import { isValidUuid } from "@/lib/utils";

export const dynamic = "force-dynamic";

export type GuestJobsResponse = { jobs: GuestJobView[] };

const Body = z.object({
  share: z.string().uuid(),
  command: z
    .string()
    .trim()
    .min(1, "Write a command first.")
    .max(GUEST_LIMITS.commandChars)
    .refine((c) => !c.includes("\0"), "Write a command first."),
  repo: z.string().trim().max(300).nullable().optional(),
  ref: z.string().trim().max(200).nullable().optional(),
});

const WHY = {
  "not-shared": ["That is no longer shared.", 404],
  "not-ready": ["This computer does not take guest work right now.", 409],
  "too-many": ["You have five jobs open on this computer. Wait for one to end.", 429],
} as const;

/** The guest's own jobs on one computer shared with them. */
export async function GET(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const share = req.nextUrl.searchParams.get("share") ?? "";
  if (!isValidUuid(share)) return jsonError("Invalid id", 400);
  const jobs = await listGuestJobsOnShare(userId, share);
  const body: GuestJobsResponse = { jobs: jobs.map(guestJobView) };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}

/** Send a job. A signed-in person only: a token must not start work on
 *  somebody else's computer. */
export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  if (!computerSharingOpen()) return jsonError(SHARING_NOT_OPEN, 403);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const repo = body.repo ? parseGuestRepo(body.repo) : null;
  if (body.repo && !repo)
    return jsonError(
      "Use the https address of a public repository on GitHub, GitLab or Codeberg.",
      400,
    );
  const ref = repo ? body.ref || null : null;
  if (ref && !isGuestRef(ref)) return jsonError("That is not a branch or commit name.", 400);
  try {
    const made = await createGuestJob(userId, body.share, {
      command: body.command,
      repo: repo ? repoAddress(repo) : null,
      ref,
    });
    if (!made.ok) {
      const [words, status] = WHY[made.why];
      return jsonError(words, status);
    }
    if (made.job.state === "waiting") await tellOwnerWaiting(made.job.ownerUserId);
    return jsonOk({ job: guestJobView(made.job) });
  } catch (error) {
    if (error instanceof DemoBlockedError) return jsonError(error.message, 403);
    throw error;
  }
}
