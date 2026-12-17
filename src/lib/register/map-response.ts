import { NextResponse } from "next/server";
import { cachedFlight, concurrencyGate } from "@/lib/cached-flight";
import type { FleetMap } from "@/lib/register/map";

/**
 * The answer of GET /api/fleet/map, computed once and shared.
 *
 * The map is the same for every public caller, and building it is the whole
 * register join plus link probes. Before this, every request built its own:
 * on 13-15 Dec 2026 bursts of 2-4 requests per 100 ms from the box itself
 * (the OrangeCat studio map fetcher and the product sites' profile loader,
 * each giving up after ~5 s) ran it hundreds of times at once, and loki-app
 * died of heap exhaustion, taking every in-flight request with it (502).
 *
 * Now: one build per minute at most (single flight, 60 s fresh, then the last
 * map answered while one refresh runs), the JSON text serialised once rather
 * than per request, and when there is no map in memory at most a few callers
 * wait for the build; the rest get 503 with Retry-After instead of piling up.
 *
 * Body and headers of an answer are exactly what the route sent before:
 * scripts/test/fleet-map-burst.ts compares them with NextResponse.json.
 *
 * Kept apart from the route (and free of database imports) so the test can
 * hand it a fake load.
 */
export const FLEET_MAP_CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=3600";
/** How long one build is answered without a refresh. */
export const FLEET_MAP_FRESH_MS = 60_000;
/** How long after that the last build is still answered while one refresh runs. */
export const FLEET_MAP_STALE_MS = 5 * 60_000;
/** Callers that may wait for a build when there is no map in memory. */
export const FLEET_MAP_MAX_WAITING = 8;
export const FLEET_MAP_RETRY_AFTER_S = 5;

type Built = { map: FleetMap; body: string } | null;

export function fleetMapHandler(
  load: () => Promise<FleetMap | null>,
  opts: { now?: () => number; maxWaiting?: number } = {},
): { GET: () => Promise<Response>; reset: () => void } {
  const flight = cachedFlight<Built>(
    async () => {
      const map = await load();
      return map ? { map, body: JSON.stringify(map) } : null;
    },
    {
      ttlMs: FLEET_MAP_FRESH_MS,
      staleMs: FLEET_MAP_STALE_MS,
      // "No owner resolved" is answered as before, but asked again next time.
      keep: (built) => built !== null,
      now: opts.now,
      onRefreshError: (err) => console.warn("[fleet/map] refresh failed, last map kept:", err),
    },
  );
  const gate = concurrencyGate(opts.maxWaiting ?? FLEET_MAP_MAX_WAITING);

  async function answer(): Promise<Response> {
    const built = await flight.get();
    if (!built) return NextResponse.json({ error: "no owner resolved" }, { status: 503 });
    // The same bytes and headers NextResponse.json(map, { headers }) produced,
    // without serialising the map again for every request.
    return new NextResponse(built.body, {
      status: 200,
      headers: {
        "content-type": "application/json",
        "Cache-Control": FLEET_MAP_CACHE_CONTROL,
      },
    });
  }

  async function GET(): Promise<Response> {
    if (flight.hasAnswer()) return answer();
    const release = gate.tryEnter();
    if (!release) {
      return NextResponse.json(
        { error: "the fleet map is being built, retry shortly" },
        {
          status: 503,
          headers: {
            "Retry-After": String(FLEET_MAP_RETRY_AFTER_S),
            "Cache-Control": "no-store",
          },
        },
      );
    }
    try {
      return await answer();
    } finally {
      release();
    }
  }

  return { GET, reset: () => flight.reset() };
}
