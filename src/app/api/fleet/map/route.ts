import { loadFleetMap } from "@/lib/register/load-map";
import { fleetMapHandler } from "@/lib/register/map-response";

/**
 * GET /api/fleet/map — the studio's projects with purpose, layer, state and
 * what is happening on each, derived from the same join as /api/fleet/register.
 *
 * PUBLIC on purpose, like the register: bitbaum renders it, the assistant's
 * knowledge index embeds it, Cat on OrangeCat may read it. Nothing here is
 * secret — purpose lines, public URLs, run outcomes and dev-log headlines the
 * owner already publishes on the project's page. Prices, tokens and paths stay
 * out, exactly as they do on the register.
 *
 * Built once and shared (lib/register/map-response.ts): a burst of callers
 * costs one build, not one each — the per-request build ran loki-app out of
 * heap on 13-15 Dec 2026.
 */
export const dynamic = "force-dynamic";

const handler = fleetMapHandler(() => loadFleetMap());

export async function GET() {
  return handler.GET();
}
