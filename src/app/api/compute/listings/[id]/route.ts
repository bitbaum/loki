import { NextRequest, NextResponse } from "next/server";
import {
  deleteListing,
  editListing,
  getOwnListing,
  pauseListing,
  publishListing,
} from "@/db/queries/compute-listings";
import { getOwnMachine } from "@/db/queries/machines";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import {
  computerProblem,
  listingProblem,
  machineFacts,
  priceUnitOf,
  readListing,
} from "@/lib/compute/market";
import { mayTakePart } from "@/lib/compute/market-gate";
import { computerSharingOpen } from "@/lib/machines/shares";
import { getPersonSessionUserId } from "@/lib/session";
import { ListingBody } from "../body";

type Params = { params: Promise<{ id: string }> };

const Body = z.discriminatedUnion("do", [
  ListingBody.extend({ do: z.literal("edit") }),
  z.object({ do: z.literal("publish"), agreeTo: z.string().max(40).optional() }),
  z.object({ do: z.literal("pause") }),
]);

const GONE = "That listing is not there any more.";

async function publish(userId: string, id: string, agreeTo: string | undefined) {
  const listing = await getOwnListing(userId, id);
  if (!listing) return jsonError(GONE, 404);
  const machine = await getOwnMachine(userId, listing.machineId);
  const problem =
    listingProblem({
      goodFor: listing.goodFor,
      price: { unit: priceUnitOf(listing.priceUnit), rappen: listing.priceRappen },
      payUrl: listing.payUrl,
      blocked: listing.blockedAt !== null,
    }) ?? computerProblem(machine, computerSharingOpen(), Date.now());
  // Asked first, so nobody agrees to rules for a listing that cannot go live.
  if (problem || !machine) return jsonError(problem ?? GONE, 409);
  const refused = await mayTakePart(userId, "owner", agreeTo);
  if (refused) return refused;
  const live = await publishListing(userId, id, {
    facts: machineFacts(machine.info),
    reportedAt: machine.lastSeenAt,
  });
  return live ? jsonOk() : jsonError(GONE, 404);
}

/** Edit, publish or pause one of this account's own listings. */
export async function PATCH(req: NextRequest, { params }: Params) {
  const userId = await getPersonSessionUserId();
  if (!userId) return jsonError("Sign in to change this.", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  if (body.do === "publish") return publish(userId, id, body.agreeTo);
  if (body.do === "pause")
    return (await pauseListing(userId, id)) ? jsonOk() : jsonError(GONE, 404);
  const read = readListing(body);
  if (!read.ok) return jsonError(read.why, 400);
  const listing = await getOwnListing(userId, id);
  if (!listing) return jsonError(GONE, 404);
  // What is public stays complete: a live listing cannot lose its way to pay.
  const problem =
    listing.state === "live" ? listingProblem({ ...read.value, blocked: false }) : null;
  if (problem) return jsonError(problem, 400);
  return (await editListing(userId, id, read.value)) ? jsonOk() : jsonError(GONE, 404);
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const userId = await getPersonSessionUserId();
  if (!userId) return jsonError("Sign in to change this.", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const done = await deleteListing(userId, id);
  if (done === "in-use")
    return jsonError("Someone uses this computer or is about to pay. End that first.", 409);
  return done === "deleted" ? jsonOk() : jsonError(GONE, 404);
}
