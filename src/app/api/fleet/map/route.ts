import { loadFleetMap } from "@/lib/register/load-map";
import { fleetMapHandler } from "@/lib/register/map-response";
import { mapForOtherSites } from "@/lib/register/record-links";

/**
 * GET /api/fleet/map — the studio's projects with purpose, layer, state and
 * what is happening on each, derived from the same join as /api/fleet/register.
 *
 * PUBLIC on purpose, like the register: bitbaum renders it, Cat on OrangeCat
 * may read it. Only projects their owner listed, and only the fields
 * publicFleetMap names (src/lib/register/public-map.ts). Briefs, goals and
 * dev-log lines are not among them; scripts/test/fleet-map-private.ts holds that.
 *
 * Other sites print its text as it comes, so the `{#id}` that links a roadmap
 * step to its changes leaves here as data beside the text, never inside it
 * (mapForOtherSites; scripts/test/record-links.ts holds that).
 *
 * Built once and shared (lib/register/map-response.ts): a burst of callers
 * costs one build, not one each — the per-request build ran loki-app out of
 * heap on 13-15 Dec 2026.
 */
export const dynamic = "force-dynamic";

const handler = fleetMapHandler(async () => {
  const map = await loadFleetMap();
  return map && mapForOtherSites(map);
});

export async function GET() {
  return handler.GET();
}
