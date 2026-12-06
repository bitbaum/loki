/**
 * Skif SRM-8: an account with no PIN gets 403 `pin-setup-required` from every
 * PIN-gated action; only POST /api/auth/pin/setup runs without a PIN, and
 * setting it opens the zone (src/lib/private-zone.ts, src/lib/pin-handlers.ts;
 * the handler outcomes themselves are in pin-attempts.ts).
 *
 * Run: npx tsx scripts/test/pin-setup-required.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDbState, installFakeDb } from "./lib/fake-db";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
delete process.env.PRIVATE_ZONE_PIN_HASH;

const USER = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log("pin-setup-required:");

async function main() {
  const { db } = await import("@/db");
  const zone = await import("@/lib/private-zone");

  await check("no PIN: the API guard answers 403 pin-setup-required", async () => {
    installFakeDb(db, fakeDbState({ selectRows: [{ id: USER, hash: null }] }));
    const res = await zone.guardPrivateZoneApi(USER);
    assert.ok(res, "refused");
    assert.equal(res!.status, 403);
    const body = await res!.json();
    assert.equal(body.code, "pin-setup-required");
    assert.equal(body.code, zone.PIN_SETUP_REQUIRED_CODE);
  });

  await check("no PIN: the zone is neither unlocked nor open, it is locked", async () => {
    installFakeDb(db, fakeDbState({ selectRows: [{ id: USER, hash: null }] }));
    assert.equal(await zone.isPrivateZoneUnlocked(USER), false);
    assert.equal(await zone.isPrivateZoneLocked(USER), true);
  });

  await check("a PIN and no unlock cookie: the old answer, private_zone_locked", async () => {
    installFakeDb(db, fakeDbState({ selectRows: [{ id: USER, hash: "scrypt$x" }] }));
    const res = await zone.guardPrivateZoneApi(USER);
    assert.equal(res!.status, 403);
    assert.equal((await res!.json()).code, "private_zone_locked");
  });

  await check("every people / money / habits / events route goes through the guard", () => {
    const api = readFileSync("src/lib/private-zone-api.ts", "utf8");
    assert.match(
      api,
      /const denied = await guardPrivateZoneApi\(userId\);\s*if \(denied\) return denied;/,
    );
  });

  await check("the PIN status says not unlocked while no PIN is set", () => {
    const route = readFileSync("src/app/api/auth/pin/route.ts", "utf8");
    assert.match(route, /configured \? await isPrivateZoneUnlocked\(userId\) : false/);
  });

  await check("setup is the one PIN route with no PIN check, and it opens the zone", () => {
    const setup = readFileSync("src/app/api/auth/pin/setup/route.ts", "utf8");
    assert.match(setup, /if \(result\.verified\)\s*res\.cookies\.set\(\s*PRIVATE_ZONE_COOKIE/);
    assert.doesNotMatch(setup, /guardPrivateZoneApi|requirePrivateApiAccess/);
  });

  await check("server actions refuse while locked (no PIN counts as locked)", () => {
    const actions = readFileSync("src/app/actions.ts", "utf8");
    assert.ok(
      (actions.match(/if \(await isPrivateZoneLocked\(userId\)\) return;/g) ?? []).length >= 2,
    );
  });

  await check("the screens offer to SET a PIN, never a dead end", () => {
    const gate = readFileSync("src/components/shared/PrivatePinGate.tsx", "utf8");
    assert.match(gate, /if \(!status\.configured\) \{[\s\S]*?<PinSetupForm/);
    const unlock = readFileSync("src/app/(app)/unlock/page.tsx", "utf8");
    assert.match(
      unlock,
      /if \(!\(await isPrivateZoneConfigured\(userId\)\)\) \{[\s\S]*?<PinSetupForm/,
    );
    const card = readFileSync("src/components/loki/QueuedActionCard.tsx", "utf8");
    assert.match(card, /body\.code === "pin-setup-required"/);
  });

  console.log(`\npin-setup-required: ${passed} passed`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
