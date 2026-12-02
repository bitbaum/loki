// The terminal page opens Chat on the last conversation it received, and
// reopens a dropped stream quickly (owner, 2026-12-02: Chat sat ~10 s on
// "Reconnecting to the session" with nothing under it).
// Run: npx tsx scripts/test/transcript-cache.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  cachedTranscript,
  reconnectDelayMs,
  rememberTranscript,
  TRANSCRIPT_CACHE_ITEMS,
} from "../../src/lib/transcript-cache";
import { sessionCanonicalState } from "../../src/lib/session-primary-action";

const store = new Map<string, string>();
Object.assign(globalThis, {
  window: {
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  },
});

// The module reads `window` only when called, so it is stubbed after import.

const item = (n: number) => ({ id: `a${n}`, kind: "assistant" as const, at: null, text: `${n}` });

// Nothing kept: nothing shown.
assert.equal(cachedTranscript("cloud:petvity"), null);

// Kept: the newest items only, per session.
rememberTranscript("cloud:petvity", {
  items: Array.from({ length: TRANSCRIPT_CACHE_ITEMS + 20 }, (_, i) => item(i)),
  sessionId: "s1",
});
const hit = cachedTranscript("cloud:petvity");
assert.equal(hit?.items.length, TRANSCRIPT_CACHE_ITEMS);
assert.equal(hit?.items.at(-1)?.id, `a${TRANSCRIPT_CACHE_ITEMS + 19}`, "the newest are kept");
assert.equal(hit?.sessionId, "s1");
assert.equal(cachedTranscript("cloud:loki"), null, "one session's conversation is never another's");
assert.ok(store.has("loki:transcript:cloud:petvity"), "a reload has it too (sessionStorage)");

// A broken stored value is ignored, not thrown.
store.set("loki:transcript:cloud:broken", "{not json");
assert.equal(cachedTranscript("cloud:broken"), null);

// Reconnect: quick first, backing off, capped at a few seconds.
assert.deepEqual(
  [0, 1, 2, 3, 4, 5, 10].map(reconnectDelayMs),
  [250, 500, 1000, 2000, 4000, 4000, 4000],
);

// A cached conversation is not a live one: it never decides the state. The
// hook gates on received && connected; with the cache shown and the stream
// down, Control's per-tab status speaks for the session.
assert.equal(sessionCanonicalState({ stream: "working", transcript: null }), "working");

// The hook starts a tab from its cache and reopens the stream itself.
const hook = fs.readFileSync("src/hooks/use-claude-transcript.ts", "utf8");
assert.ok(hook.includes("cachedTranscript(key)"), "a tab starts from its last conversation");
assert.ok(hook.includes("rememberTranscript(own, next)"), "every frame is kept");
assert.ok(hook.includes("reconnectDelayMs(attempt++)"), "a dropped stream is reopened by the hook");
assert.ok(hook.includes('"visibilitychange"'), "coming back to the page reconnects now");

console.log("✓ transcript-cache: Chat opens on the last conversation and reconnects fast");
