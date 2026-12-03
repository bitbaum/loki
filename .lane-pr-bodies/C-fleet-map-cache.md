# perf(fleet): the public fleet map is built once and shared, with ETag/304

Branch: `fix/fleet-map-cache` (dc0d29c7).

`/api/fleet/map` recomputed everything per request (0.8-3.5 s). One shared copy of the public payload: 45 s fresh, stale served while a single refresh runs, concurrent misses share one build, ETag + 304. Payload and audience unchanged; nothing viewer-specific is cached. Slow builds log per-stage timings.

Test: `scripts/test/fleet-map-cache.ts`.


🤖 Generated with [Claude Code](https://claude.com/claude-code)
