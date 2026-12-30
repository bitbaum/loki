/**
 * Walk fixes: stream mapping for two monitors, LUKS readings, and a re-pair
 * that must not leave a second row for the same hostname.
 * Run: npx tsx scripts/test/remote-walk-fixes.ts
 */
import assert from "node:assert/strict";
import { diskEncryptedFromReadings } from "../../src/lib/machines/disk-encryption";
import { staleMachineIds } from "../../src/lib/machines/retire-duplicate";
import { chosenStream, streamPoint } from "../../src/lib/remote-pointer";

const primary = { width: 1920, height: 1080, x: 0, y: 0 };
const second = { width: 1280, height: 1024, x: 1920, y: 0 };
const picked = chosenStream([primary, second], 1);
assert.ok(picked);
assert.equal(picked.width, 1280);
assert.equal(picked.height, 1024);

// A 2x picture of the second monitor still maps to that monitor's pixels.
const mapped = streamPoint(2560, 2048, { width: 2560, height: 2048 }, picked);
assert.deepEqual(mapped, { x: 1279, y: 1023 });
const origin = streamPoint(0, 0, { width: 2560, height: 2048 }, picked);
assert.deepEqual(origin, { x: 0, y: 0 });
// Using the primary size for the second monitor would be the old bug.
assert.notEqual(streamPoint(1280, 0, { width: 1280, height: 1024 }, primary)?.x, 1279);

assert.equal(diskEncryptedFromReadings({ lsblkTypes: ["disk", "part", "crypt"] }), true);
assert.equal(
  diskEncryptedFromReadings({ lsblkTypes: ["disk", "part"], dmUuids: ["CRYPT-LUKS2-abc"] }),
  true,
);
assert.equal(diskEncryptedFromReadings({ lsblkTypes: ["disk"], dmUuids: [] }), false);
assert.equal(diskEncryptedFromReadings({}), null);

assert.deepEqual(
  staleMachineIds(
    [
      { machineId: "old", name: "g-latitude5420" },
      { machineId: "new", name: "g-latitude5420" },
    ],
    "g-latitude5420",
    "new",
  ),
  ["old"],
);

console.log("remote-walk-fixes: ok");
