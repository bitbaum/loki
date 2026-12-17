/**
 * GET /api/fleet/map under a burst (hotfix, 13-15 Dec 2026: loki-app ran out
 * of heap while hundreds of requests each built the map).
 *
 *   - concurrent calls share ONE load (single flight);
 *   - a build is answered from memory for 60 s, then served stale while one
 *     refresh runs, and after the stale window the caller waits again;
 *   - with no map in memory, callers above the limit get 503 + Retry-After;
 *   - an answer's body and headers are exactly what NextResponse.json sent.
 *
 * No database: the handler takes the load as an argument.
 * Run: npx tsx scripts/test/fleet-map-burst.ts
 */
import assert from "node:assert/strict";
import { NextResponse } from "next/server";
import { cachedFlight, concurrencyGate } from "../../src/lib/cached-flight";
import {
  FLEET_MAP_CACHE_CONTROL,
  FLEET_MAP_FRESH_MS,
  FLEET_MAP_RETRY_AFTER_S,
  FLEET_MAP_STALE_MS,
  fleetMapHandler,
} from "../../src/lib/register/map-response";
import type { FleetMap } from "../../src/lib/register/map";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((r) => setImmediate(r));

function fakeMap(n: number): FleetMap {
  return {
    generatedAt: `2026-12-16T00:00:0${n}.000Z`,
    projects: [{ slug: "loki", name: "Loki ✓ ü", n }],
  } as unknown as FleetMap;
}

function headerList(res: Response): [string, string][] {
  return [...res.headers.entries()].sort(([a], [b]) => a.localeCompare(b));
}

async function main() {
  // ── single flight: N concurrent calls, one load ────────────────────────────
  {
    let loads = 0;
    const gate = deferred<FleetMap>();
    const h = fleetMapHandler(
      () => {
        loads += 1;
        return gate.promise;
      },
      { maxWaiting: 1000 },
    );
    const calls = Array.from({ length: 145 }, () => h.GET());
    await tick();
    assert.equal(loads, 1, "145 concurrent requests must start exactly one build");
    gate.resolve(fakeMap(1));
    const answers = await Promise.all(calls);
    assert.equal(loads, 1);
    const bodies = new Set(await Promise.all(answers.map((r) => r.text())));
    assert.equal(bodies.size, 1, "every caller gets the same map");
    assert.ok(answers.every((r) => r.status === 200));
    console.log("  ✓ 145 concurrent requests share one build");
  }

  // ── cache: fresh for 60 s, stale while one refresh runs, then wait ─────────
  {
    let clock = 0;
    let loads = 0;
    const h = fleetMapHandler(
      async () => {
        loads += 1;
        return fakeMap(loads);
      },
      { now: () => clock },
    );
    const first = await (await h.GET()).json();
    assert.equal(loads, 1);
    clock = FLEET_MAP_FRESH_MS - 1;
    assert.deepEqual(await (await h.GET()).json(), first, "fresh: answered from memory");
    assert.equal(loads, 1, "no build inside the fresh window");

    clock = FLEET_MAP_FRESH_MS + 1;
    const stale = await (await h.GET()).json();
    assert.deepEqual(stale, first, "expired: the last map is answered at once");
    await tick();
    assert.equal(loads, 2, "…while exactly one refresh runs behind it");
    const after = await (await h.GET()).json();
    assert.equal(after.projects[0].n, 2, "the refreshed map is answered next");
    assert.equal(loads, 2);

    clock += FLEET_MAP_FRESH_MS + FLEET_MAP_STALE_MS + 1;
    const late = await (await h.GET()).json();
    assert.equal(loads, 3, "past the stale window the caller waits for a new build");
    assert.equal(late.projects[0].n, 3);
    console.log("  ✓ cache: 60 s fresh, stale while refreshing, rebuilt after the stale window");
  }

  // ── a failed or empty build is shared but not remembered ───────────────────
  {
    let loads = 0;
    let mode: "fail" | "none" | "ok" = "fail";
    const h = fleetMapHandler(async () => {
      loads += 1;
      if (mode === "fail") throw new Error("db down");
      return mode === "none" ? null : fakeMap(loads);
    });
    await assert.rejects(h.GET(), /db down/, "a failed build still fails the request, as before");
    mode = "none";
    const none = await h.GET();
    assert.equal(none.status, 503);
    assert.deepEqual(await none.json(), { error: "no owner resolved" });
    assert.equal(none.headers.get("cache-control"), null);
    mode = "ok";
    assert.equal((await h.GET()).status, 200, "neither failure nor no-owner was cached");
    assert.equal(loads, 3);
    console.log("  ✓ failures and no-owner answers are not cached");
  }

  // ── 503 with Retry-After above the limit ───────────────────────────────────
  {
    let loads = 0;
    const gate = deferred<FleetMap>();
    const h = fleetMapHandler(
      () => {
        loads += 1;
        return gate.promise;
      },
      { maxWaiting: 3 },
    );
    const waiting = [h.GET(), h.GET(), h.GET()];
    const turnedAway = await h.GET();
    assert.equal(turnedAway.status, 503, "the fourth caller is turned away, not queued");
    assert.equal(turnedAway.headers.get("retry-after"), String(FLEET_MAP_RETRY_AFTER_S));
    assert.equal(turnedAway.headers.get("cache-control"), "no-store");
    assert.ok((await turnedAway.json()).error);
    gate.resolve(fakeMap(1));
    assert.ok((await Promise.all(waiting)).every((r) => r.status === 200));
    assert.equal(loads, 1);
    // With a map in memory nobody waits, so nobody is turned away.
    const many = await Promise.all(Array.from({ length: 50 }, () => h.GET()));
    assert.ok(
      many.every((r) => r.status === 200),
      "cached answers are never limited",
    );
    console.log("  ✓ 503 + Retry-After above the limit; cached answers unlimited");
  }

  // ── body and headers identical to the route before the fix ─────────────────
  {
    const map = fakeMap(7);
    const h = fleetMapHandler(async () => map);
    const now = await h.GET();
    const before = NextResponse.json(map, {
      headers: { "Cache-Control": FLEET_MAP_CACHE_CONTROL },
    });
    assert.equal(now.status, before.status);
    assert.deepEqual(headerList(now), headerList(before), "headers unchanged");
    assert.equal(await now.text(), await before.text(), "body unchanged, byte for byte");
    assert.equal(
      (await h.GET()).headers.get("cache-control"),
      FLEET_MAP_CACHE_CONTROL,
      "a cached answer carries the same headers",
    );
    console.log("  ✓ body and headers identical to NextResponse.json");
  }

  // ── the primitives on their own ────────────────────────────────────────────
  {
    const g = concurrencyGate(2);
    const a = g.tryEnter();
    const b = g.tryEnter();
    assert.ok(a && b);
    assert.equal(g.tryEnter(), null);
    a!();
    a!(); // a second release is a no-op
    assert.equal(g.active(), 1);
    assert.ok(g.tryEnter());

    let clock = 0;
    let n = 0;
    const slow = deferred<number>();
    const f = cachedFlight(
      async () => {
        n += 1;
        return n === 1 ? slow.promise : n;
      },
      { ttlMs: 10, now: () => clock },
    );
    const p = f.get();
    f.reset(); // a reset during a load must not let it write the old value back
    slow.resolve(1);
    assert.equal(await p, 1);
    assert.equal(f.hasAnswer(), false);
    assert.equal(await f.get(), 2);
    console.log("  ✓ gate and cache primitives");
  }

  console.log("fleet-map-burst: all passed");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
