/**
 * Who opens the private zone (Skif DLE-24 B1, S4 decided 2026-12-07):
 * a person with no PIN works normally (no forced PIN setup); a session opened
 * with an agent's token and the public demo account never open it, and never
 * reach a PIN route as a person.
 *
 * The rule is pure (lib/private-zone-block.ts); the route wiring is checked
 * from source, because /api/auth/* runs outside the proxy and one
 * getSessionUserId() there is the whole hole.
 * Run: npx tsx scripts/test/private-zone-block.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { privateZoneBlockFor } from "@/lib/private-zone-block";
import type { SessionCaller } from "@/lib/session";
import { handlePinVerify } from "@/lib/pin-handlers";

// lib/session imports the db module; it connects lazily, never here.
process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
let passed = 0;
async function check(label: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

const USER = "00000000-0000-4000-8000-00000000000a";

async function main() {
  const { getPersonSessionUserId } = await import("@/lib/session");
  await check("a person with no PIN is not blocked", () => {
    assert.equal(privateZoneBlockFor({ isDemo: false, viaToken: false }), null);
  });
  await check("a token-opened session is always blocked", () => {
    assert.equal(privateZoneBlockFor({ isDemo: false, viaToken: true }), "token");
  });
  await check("the demo account is always blocked", () => {
    assert.equal(privateZoneBlockFor({ isDemo: true, viaToken: false }), "demo");
  });

  await check("a token session is not a person for the PIN routes", async () => {
    const token: SessionCaller = { userId: USER, viaToken: true };
    const person: SessionCaller = { userId: USER, viaToken: false };
    assert.equal(await getPersonSessionUserId(async () => token), null);
    assert.equal(await getPersonSessionUserId(async () => person), USER);
  });

  await check(
    "no PIN: verify answers unconfigured and opens nothing (no forced setup)",
    async () => {
      const r = await handlePinVerify({
        userId: USER,
        body: { pin: "123456" },
        origin: { ip: null, userAgent: null },
        deps: {
          getHash: async () => null,
          verify: async () => true,
          allow: () => true,
          audit: async () => {},
        },
      });
      assert.equal(r.status, 200);
      assert.notEqual(r.verified, true);
    },
  );

  const pinRoutes = ["src/app/api/auth/pin/route.ts", "src/app/api/auth/pin/setup/route.ts"];
  for (const file of pinRoutes) {
    await check(`${file}: every handler takes a PERSON session and refuses the closed`, () => {
      const src = read(file);
      assert.ok(!/getSessionUserId\(\)/.test(src), "getSessionUserId() counts a token session");
      const handlers = src.match(/export async function (GET|POST|DELETE)/g) ?? [];
      const persons = src.match(/await getPersonSessionUserId\(\)/g) ?? [];
      assert.ok(handlers.length > 0);
      assert.equal(persons.length, handlers.length);
    });
  }
  await check("PIN setup (POST and DELETE) refuses the demo and token sessions", () => {
    const src = read("src/app/api/auth/pin/setup/route.ts");
    assert.equal((src.match(/getPrivateZoneBlock\(userId\)/g) ?? []).length, 2);
  });
  await check("the API guard and the page gates consult the block first", () => {
    const src = read("src/lib/private-zone.ts");
    for (const fn of ["guardPrivateZoneApi", "isPrivateZoneUnlocked", "isPrivateZoneLocked"]) {
      const body = src.slice(src.indexOf(`export async function ${fn}`));
      const firstLines = body.split("\n").slice(0, 3).join("\n");
      assert.match(firstLines, /getPrivateZoneBlock\(userId\)/, fn);
    }
  });
  await check("the forced pin-setup-required gate is gone", () => {
    assert.ok(!read("src/lib/private-zone.ts").includes("pin-setup-required"));
    assert.ok(!read("src/lib/pin-handlers.ts").includes("pin-setup-required"));
  });

  console.log(`\n${passed} passed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
