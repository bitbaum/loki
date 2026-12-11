/**
 * "Send this page to Loki" on the server (lib/own-browser-page): each account
 * sees only its own page, for two hours; the extension's key is signed for one
 * account, expires, and fails when altered.
 */
import assert from "node:assert/strict";

import {
  OWN_PAGE_KEY_TTL_MS,
  OWN_PAGE_TTL_MS,
  OwnPageBody,
  forgetOwnPage,
  keepOwnPage,
  ownPageFor,
  ownPageKey,
  ownPageKeyUser,
} from "@/lib/own-browser-page";

// Read when a key is signed, not at import.
process.env.AUTH_SECRET = "test-secret-for-own-page";

const page = OwnPageBody.parse({
  url: "https://demo.example/menu",
  title: "Menu",
  image: "data:image/jpeg;base64,/9j/4AAQ",
});
const t0 = Date.parse("2026-12-08T02:00:00Z");
keepOwnPage("alice", page, t0);
assert.equal(ownPageFor("alice", t0 + 1000)?.url, "https://demo.example/menu");
assert.equal(ownPageFor("bob", t0 + 1000), null, "nobody else's page");
assert.equal(ownPageFor("alice", t0 + OWN_PAGE_TTL_MS + 1), null, "gone after two hours");
keepOwnPage("alice", page, t0);
forgetOwnPage("alice");
assert.equal(ownPageFor("alice", t0), null, "forgotten on request");

assert.ok(!OwnPageBody.safeParse({ ...page, url: "file:///etc/passwd" }).success, "web pages only");
assert.ok(
  !OwnPageBody.safeParse({ ...page, image: "data:image/png;base64,AAAA" }).success,
  "a JPEG",
);

const made = ownPageKey("alice", t0)!;
assert.equal(ownPageKeyUser(made.key, t0 + 1000), "alice");
assert.equal(ownPageKeyUser(made.key, t0 + OWN_PAGE_KEY_TTL_MS + 1), null, "expires");
assert.equal(
  ownPageKeyUser(made.key.replace("alice", "bob"), t0),
  null,
  "another account's id fails",
);
assert.equal(ownPageKeyUser(`${made.key.slice(0, -2)}xx`, t0), null, "an altered signature fails");
assert.equal(ownPageKeyUser("opk1.alice", t0), null);
assert.equal(ownPageKeyUser(null, t0), null);

console.log(
  "✓ own-browser-page: one account's page, two hours, a signed key that expires and resists change",
);
