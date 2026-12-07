/**
 * The bridge's fast lane (rawkey / resize frames): which connections receive
 * a frame, and that the durable change lane is unaffected.
 *
 * Runs the real registry in bridge/src/subscriptions.ts with fake response
 * objects that record what was written to them.
 * Run: npx tsx scripts/test/bridge-fast-lane.ts
 */
import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import * as subs from "../../bridge/src/subscriptions";
import type {
  BuilderChannel,
  ChangeEvent,
  FastLaneEvent,
  Subscription,
} from "../../bridge/src/types";

const USER_A = "00000000-0000-4000-8000-00000000000a";
const USER_B = "00000000-0000-4000-8000-00000000000b";
const TAB = "loki-shell-00000000";

interface Conn {
  sub: Subscription;
  writes: string[];
}

/** A registered connection whose `res.write` records frames (or throws). */
function connect(
  userId: string,
  opts: { isRunner: boolean; channel?: BuilderChannel; throws?: boolean },
): Conn {
  const writes: string[] = [];
  const res = {
    write(frame: string) {
      if (opts.throws) throw new Error("socket closed");
      writes.push(frame);
      return true;
    },
  } as unknown as ServerResponse;
  const heartbeat = setInterval(() => {}, 1_000_000);
  clearInterval(heartbeat);
  const sub: Subscription = {
    userId,
    res,
    lastSentId: 0,
    heartbeat,
    isRunner: opts.isRunner,
    channel: opts.channel ?? "local",
  };
  subs.add(sub);
  return { sub, writes };
}

function reset(conns: Conn[]): void {
  for (const c of conns) c.writes.length = 0;
}

let passed = 0;
function check(label: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

const browser = connect(USER_A, { isRunner: false });
const cloudRunner = connect(USER_A, { isRunner: true, channel: "cloud" });
const localRunner = connect(USER_A, { isRunner: true, channel: "local" });
const otherRunner = connect(USER_B, { isRunner: true, channel: "cloud" });
const all = [browser, cloudRunner, localRunner, otherRunner];

const rawkey = (ch?: BuilderChannel): FastLaneEvent => ({
  kind: "rawkey",
  u: USER_A,
  tab: TAB,
  b: "x",
  ...(ch ? { ch } : {}),
});
const resize = (ch?: BuilderChannel): FastLaneEvent => ({
  kind: "resize",
  u: USER_A,
  tab: TAB,
  c: 80,
  r: 24,
  ...(ch ? { ch } : {}),
});

check("a non-runner connection receives no rawkey and no resize frame", () => {
  reset(all);
  subs.fanoutRaw(rawkey());
  subs.fanoutRaw(resize());
  subs.fanoutRaw(rawkey("cloud"));
  subs.fanoutRaw(resize("local"));
  assert.deepEqual(browser.writes, []);
});

check("a runner on cloud gets a cloud event and not a local one", () => {
  reset(all);
  subs.fanoutRaw(rawkey("cloud"));
  assert.equal(cloudRunner.writes.length, 1);
  assert.match(cloudRunner.writes[0]!, /^event: rawkey\ndata: /);
  assert.equal(localRunner.writes.length, 0);
  reset(all);
  subs.fanoutRaw(resize("local"));
  assert.equal(cloudRunner.writes.length, 0);
  assert.equal(localRunner.writes.length, 1);
  assert.match(localRunner.writes[0]!, /^event: resize\ndata: /);
});

check("an event with no channel reaches every runner of that user, and only runners", () => {
  reset(all);
  subs.fanoutRaw(rawkey());
  assert.equal(cloudRunner.writes.length, 1);
  assert.equal(localRunner.writes.length, 1);
  assert.equal(browser.writes.length, 0);
});

check("another user's runner gets nothing", () => {
  reset(all);
  subs.fanoutRaw(rawkey());
  subs.fanoutRaw(rawkey("cloud"));
  subs.fanoutRaw(resize());
  assert.deepEqual(otherRunner.writes, []);
});

check("fast-lane frames carry no id line", () => {
  reset(all);
  subs.fanoutRaw(rawkey("local"));
  assert.equal(/(^|\n)id: /.test(localRunner.writes[0]!), false);
});

check("rawTargets selects the same connections as a pure function", () => {
  const list = all.map((c) => c.sub);
  assert.deepEqual(subs.rawTargets(list, rawkey()), [cloudRunner.sub, localRunner.sub]);
  assert.deepEqual(subs.rawTargets(list, rawkey("cloud")), [cloudRunner.sub]);
  assert.deepEqual(subs.rawTargets(list, resize("local")), [localRunner.sub]);
  assert.deepEqual(subs.rawTargets([browser.sub], rawkey()), []);
  assert.deepEqual(subs.rawTargets([otherRunner.sub], rawkey()), []);
});

check("a durable change event still reaches every connection of that user", () => {
  reset(all);
  const change: ChangeEvent = {
    t: "project_states",
    u: USER_A,
    k: "fake-project",
    op: "UPDATE",
    ts: 1_700_000_000,
  };
  subs.fanout(change, 7);
  for (const c of [browser, cloudRunner, localRunner]) {
    assert.equal(c.writes.length, 1);
    assert.match(c.writes[0]!, /^id: 7\nevent: change\ndata: /);
    assert.equal(c.sub.lastSentId, 7);
  }
  assert.deepEqual(otherRunner.writes, []);
});

check("a connection whose write throws is dropped, the others keep receiving", () => {
  const before = subs.stats().connections;
  const broken = connect(USER_A, { isRunner: true, channel: "local", throws: true });
  assert.equal(subs.stats().connections, before + 1);
  reset(all);
  subs.fanoutRaw(rawkey("local"));
  assert.equal(subs.stats().connections, before, "only the throwing connection was removed");
  assert.equal(localRunner.writes.length, 1);
  assert.deepEqual(broken.writes, []);
  reset(all);
  subs.fanoutRaw(rawkey("local"));
  assert.equal(localRunner.writes.length, 1, "the healthy runner still receives");
});

for (const c of all) subs.remove(c.sub);
assert.deepEqual(subs.stats(), { users: 0, connections: 0 });

console.log(`\nbridge fast lane: ${passed} checks passed`);
