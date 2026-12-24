import { NextRequest } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { getUserById } from "@/db/queries/users";
import { acceptMachineShare, getMachineShareByToken } from "@/db/queries/machine-shares";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { signupsOpen, signupsPausedResponse } from "@/lib/auth/signup-gate";
import { DemoBlockedError } from "@/lib/demo-guard";
import { SHARING_NOT_OPEN, computerSharingOpen, mayAcceptShare } from "@/lib/machines/shares";
import { maskEmail } from "@/lib/project-invites";

type Params = { params: Promise<{ token: string }> };

const NOT_VALID = "This invitation link is not valid.";

async function person() {
  const userId = await getSessionUserId();
  if (!userId) return null;
  // The account's row, not the session's claim: a stale claim decides nothing.
  return { userId, email: (await getUserById(userId))?.email ?? null };
}

/** What this invitation is, and whether the signed-in person may take it. */
export async function GET(_req: NextRequest, { params }: Params) {
  if (!computerSharingOpen()) return jsonError(SHARING_NOT_OPEN, 403);
  const loaded = await getMachineShareByToken((await params).token);
  if (!loaded) return jsonError(NOT_VALID, 404);
  const me = await person();
  const verdict = me ? mayAcceptShare(loaded.share, me, Date.now()) : null;
  return jsonOk({
    computer: loaded.machineName ?? "a computer",
    owner: loaded.ownerName?.trim() || "Its owner",
    invitedEmail: loaded.share.email ? maskEmail(loaded.share.email) : null,
    signedIn: me !== null,
    canAccept: verdict?.ok ?? false,
    problem: verdict && !verdict.ok ? verdict.message : null,
    reason: verdict && !verdict.ok ? verdict.reason : null,
  });
}

/** Accept it. It gives an existing, signed-in person a share and never makes
 *  an account. */
export async function POST(_req: NextRequest, { params }: Params) {
  if (!computerSharingOpen()) return jsonError(SHARING_NOT_OPEN, 403);
  const me = await person();
  if (!me) {
    if (!signupsOpen()) return signupsPausedResponse();
    return jsonError("Sign in to accept this invitation.", 401);
  }
  const loaded = await getMachineShareByToken((await params).token);
  if (!loaded) return jsonError(NOT_VALID, 404);
  const verdict = mayAcceptShare(loaded.share, me, Date.now());
  if (!verdict.ok) return jsonError(verdict.message, 403);
  try {
    if (!(await acceptMachineShare(loaded.share.id, me.userId)))
      return jsonError("This invitation has already been used.", 409);
  } catch (error) {
    if (error instanceof DemoBlockedError) return jsonError(error.message, 403);
    throw error;
  }
  return jsonOk();
}
