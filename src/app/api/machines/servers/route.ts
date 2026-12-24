import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { addOwnServer, listOwnServers } from "@/db/queries/own-servers";
import { listMachines } from "@/db/queries/machines";
import { MACHINES_COPY } from "@/config/machines";
import { nameTaken } from "@/lib/machines/names";
import { OwnServerBody } from "@/lib/machines/own-server-body";
import {
  OWN_SERVERS_MAX,
  readServerForm,
  serverKey,
  serverNameTaken,
} from "@/lib/machines/own-servers";

/** Add a server the person rents somewhere else: a description, nothing is connected. */
export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, OwnServerBody);
  if (body instanceof NextResponse) return body;
  const read = readServerForm(body);
  if (!read.ok) return jsonError(read.error, 400);
  const [servers, machines] = await Promise.all([listOwnServers(userId), listMachines(userId)]);
  if (servers.filter((s) => s.provider === "own").length >= OWN_SERVERS_MAX)
    return jsonError(MACHINES_COPY.ownServer.tooMany(OWN_SERVERS_MAX), 400);
  const { name } = read.fields;
  if (serverNameTaken(servers, "", name) || nameTaken(machines, "", name))
    return jsonError(MACHINES_COPY.profile.nameTaken(name), 409);
  const id = randomUUID();
  await addOwnServer(userId, id, read.fields);
  return jsonOk({ key: serverKey("own", id) });
}
