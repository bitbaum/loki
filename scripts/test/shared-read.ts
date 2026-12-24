// One answer for everyone who asks at nearly the same moment (lib/shared-read).
import assert from "node:assert/strict";
import { sharedRead } from "../../src/lib/shared-read";

async function main() {
  let clock = 0;
  let loads = 0;
  const load = async () => ++loads;
  const read = sharedRead<number>({ ttlMs: 100, maxKeys: 2, now: () => clock });

  // Asked twice at once: read once.
  assert.deepEqual(await Promise.all([read("a", load), read("a", load)]), [1, 1]);
  clock = 99;
  assert.equal(await read("a", load), 1, "kept while it is good");
  clock = 100;
  assert.equal(await read("a", load), 2, "then read again");
  // After a decision the kept answer is not used, and the new one is kept.
  assert.equal(await read("a", load, true), 3);
  assert.equal(await read("a", load), 3);
  // One account's answer is never another's.
  assert.equal(await read("b", load), 4);

  // An older read that lands late does not replace the newer answer.
  let finishOld!: (n: number) => void;
  const old = read("c", () => new Promise<number>((r) => (finishOld = r)));
  const fresh = await read("c", async () => 50, true);
  finishOld(49);
  assert.equal(await old, 49);
  assert.equal(fresh, 50);
  assert.equal(await read("c", load), 50);

  // A failure is told to who asked, and not kept.
  const failing = sharedRead<number>({ ttlMs: 100, maxKeys: 2, now: () => clock });
  await assert.rejects(failing("a", async () => Promise.reject(new Error("down"))));
  assert.equal(await failing("a", async () => 7), 7);
  // Nor is an answer with a part missing.
  const picky = sharedRead<number>({ ttlMs: 100, maxKeys: 2, keep: (n) => n > 1 });
  assert.equal(await picky("a", async () => 1), 1);
  assert.equal(await picky("a", async () => 2), 2);
  console.log("shared-read: ok");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
