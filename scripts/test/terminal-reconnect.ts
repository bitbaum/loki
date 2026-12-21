import assert from "node:assert/strict";
import { mock } from "node:test";
import {
  runnerTransport,
  type TerminalStreamHandlers,
} from "../../src/components/terminal/terminal-transport";
import { sessionActivity } from "../../src/lib/session-activity";
import {
  TERMINAL_STREAM_RETRY_MS,
  TERMINAL_STREAM_STALE_MS,
} from "../../src/lib/terminal-stream-timing";

const connections: Source[] = [];

class Source extends EventTarget {
  closed = false;
  constructor() {
    super();
    connections.push(this);
  }
  close() {
    this.closed = true;
  }
  send(event: string, value: unknown) {
    this.dispatchEvent(new MessageEvent(event, { data: JSON.stringify(value) }));
  }
}

const frames: string[] = [];
const connected: boolean[] = [];
const handlers: TerminalStreamHandlers = {
  onOutput: (frame) => frames.push(frame),
  onReset: () => (frames.length = 0),
  onStatus: () => {},
  onConnected: (live) => connected.push(live),
};

const now = Date.parse("2026-12-21T09:30:00Z");
const session = {
  state: "working",
  liveness: "live_pty",
  lastOutputAt: new Date(now - 15_000).toISOString(),
  heavyLockSince: null,
  heavyLockWaitSince: null,
  waitingReason: null,
} as const;
const work = {
  startedAt: new Date(now - 900_000),
  payload: { lastStep: { text: "Running tests", at: new Date(now - 360_000).toISOString() } },
};

mock.timers.enable({ apis: ["setTimeout"] });
const original = globalThis.EventSource;
globalThis.EventSource = Source as unknown as typeof EventSource;
try {
  const close = runnerTransport("demo", "cloud").connect(handlers);
  const first = connections[0]!;
  first.send("frame", { frame: "old", cached: true, seq: 5 });
  assert.equal(connected.length, 0, "a cached frame does not establish Live");
  first.send("frame", { frame: "start", seq: 8 });
  first.send("heartbeat", { seq: 8 });
  assert.equal(connected.at(-1), true);

  mock.timers.tick(TERMINAL_STREAM_STALE_MS);
  assert.equal(connected.at(-1), false, "silent response immediately loses Live");
  assert.equal(first.closed, true);
  assert.equal(sessionActivity(session, work, now)?.stalled, false, "view loss is not a stall");

  mock.timers.tick(TERMINAL_STREAM_RETRY_MS);
  const next = connections[1]!;
  next.send("frame", { frame: "caught up", seq: 15 });
  assert.deepEqual(frames, ["caught up"], "reconnect replays the complete screen");
  assert.equal(connected.at(-1), true);
  next.send("heartbeat", { seq: 16 });
  assert.equal(connected.at(-1), false, "a missing delta triggers a fresh replay");
  close();
  mock.timers.tick(TERMINAL_STREAM_RETRY_MS);
  assert.equal(connections.length, 2, "unmount stops a pending retry");
} finally {
  globalThis.EventSource = original;
  mock.timers.reset();
}

const quiet = { ...session, lastOutputAt: work.payload.lastStep.at };
assert.equal(sessionActivity(quiet, work, now, 5)?.stalled, true);
assert.equal(sessionActivity(quiet, work, now, 5)?.lastAction, "Running tests");
assert.equal(
  sessionActivity(
    quiet,
    {
      ...work,
      payload: { lastStep: { ...work.payload.lastStep, at: new Date(now).toISOString() } },
    },
    now,
  )?.stalled,
  true,
  "rebroadcasting an unchanged step is not activity",
);
assert.equal(
  sessionActivity(
    quiet,
    {
      ...work,
      payload: { ...work.payload, lastLogAt: new Date(now - 1000).toISOString() },
    },
    now,
  )?.stalled,
  false,
  "a moving log keeps an otherwise quiet terminal working",
);
assert.equal(sessionActivity(quiet, work, now, 10)?.stalled, false);
assert.equal(
  sessionActivity({ ...quiet, heavyLockWaitSince: quiet.lastOutputAt }, work, now)?.stalled,
  false,
);
assert.equal(sessionActivity({ ...quiet, state: "idle" }, work, now), null);
console.log("terminal reconnect and independent agent activity: ok");
