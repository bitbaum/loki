# fix(security): SSE bridge takes a 5-minute ticket; legacy ?token= expires on 2026-12-18

Branch: `fix/sse-ticket` (18fb499a). Web app + bridge only. Migration 0142.

## What
- Browser: `/api/event-stream-token` mints an `sst_` ticket (`sse_tickets`, SHA-256 only, 5 min, SSE-only). The web app opens `/sse?ticket=sst_…` (already so on this branch). No ck_ token ever reaches the browser or the URL.
- Bridge accepts `?ticket=`, `Authorization: Bearer ck_…`, and (**legacy, time-boxed**) `?token=ck_…`.
- Legacy `?token=` works only while `legacyQueryTokenAllowed(now)` — one constant, `LEGACY_QUERY_TOKEN_UNTIL = 2026-12-18T00:00:00Z` (`bridge/src/auth.ts`). After that instant it is refused (401) with **no deploy needed**. It is accepted only on its own, never next to a ticket or a Bearer header.
- Every accepted legacy use only increments an in-memory counter: `legacyQueryTokenUses` on `/healthz` and a count-only log line every 10 min when it moves. The token and URL are never logged.
- **Remove the ?token= fallback when legacy uses reach 0 or on 2026-12-18, whichever comes first.**

## Why the fallback
Fleet Runner builds that predate the header (0.8.71 and older, including the box runner until the next app deploy restarts it) still send `?token=`. They keep live updates for 14 days while 0.8.72 (PR `fix/desktop-sse-ticket`) rolls out. The desktop change is a separate PR so this one is web + bridge only.

## Deploy order
Deploy this first (the bridge must accept the header), then release Fleet Runner 0.8.72.

## Not in this PR / for the owner
- Caddy access-log redaction replaces `token` but **not `ticket`**. `ticket` should be added to the redaction list (global log filter + `(access_log)` snippet). Not edited here (owner decision). Tickets live 5 min and are SSE-only, so the exposure is small, but it is the same class.
- One runner request `/sse?token=ck_…&client=runner&channel=cloud` was logged unredacted at 2026-12-03T20:35Z after the 19:59Z redaction reload; the runner moves to the header in `fix/desktop-sse-ticket`.

## Tests
`npx tsx scripts/test/sse-ticket.ts` — 18 checks: before the date a valid ?token=ck_ is accepted and counted; after the date refused, never looked up, never counted; counter and logs never contain the token; ?ticket= and Bearer unaffected by the date; ?token= never rides with a ticket or header.
Scoped tsc (bridge + touched files) clean apart from `pg` not installed in this checkout; full `tsc --noEmit` was OOM-killed on this box, CI runs it.


🤖 Generated with [Claude Code](https://claude.com/claude-code)
