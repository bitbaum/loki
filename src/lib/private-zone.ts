import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { PRIVATE_ZONE_COOKIE, LEGACY_PRIVATE_ZONE_COOKIE } from "@/config/brand-storage";
import { PRIVATE_ZONE_TTL_MS, verifyPrivateZoneCookieValue } from "@/lib/private-zone-token";
import { effectivePinHash } from "@/lib/private-zone-pin";
import {
  PRIVATE_ZONE_CLOSED_CODE,
  PRIVATE_ZONE_CLOSED_MESSAGE,
  privateZoneBlockFor,
  type PrivateZoneBlock,
} from "@/lib/private-zone-block";
import { resolveSessionCaller } from "@/lib/session";
import { isDemoUserId } from "@/lib/demo-guard";

export { PRIVATE_ZONE_COOKIE } from "@/config/brand-storage";
export {
  PRIVATE_ZONE_CLOSED_CODE,
  PRIVATE_ZONE_CLOSED_MESSAGE,
  type PrivateZoneBlock,
} from "@/lib/private-zone-block";

// The cookie format lives in `private-zone-token.ts` — request-free, so the prod
// smoke and UI dogfood can mint the same value instead of skipping the private
// half of the app. Re-exported here so callers keep one import site.
export {
  PRIVATE_ZONE_TTL_MS,
  createPrivateZoneCookieValue,
  verifyPrivateZoneCookieValue,
} from "@/lib/private-zone-token";

/**
 * Resolve the effective PIN hash for a user.
 *
 * Per-user hashes live on `users.private_zone_pin_hash` and are the canonical
 * source. The legacy `PRIVATE_ZONE_PIN_HASH` env var is the FOUNDER's PIN —
 * honoured for the default (owner) account only, while it has no PIN of its
 * own, so the env-managed PIN keeps working until they set one in-app.
 *
 * It used to apply to every account without a PIN. Found on the live site
 * (2026-10-15): a brand-new account's approvals, commitments and people were
 * locked behind a PIN it had never chosen ("Enter your PIN … there is no
 * automatic reset") — a dead end for the newcomer, and the founder's PIN
 * opened every such account's private zone. A person with no PIN has no gate.
 *
 * `cache()` dedupes the DB lookup within a single request — important when
 * many components on Today / System all call into the gate helpers.
 */
export const getEffectivePinHash = cache(async (userId: string): Promise<string | null> => {
  const rows = await db
    .select({ id: users.id, hash: users.privateZonePinHash })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return effectivePinHash(rows[0] ?? null, process.env.PRIVATE_ZONE_PIN_HASH);
});

export async function isPrivateZoneConfigured(userId: string): Promise<boolean> {
  return Boolean(await getEffectivePinHash(userId));
}

/** Is THIS request's session opened with an agent's token? Outside a request
 *  (a server-run continuation) there is no session to be one: false. */
const currentSessionViaToken = cache(async (): Promise<boolean> => {
  try {
    return (await resolveSessionCaller())?.viaToken === true;
  } catch {
    return false;
  }
});

/**
 * Who can never open the private zone, PIN or no PIN (Skif DLE-24 B1/S4): a
 * session opened with an agent's token, and the public demo account. Everyone
 * else, a person signed in as themselves, is open while no PIN is set and
 * asked for it once one is (lib/private-zone-block.ts).
 */
export async function getPrivateZoneBlock(userId: string): Promise<PrivateZoneBlock> {
  return privateZoneBlockFor({
    isDemo: await isDemoUserId(userId),
    viaToken: await currentSessionViaToken(),
  });
}

export async function isPrivateZoneUnlocked(userId: string): Promise<boolean> {
  if (await getPrivateZoneBlock(userId)) return false;
  // No PIN configured → no gate, always "unlocked".
  if (!(await isPrivateZoneConfigured(userId))) return true;
  // Outside a request (a server-run kickoff continuing after its response)
  // there is no cookie jar to read, and "no proof of unlock" is locked — the
  // same answer as a missing cookie, never an exception that fails the caller.
  let jar: Awaited<ReturnType<typeof cookies>>;
  try {
    jar = await cookies();
  } catch {
    return false;
  }
  const token = jar.get(PRIVATE_ZONE_COOKIE)?.value ?? jar.get(LEGACY_PRIVATE_ZONE_COOKIE)?.value;
  if (!token) return false;
  return verifyPrivateZoneCookieValue(token, userId);
}

/**
 * Single-call helper for components that just need to know "should I hide
 * private data right now?" — returns true when the PIN is set AND the gate
 * is still locked. One DB hit per request thanks to React's cache().
 */
export async function isPrivateZoneLocked(userId: string): Promise<boolean> {
  if (await getPrivateZoneBlock(userId)) return true;
  if (!(await isPrivateZoneConfigured(userId))) return false;
  return !(await isPrivateZoneUnlocked(userId));
}

/**
 * API routes for people / money / habits / events.
 * Returns a 403 NextResponse when PIN is required but missing/invalid.
 */
export async function guardPrivateZoneApi(userId: string): Promise<NextResponse | null> {
  const block = await getPrivateZoneBlock(userId);
  if (block) return privateZoneClosedResponse(block);
  if (!(await isPrivateZoneConfigured(userId))) return null;
  if (await isPrivateZoneUnlocked(userId)) return null;
  return NextResponse.json(
    { error: "Private zone locked — enter your PIN first.", code: "private_zone_locked" },
    { status: 403 },
  );
}

export function privateZoneCookieOptions() {
  const secure = process.env.NODE_ENV === "production";
  return {
    httpOnly: true as const,
    secure,
    sameSite: "lax" as const,
    path: "/",
    maxAge: Math.floor(PRIVATE_ZONE_TTL_MS / 1000),
  };
}

export function privateZoneClosedResponse(block: Exclude<PrivateZoneBlock, null>): NextResponse {
  return NextResponse.json(
    { error: PRIVATE_ZONE_CLOSED_MESSAGE[block], code: PRIVATE_ZONE_CLOSED_CODE },
    { status: 403 },
  );
}
