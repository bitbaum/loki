import { NextRequest, NextResponse } from "next/server";
import { askForListing } from "@/db/queries/compute-asks";
import { getUserById } from "@/db/queries/users";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { publicName } from "@/lib/compute/market";
import { mayTakePart } from "@/lib/compute/market-gate";
import { tellAsked } from "@/lib/compute/market-notify";
import { getPersonSessionUserId } from "@/lib/session";

const Body = z.object({
  hours: z.number().int(),
  note: z.string().trim().max(400).nullable(),
  /** The price on the person's screen; another one since then refuses. */
  seen: z.object({ unit: z.enum(["free", "hour", "day"]), rappen: z.number().int() }),
  agreeTo: z.string().max(40).optional(),
});

/** Ask the owner of a listed computer to use it for a while. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getPersonSessionUserId();
  if (!userId) return jsonError("Sign in to ask for this.", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const refused = await mayTakePart(userId, "guest", body.agreeTo);
  if (refused) return refused;
  const asked = await askForListing(userId, id, {
    hours: body.hours,
    note: body.note || null,
    seen: body.seen,
  });
  if (!asked.ok) return jsonError(asked.why, asked.status);
  const me = await getUserById(userId);
  await tellAsked(
    asked.ask,
    publicName({ name: me?.name ?? null, username: me?.username ?? null }),
  );
  return jsonOk();
}
