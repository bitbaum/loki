/**
 * Remote session lifecycle and auth: viewers are people, hosts are the
 * machine credential, sessions expire, and signals stay on their side.
 */
import assert from "node:assert/strict";
import {
  canOpenRemoteSession,
  canUseRemoteSession,
  parseRemoteInput,
  parseRemoteSignal,
  remoteSessionExpired,
  signalAllowedForRole,
  REMOTE_IDLE_MS,
} from "../../src/lib/remote-session";
import {
  bindHostToken,
  createRemoteSession,
  getRemoteSession,
  resetRemoteSessions,
  stopRemoteSession,
} from "../../src/lib/remote-session-bus";
import {
  hostCredentialOf,
  rememberHostCredential,
  resetHostCredentials,
} from "../../src/lib/remote-host-credential";
import { linuxKey } from "../../desktop/src/main/remote-input";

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
});

check("a session with no heartbeat expires", () => {
  resetRemoteSessions();
  const s = createRemoteSession({
    id: "22222222-2222-4222-8222-222222222222",
    ownerUserId: "owner",
    machineId: "m1",
    hostKind: "desktop",
    permission: "view",
  });
  assert.equal(remoteSessionExpired(s, s.lastBeatAt + REMOTE_IDLE_MS + 1), true);
  assert.equal(remoteSessionExpired(s, s.lastBeatAt + 1_000), false);
});

check("only the bound host token stays the host", () => {
  resetRemoteSessions();
  const s = createRemoteSession({
    id: "33333333-3333-4333-8333-333333333333",
    ownerUserId: "owner",
    machineId: "m1",
    hostKind: "desktop",
    permission: "control",
  });
  assert.equal(bindHostToken(s.id, "token-a"), true);
  assert.equal(bindHostToken(s.id, "token-b"), false);
  assert.equal(getRemoteSession(s.id)?.hostTokenId, "token-a");
});

check("the machine credential is the token that last reported as that machine", () => {
  resetHostCredentials();
  rememberHostCredential("owner", "m1", "desktop-token");
  assert.equal(hostCredentialOf("owner", "m1"), "desktop-token");
  assert.equal(hostCredentialOf("owner", "m2"), null);
});

check("a viewer cannot send an offer or host-ready", () => {
  assert.equal(signalAllowedForRole("viewer", "offer"), false);
  assert.equal(signalAllowedForRole("viewer", "host-ready"), false);
  assert.equal(signalAllowedForRole("viewer", "answer"), true);
  assert.equal(signalAllowedForRole("host", "offer"), true);
  assert.equal(signalAllowedForRole("host", "answer"), false);
});

check("letters, punctuation and named keys are accepted; junk is refused", () => {
  assert.equal(parseRemoteInput({ kind: "key", key: "a", down: true }).ok, true);
  assert.equal(parseRemoteInput({ kind: "key", key: ".", down: true }).ok, true);
  assert.equal(parseRemoteInput({ kind: "key", key: "/", down: true }).ok, true);
  assert.equal(parseRemoteInput({ kind: "key", key: "a; rm", down: true }).ok, false);
  assert.equal(parseRemoteSignal({ type: "offer", sdp: "v=0\r\no=- 1 1 IN IP4 0.0.0.0" }).ok, true);
  assert.equal(parseRemoteSignal({ type: "eval", sdp: "x" }).ok, false);
});

check("Wayland keycodes cover letters and punctuation, not zero", () => {
  assert.equal(linuxKey("a"), 30);
  assert.equal(linuxKey("."), 52);
  assert.equal(linuxKey("/"), 53);
  assert.notEqual(linuxKey("z"), 0);
});

console.log(`remote-session-auth: ${n} checks passed`);
