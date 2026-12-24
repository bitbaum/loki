import { NextRequest, NextResponse } from "next/server";
import {
  acceptPricedAsk,
  askedComputer,
  declineAsk,
  endAsk,
  startAsk,
  withdrawAsk,
  type AskRow,
} from "@/db/queries/compute-asks";
import { getOwnMachine } from "@/db/queries/machines";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { computerProblem } from "@/lib/compute/market";
import { MARKET_CLOSED } from "@/lib/compute/market-gate";
import { marketplaceOpen } from "@/lib/compute/marketplace-flags";
import { tellMoved } from "@/lib/compute/market-notify";
import { computerSharingOpen } from "@/lib/machines/shares";
import { getPersonSessionUserId } from "@/lib/session";

const Body = z.object({
  do: z.enum(["accept", "decline", "paid", "withdraw", "end"]),
  reason: z.string().trim().max(400).nullable().optional(),
});

/**
 * Answer a request, say that the payment arrived, take it back, or end the
 * access. Every move is one update that names the state it starts from, so a
 * second press finds nothing to do.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getPersonSessionUserId();
  if (!userId) return jsonError("Sign in to answer this.", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;

  // Nothing new starts while the marketplace is closed; everything can still stop.
  if (body.do === "accept" || body.do === "paid") {
    if (!(marketplaceOpen() && computerSharingOpen())) return jsonError(MARKET_CLOSED, 403);
    // Nobody pays for, or spends their time on, a computer that takes no work now.
    const computer = await askedComputer(userId, id);
    const problem =
      computer && computerProblem(await getOwnMachine(userId, computer), true, Date.now());
    if (problem) return jsonError(problem, 409);
  }

  let moved: AskRow | null;
  switch (body.do) {
    case "accept":
      moved = (await startAsk(userId, id, "free")) ?? (await acceptPricedAsk(userId, id));
      break;
    case "paid":
      moved = await startAsk(userId, id, "paid");
      break;
    case "decline":
      moved = await declineAsk(userId, id, body.reason || null);
      break;
    case "withdraw":
      moved = await withdrawAsk(userId, id);
      break;
    case "end":
      moved = await endAsk(userId, id);
  }
  if (!moved) return jsonError("That did not go through. Here is how the request stands now.", 409);
  await tellMoved(moved, body.do, userId);
  return jsonOk();
}
