// Per-user SSE subscription registry. Keyed by user_id so a NOTIFY for
// user A goes only to user A's open connections (browser tab, desktop
// app, phone — any device that authenticated with one of A's ck_* tokens).
//
// Why an in-memory Map and not Redis: at our scale (thousands of users
// max for v0.6) one bridge process holds every active connection. If we
// outgrow this — say tens of thousands of concurrent connections — we
// add a Redis pubsub layer between the bridge instances. Premature today.

import type { Subscription, ChangeEvent, FastLaneEvent } from "./types.js";

const subscribers = new Map<string, Set<Subscription>>();

/** Track a freshly-authenticated SSE connection. */
export function add(sub: Subscription): void {
  let set = subscribers.get(sub.userId);
  if (!set) {
    set = new Set();
    subscribers.set(sub.userId, set);
  }
  set.add(sub);
}

/** Remove on disconnect. Idempotent — safe to call from both the request
 *  'close' handler and an explicit cleanup path. */
export function remove(sub: Subscription): void {
  const set = subscribers.get(sub.userId);
  if (!set) return;
  set.delete(sub);
  if (set.size === 0) subscribers.delete(sub.userId);
  clearInterval(sub.heartbeat);
}

/** Write a change event to every connection owned by event.u. */
export function fanout(event: ChangeEvent, eventId: number): void {
  const set = subscribers.get(event.u);
  if (!set || set.size === 0) return;
  const payload = JSON.stringify(event);
  const frame = `id: ${eventId}\nevent: change\ndata: ${payload}\n\n`;
  // Iterate via Array.from in case a write triggers an immediate
  // disconnect that mutates the set mid-loop.
  for (const sub of Array.from(set)) {
    try {
      sub.res.write(frame);
      sub.lastSentId = eventId;
    } catch {
      // Connection died between NOTIFY receipt and write. Drop it; the
      // 'close' handler that fires on the request will remove() it too.
      remove(sub);
    }
  }
}

/** The connections a fast-lane event (rawkey/resize) may go to: runner
 *  connections of event.u only, and only on the event's channel when it names
 *  one. A browser or any other non-runner connection never receives
 *  fast-lane frames; nothing outside the runner consumes them. */
export function rawTargets(subs: Iterable<Subscription>, event: FastLaneEvent): Subscription[] {
  const out: Subscription[] = [];
  for (const sub of subs) {
    if (sub.userId !== event.u) continue;
    if (!sub.isRunner) continue;
    if (event.m !== undefined) {
      if (sub.machineId !== event.m) continue;
    } else if (event.ch !== undefined && event.ch !== sub.channel) {
      continue;
    }
    out.push(sub);
  }
  return out;
}

/** Write a fast-lane event (rawkey/resize) to the runner connections
 *  `rawTargets` selects. Distinct SSE event name (the `kind`) and NO `id:` line — so it is
 *  never written to the replay buffer and a reconnect never re-delivers a stale
 *  keystroke. Fire-and-forget: a dropped key is re-typed, unlike a lost command. */
export function fanoutRaw(event: FastLaneEvent): void {
  const set = subscribers.get(event.u);
  if (!set || set.size === 0) return;
  const frame = `event: ${event.kind}\ndata: ${JSON.stringify(event)}\n\n`;
  for (const sub of rawTargets(Array.from(set), event)) {
    try {
      sub.res.write(frame);
    } catch {
      remove(sub);
    }
  }
}

/** Diagnostic / metrics endpoint helper. */
export function stats(): { users: number; connections: number } {
  let connections = 0;
  for (const set of subscribers.values()) connections += set.size;
  return { users: subscribers.size, connections };
}
