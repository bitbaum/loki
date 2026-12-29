/**
 * Turn unattended viewing or control on or off for one paired machine.
 * Turning one on needs a fresh sign-in here and a yes on that computer.
 * A web session alone never turns either on. Turning one off needs only
 * the signed-in person, and it ends a live session that used it.
 */
import { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { getPersonSessionUserId, personSignedInFreshly } from "@/lib/session";
import { getOwnMachine } from "@/db/queries/machines";
import { db } from "@/db";
import { machines } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { stopRemoteSessionsForMachine } from "@/lib/remote-session-bus";
import { recordControlAuditEvent } from "@/db/queries/control-audit-events";

const Body = z.object({
  permission: z.enum(["view", "control"]),
  on: z.boolean(),
});

const ASK_MS = 2 * 60_000;

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const userId = await getPersonSessionUserId();
  if (!userId) return jsonError("Sign in as yourself.", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof Response) return body;
  const machineId = decodeURIComponent((await ctx.params).id);
  const row = await getOwnMachine(userId, machineId);
  if (!row?.hostKeyHash) return jsonError("That computer is not paired.", 404);

  if (!body.on) {
    await db
      .update(machines)
      .set(
        body.permission === "control"
          ? { allowControlAway: false, awayAsk: null, awayAskExpiresAt: null }
          : {
              allowViewAway: false,
              allowControlAway: false,
              awayAsk: null,
              awayAskExpiresAt: null,
            },
      )
      .where(and(eq(machines.userId, userId), eq(machines.machineId, machineId)));
    stopRemoteSessionsForMachine(userId, machineId);
    await recordControlAuditEvent({
      userId,
      event: "remote_away",
      source: "remote",
      action: "off",
      meta: { machineId, permission: body.permission },
    });
    return jsonOk({ on: false });
  }

  if (!(await personSignedInFreshly()))
    return jsonError("Sign in again, then ask this computer to confirm.", 401);

  const expires = new Date(Date.now() + ASK_MS);
  await db
    .update(machines)
    .set({ awayAsk: body.permission, awayAskExpiresAt: expires })
    .where(and(eq(machines.userId, userId), eq(machines.machineId, machineId)));
  await enqueuePendingCommand({
    userId,
    type: "away_ask",
    payload: { channel: "local", machineId, permission: body.permission },
  });
  return jsonOk({ waiting: true });
}
