/** Run: npx tsx scripts/test/keep-and-refresh.ts */
import assert from "node:assert/strict";
import { keepAndRefresh } from "@/lib/keep-and-refresh";

async function main() {
  let clock = 0;
  let reads = 0;
  let next: () => Promise<string | null> = async () => `v${reads}`;
  const read = () => {
    reads++;
    return next();
  };
  const get = keepAndRefresh<string>({ freshMs: 10, keepMs: 100, max: 2, now: () => clock });
  const settle = () => new Promise((r) => setTimeout(r, 0));

  assert.deepEqual(await Promise.all([get("a", read), get("a", read)]), ["v1", "v1"]);
  assert.equal(reads, 1, "two callers share one read");
  clock = 5;
  assert.equal(await get("a", read), "v1");
  assert.equal(reads, 1, "fresh: not read again");

  clock = 20;
  assert.equal(await get("a", read), "v1", "older: answered at once");
  await settle();
  assert.equal(await get("a", read), "v2", "and read again behind it");

  clock = 40;
  next = async () => null;
  await get("a", read);
  await settle();
  next = async () => {
    throw new Error("no answer");
  };
  assert.equal(await get("a", read), "v2", "a failed read replaces nothing");
  await settle();

  clock = 200;
  await assert.rejects(get("a", read), "too old: the caller waits, and hears of the failure");

  next = async () => "x";
  await get("b", read);
  await get("c", read);
  const before = reads;
  clock = 201;
  await get("a", read);
  assert.equal(reads, before + 1, "the oldest was let go");
  console.log("keep-and-refresh: ok");
}
void main();
