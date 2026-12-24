// What a browser remembers about its own visits (lib/visitor-memory): one
// known word, and never less than what already happened.
import assert from "node:assert/strict";
import {
  afterVisit,
  forgetVisitor,
  readVisitor,
  rememberVisitor,
} from "../../src/lib/visitor-memory";

const kept = new Map<string, string>();
const store = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
};
Object.assign(globalThis, { localStorage: store, window: new EventTarget() });

assert.equal(readVisitor(store), null);
rememberVisitor("asked");
assert.equal(readVisitor(store), "asked");
rememberVisitor("listed");
// Asking again does not undo a confirmation; an account outranks both.
rememberVisitor("asked");
assert.equal(readVisitor(store), "listed");
assert.equal(afterVisit("listed", "account"), "account");
assert.equal(afterVisit("account", "asked"), "account");
// Deleting the address from the list forgets it here too.
forgetVisitor();
assert.equal(readVisitor(store), null);
// Something else under the key is nothing, and a refusing storage is nothing.
assert.equal(readVisitor({ getItem: () => "admin" }), null);
assert.equal(
  readVisitor({
    getItem: () => {
      throw new Error("blocked");
    },
  }),
  null,
);
console.log("visitor-memory: ok");
