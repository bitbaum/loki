import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { recordShellAudit } from "@/db/queries/shell-audit-events";
import { hashPassword, verifyPassword } from "@/lib/password";
import { allowPinAttempt } from "@/lib/pin-attempts";
import { handlePinDisable, handlePinSetup, type PinSaveDeps } from "@/lib/pin-handlers";
import { getClientIp } from "@/lib/rate-limit";
import { getSessionUserId } from "@/lib/session";

async function getCurrentHash(userId: string): Promise<string | null> {
  const rows = await db
    .select({ hash: users.privateZonePinHash })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows[0]?.hash?.trim() ?? null;
}

async function saveHash(userId: string, hash: string | null): Promise<void> {
  await db
    .update(users)
    .set({ privateZonePinHash: hash, privateZonePinSetAt: hash ? new Date() : null })
    .where(eq(users.id, userId));
}

const deps: PinSaveDeps = {
  getHash: getCurrentHash,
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
 * POST /api/auth/pin/setup — set the private-zone PIN for the current user.
 *
 * Body shape:
 *   { newPin: string, currentPin?: string }
 *
 * Rules (lib/pin-handlers.ts):
 *   - A new PIN is PIN_MIN_LENGTH to PIN_MAX_DIGITS digits.
 *   - When no PIN is set yet, `currentPin` is not required.
 *   - When a PIN is already set, `currentPin` must match before the new one
 *     takes effect (prevents a session-hijacked actor from replacing the PIN
 *     without knowing the original). Checking it counts as a PIN attempt
 *     (lib/pin-attempts.ts).
 */
export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body: unknown = await req.json().catch(() => undefined);
  const result = await handlePinDisable({ userId, body, origin: origin(req), deps });
  return NextResponse.json(result.json, { status: result.status });
}
