/**
 * A machine's code survives signing in: kept in the browser, given back once,
 * and not after the ten minutes a code is good.
 *
 *   npx tsx scripts/test/kept-pairing-code.ts
 */
import assert from "node:assert/strict";
import { codeInAddress, keepCode, takeCode } from "../../src/lib/compute/kept-code";

const store = new Map<string, string>();
(globalThis as { window?: unknown }).window = {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
};
const MINUTE = 60_000;

assert.equal(codeInAddress("#BCDF-2345"), "BCDF-2345");
for (const other of ["", "#top", "#bcdf-2345", "#BCDF-2345x"])
  assert.equal(codeInAddress(other), null, other);

assert.equal(takeCode(0), null, "nothing kept");
keepCode("BCDF-2345", 0);
assert.equal(takeCode(9 * MINUTE), "BCDF-2345");
assert.equal(takeCode(9 * MINUTE), null, "given back once");
keepCode("BCDF-2345", 0);
assert.equal(takeCode(11 * MINUTE), null, "too old");
store.set("loki:pair-code", "not json");
assert.equal(takeCode(0), null, "broken storage is no code");

(globalThis as { window?: unknown }).window = {
  get localStorage() {
    throw new Error("blocked");
  },
};
keepCode("BCDF-2345");
assert.equal(takeCode(), null, "a browser that keeps nothing");
console.log("kept-pairing-code: ok");
