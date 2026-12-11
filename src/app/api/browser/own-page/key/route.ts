import { getApiUserId } from "@/lib/session";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { ownPageKey } from "@/lib/own-browser-page";

export const dynamic = "force-dynamic";

/** GET — the "send pages" key for the Loki extension (lib/own-browser-page),
 *  fetched by its script on Loki's own pages, where the session is sent. */
export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const made = ownPageKey(userId);
  if (!made) return jsonError("Loki cannot make keys here.", 503);
  return jsonOk(made);
}
