import { NextRequest, NextResponse } from "next/server";
import { createListing } from "@/db/queries/compute-listings";
import { getOwnMachine } from "@/db/queries/machines";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { LISTINGS_PER_PERSON, machineFacts, readListing } from "@/lib/compute/market";
import { NOT_YOUR_COMPUTER } from "@/lib/machines/command-target";
import { getPersonSessionUserId } from "@/lib/session";
import { ListingBody } from "./body";

const Body = ListingBody.extend({ computer: z.string().min(1).max(100) });

/** Offer one of this account's own computers. It starts as a draft only its owner sees. */
export async function POST(req: NextRequest) {
  const userId = await getPersonSessionUserId();
  if (!userId) return jsonError("Sign in to offer a computer.", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const read = readListing(body);
  if (!read.ok) return jsonError(read.why, 400);
  const machine = await getOwnMachine(userId, body.computer);
  if (!machine || machine.channel !== "local") return jsonError(NOT_YOUR_COMPUTER, 404);
  const made = await createListing(userId, machine.machineId, read.value, {
    facts: machineFacts(machine.info),
    reportedAt: machine.lastSeenAt,
  });
  if ("problem" in made)
    return jsonError(
      made.problem === "twice"
        ? "This computer already has a listing. Edit that one."
        : `You can have ${LISTINGS_PER_PERSON} listings. Delete one first.`,
      409,
    );
  return jsonOk({ id: made.id });
}
