// Perks: add fields, expiry, capacity, never redeem.
import assert from "node:assert/strict";
import {
  parsePerkDraft,
  perkAdvice,
  perkCountsAsCapacity,
  perkExpired,
  presentPerk,
  type Perk,
} from "../../src/lib/compute/perks";

const draft = parsePerkDraft({
  provider: "Anthropic",
  gives: "One Claude Fable limit reset",
  expiresAt: "2027-03-31",
  cost: "Free",
});
assert.ok(!("error" in draft));
assert.equal("error" in parsePerkDraft({ provider: "x" }), true);
assert.equal(
  (parsePerkDraft({ gives: "x", expiresAt: "2027-01-01", cost: "Free" }) as { error: string })
    .error,
  "Name the company.",
);

assert.equal(perkExpired("2026-12-01T00:00:00Z", new Date("2026-12-23T00:00:00Z")), true);
assert.equal(perkExpired("2027-03-31T00:00:00Z", new Date("2026-12-23T00:00:00Z")), false);

const held: Perk = {
  id: "1",
  provider: "Anthropic",
  gives: "One Claude Fable limit reset",
  expiresAt: "2027-03-31T00:00:00Z",
  cost: "Free",
  source: "manual",
  sourceDetail: "Added by hand",
  readAt: "2026-12-23T00:00:00Z",
  state: "held",
};
const expired = presentPerk({ ...held, expiresAt: "2026-12-01T00:00:00Z" }, new Date("2026-12-23"));
assert.equal(expired.state, "expired");
assert.equal(perkCountsAsCapacity(held, new Date("2026-12-23")), true);
assert.equal(perkCountsAsCapacity(expired, new Date("2026-12-23")), false);

const save = perkAdvice([held], "2026-12-24T07:00:00Z", new Date("2026-12-23T12:00:00Z"));
assert.match(save ?? "", /Keep/);
assert.match(save ?? "", /will not redeem/);

const use = perkAdvice(
  [{ ...held, expiresAt: "2026-12-31T00:00:00Z", gives: "OpenAI Pro offer" }],
  "2027-03-01T00:00:00Z",
  new Date("2026-12-23T12:00:00Z"),
);
assert.match(use ?? "", /expires/);
assert.match(use ?? "", /will not redeem/);

assert.equal(perkAdvice([], null), null);

console.log("compute-perks: ok");
