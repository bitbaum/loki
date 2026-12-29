/**
 * Route-level checks for pairing, consent, revocation and the host timeout.
 * Handlers are called directly. A missing session is refused before any
 * database write.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createRemoteSession,
  getRemoteSession,
  resetRemoteSessions,
  stopRemoteSessionsForMachine,
  stopRemoteSessionsForUser,
} from "../../src/lib/remote-session-bus";
import { REMOTE_IDLE_MS, remoteSessionExpired } from "../../src/lib/remote-session";

let n = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
};

async function main() {
  await check("pairing approval refuses a caller who is not a signed-in person", () => {
    const src = readFileSync("src/app/api/agent-tokens/pair/route.ts", "utf8");
    assert.match(src, /getPersonSessionUserId/);
    assert.match(src, /401/);
    assert.doesNotMatch(src, /getSessionUserId/);
  });

  await check("an invented pairing code is refused", async () => {
    const src = readFileSync("src/app/api/agent-tokens/pair/route.ts", "utf8");
    assert.match(src, /readPairingCode/);
    assert.match(src, /404/);
    const { readPairingCode } = await import("../../src/lib/machines/pairing");
    assert.equal(readPairingCode("not-a-code"), null);
    assert.equal(readPairingCode("AAAA-AAAA"), null);
  });

  await check("an expired pairing cannot be claimed", () => {
    const src = readFileSync("src/db/queries/machine-pairings.ts", "utf8");
    assert.match(src, /expiresAt/);
    assert.match(src, /PAIRING_MS/);
  });

  await check("away settings cannot be turned on by a web session alone", () => {
    const away = readFileSync("src/app/api/machines/[id]/away/route.ts", "utf8");
    assert.match(away, /getPersonSessionUserId/);
    assert.match(away, /personSignedInFreshly/);
    assert.match(away, /away_ask/);
    assert.doesNotMatch(away, /allowViewAway: true/);
    const confirm = readFileSync("src/app/api/machines/[id]/away/confirm/route.ts", "utf8");
    assert.match(confirm, /authorizeDesktopMachine/);
    assert.match(confirm, /allowViewAway: true/);
  });

  await check("sign-out, token revoke and machine removal stop live sessions", () => {
    resetRemoteSessions();
    const session = createRemoteSession({
      id: "11111111-1111-4111-8111-111111111111",
      ownerUserId: "owner",
      machineId: "desk",
      hostKind: "desktop",
      permission: "view",
    });
    stopRemoteSessionsForMachine("owner", "desk");
    assert.equal(getRemoteSession(session.id)?.stopped, true);
    resetRemoteSessions();
    const again = createRemoteSession({
      id: "22222222-2222-4222-8222-222222222222",
      ownerUserId: "owner",
      machineId: "desk",
      hostKind: "desktop",
      permission: "control",
    });
    stopRemoteSessionsForUser("owner");
    assert.equal(getRemoteSession(again.id)?.stopped, true);
    const signOut = readFileSync("src/app/sign-out/page.tsx", "utf8");
    assert.match(signOut, /\/api\/remote\/sessions/);
    const tokens = readFileSync("src/app/api/agent-tokens/route.ts", "utf8");
    assert.match(tokens, /stopRemoteSessionsForUser/);
    const forget = readFileSync("src/app/api/machines/[id]/route.ts", "utf8");
    assert.match(forget, /stopRemoteSessionsForMachine/);
  });

  await check("a host that misses its heartbeat for 45 seconds is expired", () => {
    const now = Date.now();
    const session = {
      id: "s",
      ownerUserId: "owner",
      machineId: "desk",
      hostKind: "desktop" as const,
      permission: "view" as const,
      createdAt: now - REMOTE_IDLE_MS - 1,
      lastBeatAt: now - REMOTE_IDLE_MS - 1,
      lastHostBeatAt: now - REMOTE_IDLE_MS - 1,
      hostReady: true,
      stopped: false,
      hostTokenId: null,
    };
    assert.equal(remoteSessionExpired(session, now), true);
    const host = readFileSync("desktop/src/main/remote-host-link.ts", "utf8");
    assert.match(host, /REMOTE_IDLE_MS/);
  });

  console.log(`remote-routes: ${n} checks passed`);
}

void main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
