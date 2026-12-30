/**
 * Consent words for the same account and for another person.
 * A pronoun never fills a name slot.
 * Run: npx tsx scripts/test/remote-consent-copy.ts
 */
import assert from "node:assert/strict";
import { bannerLine, browserFromUserAgent, consentCopy } from "../../src/lib/remote-consent-copy";

const same = consentCopy({
  machineName: "G's laptop",
  permission: "view",
  sameAccount: true,
  requesterName: "You",
  viewerPlace: "g-latitude5420",
  viewerBrowser: "Firefox",
});
assert.equal(same.title, "Show this screen on your other computer?");
assert.equal(
  same.body,
  "Your Loki account is asking from g-latitude5420 (Firefox) to see G's laptop.",
);
assert.doesNotMatch(same.title, /\bYou\b/);
assert.doesNotMatch(same.body, /\bYou\b/);

const other = consentCopy({
  machineName: "G's laptop",
  permission: "view",
  sameAccount: false,
  requesterName: "Anna",
});
assert.equal(other.title, "Anna wants to see this screen");
assert.match(other.body, /^Anna /);

const control = consentCopy({
  machineName: "G's laptop",
  permission: "control",
  sameAccount: false,
  requesterName: "Anna",
});
assert.equal(control.title, "Anna wants to control this computer");

assert.equal(browserFromUserAgent("Mozilla/5.0 Firefox/128.0"), "Firefox");
assert.equal(
  bannerLine({ machineName: "G's laptop", permission: "view", sameAccount: true }, false),
  "Your other computer is viewing this computer",
);

console.log("remote-consent-copy: ok");
