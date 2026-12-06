/**
 * POST /api/shell/unlock {pin} — the PIN opens the shell for as long as someone
 * is typing (lib/shell-unlock-token.ts). DELETE locks it at once.
 *
 * The PIN is the private-zone PIN, checked the same way and counted against
 * the same per-account attempt limits (lib/pin-attempts.ts) — and every
 * attempt is on the audit trail. Without a PIN set there is nothing to unlock
 * with, so there is no shell: the answer says how to set one.
 */
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z, readJsonBody } from "@/lib/api/route-helpers";
import { verifyPassword } from "@/lib/password";
import { getEffectivePinHash } from "@/lib/private-zone";
import { allowPinAttempt } from "@/lib/pin-attempts";
import { handleShellUnlock } from "@/lib/pin-handlers";
import {
  loadShellCaller,
  refusalResponse,
  requestOrigin,
  decideShellAccess,
} from "@/lib/shell-access";
import { recordShellAudit } from "@/db/queries/shell-audit-events";
import {
  SHELL_UNLOCK_COOKIE,
  createShellUnlock,
  shellUnlockCookieOptions,
} from "@/lib/shell-unlock-token";

const Body = z.object({ pin: z.string().trim().min(1).max(32) });

export async function POST(req: NextRequest) {
  const caller = await loadShellCaller();
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const origin = requestOrigin(req);
  const verdict = decideShellAccess(caller.signals, false);
  if (!verdict.ok) {
    await recordShellAudit({
      userId: caller.userId,
      event: "denied",
      ...origin,
      detail: { code: verdict.code, at: "unlock" },
    });
    return refusalResponse(verdict.code, verdict.status);
  }
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const result = await handleShellUnlock({
    userId: caller.userId,
    pin: body.pin,
    origin,
    deps: {
      getHash: getEffectivePinHash,
      verify: verifyPassword,
      allow: allowPinAttempt,
      audit: recordShellAudit,
    },
  });
  if (!result.verified) return NextResponse.json(result.json, { status: result.status });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(
    SHELL_UNLOCK_COOKIE,
    createShellUnlock(caller.userId),
    shellUnlockCookieOptions(),
  );
  return res;
}

export async function DELETE(req: NextRequest) {
  const caller = await loadShellCaller();
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const jar = await cookies();
  jar.delete(SHELL_UNLOCK_COOKIE);
  if (caller.signals.isOperator) {
    await recordShellAudit({ userId: caller.userId, event: "lock", ...requestOrigin(req) });
  }
  return NextResponse.json({ ok: true });
}
