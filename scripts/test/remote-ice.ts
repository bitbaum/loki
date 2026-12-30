/**
 * TURN credentials are short-lived when a secret is set, and absent otherwise.
 * Run: npx tsx scripts/test/remote-ice.ts
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { iceServersForSession } from "../../src/lib/remote-ice";

const plain = iceServersForSession({});
assert.equal(plain.length, 1);
assert.match(plain[0]?.urls ?? "", /^stun:/);

const now = 1_700_000_000_000;
const minted = iceServersForSession(
  { LOKI_TURN_URL: "turn:relay.example:3478", LOKI_TURN_SECRET: "secret" },
  now,
);
const turn = minted.find((server) => server.urls.startsWith("turn:"));
assert.ok(turn?.username && turn.credential);
const expiry = Number(turn.username.split(":")[0]);
assert.equal(expiry, Math.floor(now / 1000) + 600);
assert.equal(turn.credential, createHmac("sha1", "secret").update(turn.username).digest("base64"));
assert.equal(JSON.stringify(minted).includes("secret"), false);

console.log("remote-ice: ok");
