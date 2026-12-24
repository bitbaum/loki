/** Adding a machine by a short code: what a code is, and what it never is. */
import assert from "node:assert/strict";
import {
  newPairingCode,
  newPairingSecret,
  pairingHash,
  pairingName,
  readPairingCode,
} from "../../src/lib/machines/pairing";

const codes = new Set(Array.from({ length: 500 }, newPairingCode));
assert.equal(codes.size, 500);
for (const code of codes) {
  assert.match(code, /^[BCDFGHJKMNPQRSTVWXZ2-9]{4}-[BCDFGHJKMNPQRSTVWXZ2-9]{4}$/);
  assert.equal(readPairingCode(code), code);
  assert.equal(readPairingCode(` ${code.toLowerCase().replace("-", " ")} `), code);
}
for (const wrong of ["", "BCDF", "BCDF-GHJ", "BCDF-GHJKM", "BCDF-GHJ0", "BCDF-GHJA"])
  assert.equal(readPairingCode(wrong), null, wrong);

assert.match(newPairingSecret(), /^pair_[0-9a-f]{64}$/);
assert.notEqual(newPairingSecret(), newPairingSecret());
assert.match(pairingHash("x"), /^[0-9a-f]{64}$/);

assert.equal(pairingName("g-latitude5420"), "g-latitude5420");
assert.equal(pairingName("a\u202eb\n<b>x</b>"), "a b b x b");
assert.equal(pairingName(" \n "), "A computer");
assert.equal(pairingName("x".repeat(200)).length, 60);
console.log("machine-pairing: ok");
