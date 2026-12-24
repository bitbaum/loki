// A profile is private until its owner makes it public (lib/profile-visibility;
// redesign PRD R24), on the page and wherever a name links to it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { profileView, publicProfileHref } from "../../src/lib/profile-visibility";

const hidden = { id: "a", profilePublic: false };
const open = { id: "a", profilePublic: true };
assert.equal(profileView(hidden, null), "hidden");
assert.equal(profileView(hidden, "b"), "hidden");
assert.equal(profileView(hidden, "a"), "owner");
assert.equal(profileView(open, null), "visitor");
assert.equal(profileView(open, "a"), "owner");

assert.equal(publicProfileHref({ username: "maria", profilePublic: true }), "/u/maria");
assert.equal(publicProfileHref({ username: "maria", profilePublic: false }), null);
assert.equal(publicProfileHref({ username: " ", profilePublic: true }), null);

const read = (file: string) => readFileSync(join(__dirname, "../..", file), "utf8");
// Private by default for every new account.
assert.match(
  read("src/db/schema/users.ts"),
  /profilePublic: boolean\("profile_public"\)\.default\(false\)\.notNull\(\)/,
);
// The switch reaches the row: the route takes it and the query writes it.
assert.match(read("src/app/api/me/route.ts"), /profilePublic: z\.boolean\(\)\.optional\(\)/);
assert.match(
  read("src/db/queries/users.ts"),
  /patch\.profilePublic !== undefined && \{ profilePublic: patch\.profilePublic \}/,
);
// The shared picture of a link says nothing about a private profile either.
assert.match(read("src/app/u/[username]/opengraph-image.tsx"), /!user\?\.profilePublic/);
console.log("profile-visibility: ok");
