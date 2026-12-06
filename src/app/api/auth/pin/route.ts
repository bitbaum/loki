import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { verifyPassword } from "@/lib/password";
import {
  createPrivateZoneCookieValue,
  getEffectivePinHash,
  isPrivateZoneConfigured,
  isPrivateZoneUnlocked,
  PRIVATE_ZONE_COOKIE,
  privateZoneCookieOptions,
} from "@/lib/private-zone";
import { LEGACY_PRIVATE_ZONE_COOKIE } from "@/config/brand-storage";
import { getSessionUserId } from "@/lib/session";
import { getClientIp } from "@/lib/rate-limit";
import { allowPinAttempt } from "@/lib/pin-attempts";
import { handlePinVerify } from "@/lib/pin-handlers";
import { recordShellAudit } from "@/db/queries/shell-audit-events";

/** GET /api/auth/pin — private-zone status for the current session. */
export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const configured = await isPrivateZoneConfigured(userId);
  // No PIN: not unlocked, and `configured: false` tells the screen to offer
  // setting one (lib/private-zone.ts, Skif SRM-8).
  const unlocked = configured ? await isPrivateZoneUnlocked(userId) : false;

  return NextResponse.json({ configured, unlocked });
}

/** POST /api/auth/pin — verify PIN and set httpOnly unlock cookie. */
export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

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
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const jar = await cookies();
  jar.delete(PRIVATE_ZONE_COOKIE);
  jar.delete(LEGACY_PRIVATE_ZONE_COOKIE);

  return NextResponse.json({ ok: true });
}
