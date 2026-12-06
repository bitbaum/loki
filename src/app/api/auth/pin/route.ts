import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyPassword } from "@/lib/password";
import {
  createPrivateZoneCookieValue,
  getEffectivePinHash,
  getPrivateZoneBlock,
  isPrivateZoneConfigured,
  isPrivateZoneUnlocked,
  privateZoneClosedResponse,
  PRIVATE_ZONE_COOKIE,
  privateZoneCookieOptions,
} from "@/lib/private-zone";
import { LEGACY_PRIVATE_ZONE_COOKIE } from "@/config/brand-storage";
import { getPersonSessionUserId } from "@/lib/session";
import { getClientIp } from "@/lib/rate-limit";
import { allowPinAttempt } from "@/lib/pin-attempts";
import { handlePinVerify } from "@/lib/pin-handlers";
import { recordShellAudit } from "@/db/queries/shell-audit-events";

/**
 * Every PIN route answers a PERSON's session only (getPersonSessionUserId):
 * /api/auth/* is outside the proxy, so the token-session write mark is never
 * set here, and getSessionUserId would count a `ck_` token session as the
 * person (Skif DLE-24 B1). The demo account is answered "closed".
 */

/** GET /api/auth/pin — private-zone status for the current session. */
export async function GET() {
  const userId = await getPersonSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const closed = await getPrivateZoneBlock(userId);
  if (closed) return NextResponse.json({ configured: false, unlocked: false, closed });

  const configured = await isPrivateZoneConfigured(userId);
  const unlocked = configured ? await isPrivateZoneUnlocked(userId) : true;

  return NextResponse.json({ configured, unlocked });
}

/** POST /api/auth/pin — verify PIN and set httpOnly unlock cookie. */
export async function POST(req: NextRequest) {
  const userId = await getPersonSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const closed = await getPrivateZoneBlock(userId);
  if (closed) return privateZoneClosedResponse(closed);

  // Checking the PIN counts as an attempt, per account, shared with every
  // other place a PIN is checked (lib/pin-attempts.ts).
  const body: unknown = await req.json().catch(() => undefined);
  const result = await handlePinVerify({
    userId,
    body,
    origin: { ip: getClientIp(req), userAgent: req.headers.get("user-agent") },
    deps: {
      getHash: getEffectivePinHash,
      verify: verifyPassword,
      allow: allowPinAttempt,
      audit: recordShellAudit,
    },
  });
  if (!result.verified) return NextResponse.json(result.json, { status: result.status });

  const value = createPrivateZoneCookieValue(userId);
  const jar = await cookies();
  jar.set(PRIVATE_ZONE_COOKIE, value, privateZoneCookieOptions());

  return NextResponse.json({ ok: true });
}

/** DELETE /api/auth/pin — lock private zone (clear unlock cookie). */
export async function DELETE() {
  const userId = await getPersonSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const jar = await cookies();
  jar.delete(PRIVATE_ZONE_COOKIE);
  jar.delete(LEGACY_PRIVATE_ZONE_COOKIE);

  return NextResponse.json({ ok: true });
}
