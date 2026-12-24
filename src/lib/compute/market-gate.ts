/**
 * Who may publish or ask: a person in their own session, on an open
 * marketplace, with a confirmed address, who agreed to today's rules. Ending,
 * declining and withdrawing never pass here: they always work.
 */
import type { NextResponse } from "next/server";
import { agreeToRules, marketStanding } from "@/db/queries/compute-listings";
import { jsonError } from "@/lib/api/route-helpers";
import { RULES_VERSION, type Side } from "./market";
import { marketplaceOpen } from "./marketplace-flags";

export const MARKET_CLOSED = "The marketplace is not open yet.";
export const EMAIL_FIRST =
  "Confirm your email address first: open the link in the mail Loki sent you, then try again.";

/** Null: go ahead, and the agreement is on record. */
export async function mayTakePart(
  userId: string,
  side: Side,
  agreeTo: string | undefined,
): Promise<NextResponse | null> {
  if (!marketplaceOpen()) return jsonError(MARKET_CLOSED, 403);
  const { emailConfirmed, agreed } = await marketStanding(userId);
  if (!emailConfirmed) return jsonError(EMAIL_FIRST, 403);
  if (agreed.includes(side)) return null;
  if (agreeTo !== RULES_VERSION)
    return jsonError("Read the marketplace rules and agree to them first.", 409, { rules: true });
  await agreeToRules(userId, side);
  return null;
}
