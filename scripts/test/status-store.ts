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
  console.log("status-store: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
