import { NextRequest, NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import {
  changeOwnServer,
  describeHetznerServer,
  listOwnServers,
  removeOwnServer,
} from "@/db/queries/own-servers";
import { getHetznerKey } from "@/db/queries/hetzner-keys";
import { listMachines } from "@/db/queries/machines";
import { MACHINES_COPY } from "@/config/machines";
import { hetznerServersFor } from "@/lib/machines/hetzner";
import { cleanMachineName, nameTaken } from "@/lib/machines/names";
import { DescribeServerBody, OwnServerBody } from "@/lib/machines/own-server-body";
import { readServerForm, readServerKey, serverNameTaken } from "@/lib/machines/own-servers";
import { openSecret } from "@/lib/secret-box";

type Params = { params: Promise<{ key: string }> };

const C = MACHINES_COPY.profile;
/** One answer for a server that is gone and one of somebody else. */
const gone = () => jsonError(MACHINES_COPY.ownServer.notYours, 404);

async function taken(userId: string, key: string, name: string): Promise<boolean> {
  const [servers, machines] = await Promise.all([listOwnServers(userId), listMachines(userId)]);
  return serverNameTaken(servers, key, name) || nameTaken(machines, "", name);
}

/** The person's name and note for a server that their own Hetzner key lists. */
async function describe(req: NextRequest, userId: string, key: string, id: string) {
  const body = await readJsonBody(req, DescribeServerBody);
  if (body instanceof NextResponse) return body;
  const typed = body.name?.trim();
  const name = typed ? cleanMachineName(typed) : null;
  if (typed && !name) return jsonError(C.nameNotUsable, 400);

  const kept = await getHetznerKey(userId);
  const secret = kept && openSecret(kept.sealed);
  if (!secret) return gone();
  const list = await hetznerServersFor(userId, secret);
  if (!list.ok) return jsonError(MACHINES_COPY.servers.errors[list.reason], 503);
  if (!list.servers.some((s) => String(s.id) === id)) return gone();

  if (name && (await taken(userId, key, name))) return jsonError(C.nameTaken(name), 409);
  await describeHetznerServer(userId, id, { name, note: body.note?.trim() || null });
  return jsonOk();
}

/** Change what this account says about one of its servers. */
export async function PATCH(req: NextRequest, { params }: Params) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const { key } = await params;
  const at = readServerKey(key);
  if (!at) return gone();
  if (at.provider === "hetzner") return describe(req, userId, key, at.id);

  const body = await readJsonBody(req, OwnServerBody);
  if (body instanceof NextResponse) return body;
  const read = readServerForm(body);
  if (!read.ok) return jsonError(read.error, 400);
  if (await taken(userId, key, read.fields.name))
    return jsonError(C.nameTaken(read.fields.name), 409);
  return (await changeOwnServer(userId, at.id, read.fields)) ? jsonOk() : gone();
}

/** Forget a server that was typed in. The server itself is not touched. */
export async function DELETE(_req: NextRequest, { params }: Params) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const at = readServerKey((await params).key);
  if (at?.provider !== "own") return gone();
  return (await removeOwnServer(userId, at.id)) ? jsonOk() : gone();
}
