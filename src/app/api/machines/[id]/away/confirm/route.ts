/**
 * The paired computer answers the local dialog for an away setting.
 * The setting turns on only when this yes matches a fresh ask from the web app.
 */
import { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { authorizeDesktopMachine } from "@/lib/remote-auth";
import { getOwnMachine } from "@/db/queries/machines";
import { db } from "@/db";
import { machines } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { recordControlAuditEvent } from "@/db/queries/control-audit-events";

const Body = z.object({
  yes: z.boolean(),
  permission: z.enum(["view", "control"]),
  nonce: z.string().regex(/^[0-9a-f]{32}$/),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const host = await authorizeDesktopMachine(req);
  if (!host.ok) return jsonError(host.error, host.status);
  const machineId = decodeURIComponent((await ctx.params).id);
  if (machineId !== host.machineId) return jsonError("Only this computer can host.", 403);
  const body = await readJsonBody(req, Body);
  if (body instanceof Response) return body;
  const row = await getOwnMachine(host.userId, machineId);
  const ask = row?.awayAsk;
  const fresh = row?.awayAskExpiresAt && row.awayAskExpiresAt.getTime() > Date.now();
  if (!row || (ask !== "view" && ask !== "control") || !fresh) {
    return jsonError("Nothing is waiting for this computer.", 409);
  }
  if (body.permission !== ask || body.nonce !== row.awayAskNonce) {
    return jsonError("That answer is not for the question this computer was shown.", 409);
  }
  const on = body.yes === true;
  await db
    .update(machines)
    .set({
      awayAsk: null,
      awayAskNonce: null,
      awayAskExpiresAt: null,
      ...(on && ask === "view" ? { allowViewAway: true } : {}),
      ...(on && ask === "control" ? { allowControlAway: true } : {}),
    })
    .where(and(eq(machines.userId, host.userId), eq(machines.machineId, machineId)));
  await recordControlAuditEvent({
    userId: host.userId,
    event: "remote_away",
    source: "remote",
    action: on ? "on" : "refused",
    meta: { machineId, permission: ask },
  });
  return jsonOk({ on });
}
