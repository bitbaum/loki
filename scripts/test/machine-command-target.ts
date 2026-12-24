// What is asked of one computer is answered by that computer (R109, R915),
// and an id that is not this account's sends nothing.
//
// Run: npx tsx scripts/test/machine-command-target.ts
import assert from "node:assert/strict";
import { ComputerId, commandTarget } from "../../src/lib/machines/command-target";

const owned = new Map([
  ["u1", "aaaaaaaa-1"],
  ["u2", "bbbbbbbb-2"],
]);
const own = async (userId: string, id: string) => (owned.get(userId) === id ? { id } : null);

async function main() {
  assert.deepEqual(await commandTarget("u1", "local", "aaaaaaaa-1", own), {
    channel: "local",
    machineId: "aaaaaaaa-1",
  });
  assert.equal(
    await commandTarget("u1", "local", "bbbbbbbb-2", own),
    null,
    "another account's computer is refused",
  );
  assert.equal(await commandTarget("u1", "cloud", "aaaaaaaa-1", own), null);
  assert.deepEqual(await commandTarget("u1", "cloud", undefined, own), { channel: "cloud" });
  assert.deepEqual(await commandTarget("u1", "local", undefined, own), { channel: "local" });
  assert.equal(ComputerId.safeParse("../../etc").success, false);
  assert.equal(ComputerId.safeParse(undefined).success, true);
  console.log("machine-command-target: ok");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
