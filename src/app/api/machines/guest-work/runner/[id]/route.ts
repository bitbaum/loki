import { NextRequest, NextResponse } from "next/server";
import { getBearerUserId } from "@/lib/runner-auth";
import { jsonError, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { reportGuestJob } from "@/db/queries/guest-jobs";
import { GUEST_JOB_REASONS, GUEST_LIMITS } from "@/lib/guest-work/contract";
import { tellGuestFinished } from "@/lib/guest-work/tell";
import { MACHINE_ID_RE } from "@/lib/machines/identity";

type Params = { params: Promise<{ id: string }> };

const Body = z.object({
  computer: z.string().regex(MACHINE_ID_RE),
  lease: z.string().uuid(),
  from: z.number().int().min(0),
  // Postgres takes no NUL in text, and a program may print one.
  text: z
    .string()
    .max(GUEST_LIMITS.reportChars)
    .transform((t) => t.replaceAll("\0", "\uFFFD")),
  end: z
    .object({
      state: z.enum(["done", "failed", "stopped"]),
      exitCode: z.number().int().nullable(),
      reason: z.enum(GUEST_JOB_REASONS),
    })
    .optional(),
});

/** The computer that holds a job says how it goes, and hears whether to stop. */
export async function POST(req: NextRequest, { params }: Params) {
  const userId = await getBearerUserId(req);
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const said = await reportGuestJob(userId, id, body);
  if (!said) return jsonError("This computer does not hold that job.", 410);
  if (said.finished) await tellGuestFinished(said.finished);
  return NextResponse.json(said.answer);
}
