import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { describeMachine, forgetMachine, listMachines } from "@/db/queries/machines";
import { listOwnServers } from "@/db/queries/own-servers";
import { serverNameTaken } from "@/lib/machines/own-servers";
import { MACHINES_COPY } from "@/config/machines";
import {
  MACHINE_NAME_MAX,
  MACHINE_NOTE_MAX,
  cleanMachineName,
  nameTaken,
} from "@/lib/machines/names";

type Params = { params: Promise<{ id: string }> };

const C = MACHINES_COPY.profile;
/** One answer for a machine that is gone and one of somebody else. */
const GONE = "That machine is not on this account.";

const Body = z.object({
  /** Null or empty: named again from what it is. */
  name: z.string().max(MACHINE_NAME_MAX).nullable().optional(),
  note: z.string().max(MACHINE_NOTE_MAX).nullable().optional(),
});

/** This account's machine at that address; "cloud" is its row for Loki Cloud. */
async function ownRow(userId: string, id: string) {
  const rows = await listMachines(userId);
  const row = rows.find((r) => (id === "cloud" ? r.channel === "cloud" : r.machineId === id));
  return { rows, row };
}

/** Name one's own machine, or write a note on it. A person, never a token. */
export async function PATCH(req: NextRequest, { params }: Params) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { rows, row } = await ownRow(userId, (await params).id);
  if (!row) return jsonError(GONE, 404);

  const typed = body.name?.trim();
  const name = typed ? cleanMachineName(typed) : null;
  if (typed && !name) return jsonError(C.nameNotUsable, 400);
  if (
    name &&
    (nameTaken(rows, row.machineId, name) ||
      serverNameTaken(await listOwnServers(userId), "", name))
  )
    return jsonError(C.nameTaken(name), 409);
  const change = {
    ...(body.name === undefined ? {} : { displayName: name }),
    ...(body.note === undefined ? {} : { note: body.note?.trim() || null }),
  };
  if (Object.keys(change).length === 0) return jsonOk();
  return (await describeMachine(userId, row.machineId, change)) ? jsonOk() : jsonError(GONE, 404);
}

/** Forget one's own machine on this account. The machine itself is not touched. */
export async function DELETE(_req: NextRequest, { params }: Params) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const { row } = await ownRow(userId, (await params).id);
  if (!row) return jsonError(GONE, 404);
  if (row.channel === "cloud") return jsonError(C.cloudStays, 400);
  const gone = await forgetMachine(userId, row.machineId);
  if (gone) {
    const { stopRemoteSessionsForMachine } = await import("@/lib/remote-session-bus");
    stopRemoteSessionsForMachine(userId, row.machineId);
  }
  return gone ? jsonOk() : jsonError(GONE, 404);
}
