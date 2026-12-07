import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { recordShellAudit } from "@/db/queries/shell-audit-events";
import { hashPassword, verifyPassword } from "@/lib/password";
import { allowPinAttempt } from "@/lib/pin-attempts";
import { handlePinDisable, handlePinSetup, type PinSaveDeps } from "@/lib/pin-handlers";
import {
  getEffectivePinHash,
  getPrivateZoneBlock,
  privateZoneClosedResponse,
} from "@/lib/private-zone";
import { getClientIp } from "@/lib/rate-limit";
import { getPersonSessionUserId } from "@/lib/session";

async function saveHash(userId: string, hash: string | null): Promise<void> {
  await db
    .update(users)
    .set({ privateZonePinHash: hash, privateZonePinSetAt: hash ? new Date() : null })
    .where(eq(users.id, userId));
}

const deps: PinSaveDeps = {
  // The PIN in effect, not only the account's own column: the owner account's
  // PIN may come from the environment (lib/private-zone.ts), and that one
  // counts as set too, so it is asked for before a PIN is set or switched off.
  getHash: getEffectivePinHash,
  verify: verifyPassword,
  allow: allowPinAttempt,
  audit: recordShellAudit,
  hash: hashPassword,
  save: saveHash,
};

const origin = (req: NextRequest) => ({
  ip: getClientIp(req),
  userAgent: req.headers.get("user-agent"),
});

/**
 * Both handlers answer a PERSON's session only, never a session opened with an
 * agent's token (the proxy does not run on /api/auth/*, so its token-write
 * mark is absent here), and refuse the public demo account: its PIN would be
 * anyone's to set (Skif DLE-24 B1).
 *
 * POST /api/auth/pin/setup — set the private-zone PIN for the current user.
 *
 * Body shape:
 *   { newPin: string, currentPin?: string }
 *
 * Rules (lib/pin-handlers.ts):
 *   - A new PIN is PIN_MIN_LENGTH to PIN_MAX_DIGITS digits.
 *   - When no PIN is in effect yet, `currentPin` is not required.
 *   - When a PIN is already set, `currentPin` must match before the new one
 *     takes effect (prevents a session-hijacked actor from replacing the PIN
 *     without knowing the original). Checking it counts as a PIN attempt
 *     (lib/pin-attempts.ts).
 */
export async function POST(req: NextRequest) {
  const userId = await getPersonSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const closed = await getPrivateZoneBlock(userId);
  if (closed) return privateZoneClosedResponse(closed);
  const body: unknown = await req.json().catch(() => undefined);
  const result = await handlePinSetup({ userId, body, origin: origin(req), deps });
  return NextResponse.json(result.json, { status: result.status });
}

/**
 * DELETE /api/auth/pin/setup — disable the PIN entirely.
 *
 * Body shape: { currentPin: string }
 *
 * Requires the current PIN — disabling is destructive (private data becomes
 * unprotected) and should never happen from session hijack alone. Checking it
 * counts as a PIN attempt.
 */
export async function DELETE(req: NextRequest) {
  const userId = await getPersonSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const closed = await getPrivateZoneBlock(userId);
  if (closed) return privateZoneClosedResponse(closed);
  const body: unknown = await req.json().catch(() => undefined);
  const result = await handlePinDisable({ userId, body, origin: origin(req), deps });
  return NextResponse.json(result.json, { status: result.status });
}
