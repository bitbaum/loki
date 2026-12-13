// The status cache (lib/status/store): one request for every reader, none
// while the page is hidden, a backoff on failure, and an old answer said to
// be old. The clock, the fetch and the timers are fakes.
import assert from "node:assert/strict";
import {
  STATUS_BACKOFF_MAX_MS,
  STATUS_POLL_MS,
  STATUS_STALE_MS,
  createStatusStore,
  nextStatusDelay,
  statusIsStale,
} from "../../src/lib/status/store";
import type { Status } from "../../src/lib/status/model";

async function main() {
  assert.equal(nextStatusDelay({ visible: true, failures: 0 }), STATUS_POLL_MS);
  assert.equal(nextStatusDelay({ visible: false, failures: 0 }), null, "hidden: no polling");
  assert.equal(nextStatusDelay({ visible: true, failures: 1 }), 2 * STATUS_POLL_MS);
  assert.equal(nextStatusDelay({ visible: true, failures: 2 }), 4 * STATUS_POLL_MS);
  assert.equal(nextStatusDelay({ visible: true, failures: 30 }), STATUS_BACKOFF_MAX_MS);

  const T0 = Date.parse("2026-12-10T21:00:00Z");
  assert.equal(statusIsStale(new Date(T0).toISOString(), T0 + STATUS_STALE_MS), false);
  assert.equal(statusIsStale(new Date(T0).toISOString(), T0 + STATUS_STALE_MS + 1), true);
  assert.equal(statusIsStale(null, T0), false, "no answer yet is loading, not stale");
  assert.equal(statusIsStale("nonsense", T0), true);

  let now = T0;
  let visible = true;
  let fetches = 0;
  let fail = false;
  const timers: { fn: () => void; ms: number }[] = [];
  const store = createStatusStore({
    fetchStatus: async () => {
      fetches += 1;
      if (fail) throw new Error("offline");
      return { machines: [], readAt: new Date(now).toISOString() } satisfies Status;
    },
    now: () => now,
    visible: () => visible,
    setTimer: (fn, ms) => timers.push({ fn, ms }) - 1,
    clearTimer: (h) => {
      timers[h as number] = { fn: () => undefined, ms: -1 };
    },
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const fire = async () => {
    const t = timers.filter((x) => x.ms >= 0).pop()!;
    t.ms = -1;
    t.fn();
    await settle();
  };

  // Two readers, one request.
  const a = store.subscribe(() => undefined);
  const b = store.subscribe(() => undefined);
  await settle();
  assert.equal(fetches, 1, "the second reader shares the first one's request");
  assert.equal(store.get().loading, false);
  assert.equal(timers.at(-1)!.ms, STATUS_POLL_MS);

  // A failure keeps the last answer, says so, and waits longer.
  fail = true;
  now += STATUS_POLL_MS;
  await fire();
  assert.equal(store.get().error, "offline");
  assert.ok(store.get().status, "the last good answer stays on screen");
  assert.equal(store.get().stale, false, "one missed poll is not old yet");
  assert.equal(timers.filter((x) => x.ms >= 0).pop()!.ms, 2 * STATUS_POLL_MS);
  now += 4 * STATUS_POLL_MS;
  await fire();
  assert.equal(store.get().stale, true, "after three polls it is shown as old");
  assert.equal(timers.filter((x) => x.ms >= 0).pop()!.ms, 4 * STATUS_POLL_MS);

  // Hidden: the next answer schedules nothing. Visible again: asked at once.
  fail = false;
  visible = false;
  await fire();
  assert.equal(store.get().error, null);
  assert.equal(timers.filter((x) => x.ms >= 0).length, 0, "hidden schedules no poll");
  const before = fetches;
  visible = true;
  store.visibilityChanged();
  await settle();
  assert.equal(fetches, before + 1);

  // The last reader leaving stops it.
  a();
  b();
  assert.equal(timers.filter((x) => x.ms >= 0).length, 0, "no reader, no polling");
  // ── A reader that leaves and comes straight back does not ask again ──────
  // The storm of 13 Dec 2026: on a page with one reader, React unsubscribed
  // and subscribed again after every answer (the hook gave it a new subscribe
  // function each render), and each first subscription asked at once: over
  // eight thousand requests in a few minutes.
  {
    let t = T0;
    let asked = 0;
    const pending: { fn: () => void; ms: number }[] = [];
    const s2 = createStatusStore({
      fetchStatus: async () => {
        asked += 1;
        return { machines: [], readAt: new Date(t).toISOString() } satisfies Status;
      },
      now: () => t,
      visible: () => true,
      setTimer: (fn, ms) => pending.push({ fn, ms }) - 1,
      clearTimer: () => {},
    });
    let off = s2.subscribe(() => {});
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(asked, 1, "the first reader asks");
    // What React did after each answer, two hundred times, a moment apart.
    for (let i = 0; i < 200; i++) {
      off();
      t += 5;
      off = s2.subscribe(() => {});
      await Promise.resolve();
      await Promise.resolve();
    }
    assert.equal(asked, 1, "coming straight back asks nothing");
    assert.ok(pending.length > 0, "and the next poll is still on its way");
    // A reader that comes back after a poll's time has passed does ask.
    off();
    t += STATUS_POLL_MS;
    off = s2.subscribe(() => {});
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(asked, 2);
    off();
  }
  // The hook hands React the same functions on every render.
  const hook = (await import("node:fs")).readFileSync("src/hooks/use-status.ts", "utf8");
  assert.match(hook, /useSyncExternalStore\(subscribe, getView, getServerView\)/);
  assert.doesNotMatch(
    hook,
    /useSyncExternalStore\(\s*\(/,
    "no function written inline in the hook",
  );

  console.log("status-store: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
