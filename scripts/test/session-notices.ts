/**
 * A person hears that a session went quiet, or is about to be stopped for
 * memory, without looking for it (R92, R137.1).
 *
 * Run: npx tsx scripts/test/session-notices.ts
 */
import assert from "node:assert/strict";
import { anyQuietPane, stallNotice, stopNotices } from "@/lib/session-notices";

const now = Date.parse("2026-12-23T03:00:00Z");
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const GB = 1024 ** 3;

const warned = (why: "near-cap" | "will-stop", min: number) => ({
  tab: "loki~4a6dbded",
  why,
  heldBytes: 7.4 * GB,
  capBytes: 7 * GB,
  at: ago(min),
});
const [stop] = stopNotices([warned("will-stop", 0)], now);
assert.match(stop!.title, /^Loki is about to be stopped for memory$/);
assert.match(stop!.line, /7\.4 GB, over the 7\.0 GB.*about a minute.*files are kept/);
assert.equal(stopNotices([warned("near-cap", 0), warned("will-stop", 9)], now).length, 0);

const pane = { tab: "loki~4a6dbded", paneIndex: 0, agentCli: "claude" };
assert.equal(anyQuietPane([{ ...pane, lastOutputAt: ago(6) }], now), true);
assert.equal(anyQuietPane([{ ...pane, lastOutputAt: ago(2) }], now), false);
assert.equal(anyQuietPane([{ ...pane, lastOutputAt: ago(6), waiting: "question" }], now), false);
assert.equal(anyQuietPane([{ ...pane, lastOutputAt: ago(6), heavyLockSince: ago(6) }], now), false);

const session = {
  tab: "loki~4a6dbded",
  projectKey: "loki",
  title: "Finish the redesign",
  activity: { stalled: true, lastActivityAt: now - 6 * 60_000 },
};
const quiet = stallNotice(session, now)!;
assert.equal(quiet.title, "Loki · Finish the redesign has gone quiet");
assert.match(quiet.line, /^Nothing has happened for 6 minutes/);
assert.equal(
  stallNotice(session, now + 60_000)!.episode,
  quiet.episode,
  "the same silence is told once",
);
assert.equal(
  stallNotice({ ...session, activity: { ...session.activity, stalled: false } }, now),
  null,
);
console.log("session-notices: ok");
