/** GET /api/remote/ice — STUN/TURN for a signed-in owner. Credentials never logged. */
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { personActor } from "@/lib/remote-auth";
import { iceServersForSession } from "@/lib/remote-ice";

export async function GET() {
  const actor = await personActor();
  if (!actor.userId || !actor.person) return jsonError("Sign in to watch this computer.", 401);
  return jsonOk({ iceServers: iceServersForSession() });
}
