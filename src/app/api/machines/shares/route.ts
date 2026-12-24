import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { getOwnMachine } from "@/db/queries/machines";
import {
  createMachineShare,
  listSharesByOwner,
  listSharesWithGuest,
} from "@/db/queries/machine-shares";
import { DemoBlockedError } from "@/lib/demo-guard";
import { appUrl } from "@/lib/email";
import { NOT_YOUR_COMPUTER } from "@/lib/machines/command-target";
import { MACHINE_ID_RE } from "@/lib/machines/identity";
import {
  SHARES_PER_MACHINE,
  SHARE_MODES,
  SHARING_NOT_OPEN,
  computerSharingOpen,
  guestShare,
  machineSharePath,
  ownerShare,
  type GuestShare,
  type OwnerShare,
} from "@/lib/machines/shares";

export const dynamic = "force-dynamic";

export type SharesResponse = { mine: OwnerShare[]; withMe: GuestShare[] };

const Body = z.object({
  computer: z.string().regex(MACHINE_ID_RE),
  email: z.string().trim().email().max(254).nullable().optional(),
  mode: z.enum(SHARE_MODES).default("ask"),
});

/** Who this account shares its computers with, and what is shared with it. */
export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const [own, guest] = await Promise.all([listSharesByOwner(userId), listSharesWithGuest(userId)]);
  const now = Date.now();
  const body: SharesResponse = {
    mine: own.map((s) => ownerShare(s, now)).filter((s) => s !== null),
    withMe: guest.map((s) => guestShare(s, userId, now)).filter((s) => s !== null),
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}

/**
 * Invite one person to one of this account's own computers. A signed-in
 * person only: an agent's token must not let anyone in. Loki Cloud is nobody's
 * own computer and cannot be shared here.
 */
export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  if (!computerSharingOpen()) return jsonError(SHARING_NOT_OPEN, 403);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const machine = await getOwnMachine(userId, body.computer);
  if (!machine || machine.channel !== "local") return jsonError(NOT_YOUR_COMPUTER, 404);
  const now = Date.now();
  const live = (await listSharesByOwner(userId)).filter(
    (s) => s.machineId === body.computer && ownerShare(s, now) !== null,
  );
  if (live.length >= SHARES_PER_MACHINE)
    return jsonError(
      "This computer is shared with as many people as it can be. End one first.",
      409,
    );
  try {
    const { token } = await createMachineShare({
      ownerUserId: userId,
      machineId: body.computer,
      email: body.email ?? null,
      mode: body.mode,
    });
    return jsonOk({ link: `${appUrl()}${machineSharePath(token)}` });
  } catch (error) {
    if (error instanceof DemoBlockedError) return jsonError(error.message, 403);
    throw error;
  }
}
