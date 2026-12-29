/**
 * Remote session auth: only the owner, signed in as a person, may view or
 * control. A stranger and a token session are refused.
 */
import assert from "node:assert/strict";
import {
  canOpenRemoteSession,
  canUseRemoteSession,
  parseRemoteInput,
  parseRemoteSignal,
} from "../../src/lib/remote-session";
import {
  createRemoteSession,
  getRemoteSession,
  resetRemoteSessions,
  stopRemoteSession,
} from "../../src/lib/remote-session-bus";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

check("the owner signed in as a person may open a session", () => {
  assert.deepEqual(canOpenRemoteSession({ userId: "owner", person: true }, "owner"), { ok: true });
});

check("a stranger cannot view or control", () => {
  const v = canOpenRemoteSession({ userId: "other", person: true }, "owner");
  assert.equal(v.ok, false);
  if (!v.ok) assert.equal(v.status, 403);
});

check("signed out cannot view", () => {
  const v = canOpenRemoteSession({ userId: null, person: false }, "owner");
  assert.equal(v.ok, false);
  if (!v.ok) assert.equal(v.status, 401);
});

check("a token session is not a person watching", () => {
  const v = canOpenRemoteSession({ userId: "owner", person: false }, "owner");
  assert.equal(v.ok, false);
  if (!v.ok) assert.equal(v.status, 403);
});

check("a stopped session cannot be joined", () => {
  resetRemoteSessions();
  const s = createRemoteSession({
    id: "11111111-1111-4111-8111-111111111111",
    ownerUserId: "owner",
    machineId: "m1",
    hostKind: "desktop",
    permission: "control",
  });
  stopRemoteSession(s.id);
  const again = getRemoteSession(s.id)!;
  const v = canUseRemoteSession({ userId: "owner", person: true }, again);
  assert.equal(v.ok, false);
  if (!v.ok) assert.equal(v.status, 410);
  const stranger = canUseRemoteSession({ userId: "other", person: true }, again);
  assert.equal(stranger.ok, false);
});

check("input and signals from a viewer are parsed, junk is refused", () => {
  assert.equal(parseRemoteInput({ kind: "move", x: 10, y: 20 }).ok, true);
  assert.equal(parseRemoteInput({ kind: "key", key: "a", down: true }).ok, true);
  assert.equal(parseRemoteInput({ kind: "run", cmd: "rm" }).ok, false);
  assert.equal(parseRemoteSignal({ type: "offer", sdp: "v=0\r\no=- 1 1 IN IP4 0.0.0.0" }).ok, true);
  assert.equal(parseRemoteSignal({ type: "eval", sdp: "x" }).ok, false);
});

console.log(`remote-session-auth: ${n} checks passed`);
