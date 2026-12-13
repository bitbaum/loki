// The runner's connection to the bridge never gives up (desktop/src/main/
// bridge-subscriber; G, 11 Dec 2026: keys and resizes typed in the browser
// were dropped for hours because one refused sign-in ended the connection
// for good while the machine went on reporting).
import assert from "node:assert/strict";
import fs from "node:fs";
import { BRIDGE_RETRY, nextBridgeRetryMs } from "../../desktop/src/main/bridge-subscriber";

// A dropped connection: 1s doubling to 30s, and it stays there.
let wait: number = BRIDGE_RETRY.firstMs;
const dropped: number[] = [];
for (let i = 0; i < 8; i++) dropped.push((wait = nextBridgeRetryMs(wait, "dropped")));
assert.deepEqual(dropped, [2000, 4000, 8000, 16000, 30000, 30000, 30000, 30000]);

// A refused token: slower, 15s doubling to 5 minutes, and never the end.
wait = BRIDGE_RETRY.firstMs;
const refused: number[] = [];
for (let i = 0; i < 8; i++) refused.push((wait = nextBridgeRetryMs(wait, "rejected")));
assert.deepEqual(refused, [15000, 30000, 60000, 120000, 240000, 300000, 300000, 300000]);
for (const ms of [...dropped, ...refused]) assert.ok(Number.isFinite(ms) && ms > 0);

// No answer ends the connection: the only thing that stops it is stop().
const source = fs.readFileSync("desktop/src/main/bridge-subscriber.ts", "utf8");
const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
assert.equal((code.match(/aborted = true/g) ?? []).length, 1, "only stop() ends it");
assert.doesNotMatch(code, /mode: 'disabled'/, "there is no state after which it stops trying");
assert.match(code, /statusCode === 401 \|\| res\.statusCode === 403[\s\S]{0,400}'rejected'/);
console.log("bridge-retry: ok");
