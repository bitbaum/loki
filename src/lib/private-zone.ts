import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { PRIVATE_ZONE_COOKIE, LEGACY_PRIVATE_ZONE_COOKIE } from "@/config/brand-storage";
import { PRIVATE_ZONE_TTL_MS, verifyPrivateZoneCookieValue } from "@/lib/private-zone-token";
import { effectivePinHash } from "@/lib/private-zone-pin";

export { PRIVATE_ZONE_COOKIE } from "@/config/brand-storage";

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

/**
 * No PIN, no way in (Skif SRM-8, 2026-12-06). A PIN-gated action for an
 * account that has never chosen a PIN answers 403 `pin-setup-required`; only
 * POST /api/auth/pin/setup works without one, and setting it opens the zone.
 * Until then a session alone (a stolen cookie, a token-opened browser) read
 * and changed people, money, memory and the approval queue. The 2026-10-15
 * dead end ("Enter your PIN" for a PIN never chosen) does not come back: the
 * gate offers to SET one, in place.
 */
export const PIN_SETUP_REQUIRED_CODE = "pin-setup-required";
export const PIN_SETUP_REQUIRED_MESSAGE = "Set a PIN first: the private zone opens with it.";

export function pinSetupRequiredResponse(): NextResponse {
  return NextResponse.json(
    { error: PIN_SETUP_REQUIRED_MESSAGE, code: PIN_SETUP_REQUIRED_CODE },
    { status: 403 },
  );
}

export async function isPrivateZoneUnlocked(userId: string): Promise<boolean> {
  // No PIN configured → nothing can unlock it: set one first.
  if (!(await isPrivateZoneConfigured(userId))) return false;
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
 * private data right now?" — true while no PIN is set (setup required) or
 * the gate is still locked. One DB hit per request thanks to React's cache().
 */
export async function isPrivateZoneLocked(userId: string): Promise<boolean> {
  return !(await isPrivateZoneUnlocked(userId));
}

/**
 * API routes for people / money / habits / events.
 * Returns a 403 NextResponse when PIN is required but missing/invalid.
 */
export async function guardPrivateZoneApi(userId: string): Promise<NextResponse | null> {
  if (!(await isPrivateZoneConfigured(userId))) return pinSetupRequiredResponse();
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
