// The marketplace's rules: what may be listed, what it costs, who can do what
// next, and that a stranger never learns an address or a computer's name.
import assert from "node:assert/strict";
import {
  actsFor,
  chf,
  computerProblem,
  factRows,
  factsLine,
  lengthAllowed,
  lengthChoices,
  lengthWords,
  listingProblem,
  machineFacts,
  orangeCatPage,
  priceWords,
  publicName,
  readListing,
  shownState,
  totalRappen,
  type ListingInput,
} from "../../src/lib/compute/market";
import type { SealReport } from "../../src/lib/guest-work/contract";
import { MACHINE_ONLINE_MS } from "../../src/lib/machines/identity";

const now = Date.UTC(2026, 11, 24);
const free = { unit: "free", rappen: 0 } as const;
const hourly = { unit: "hour", rappen: 250 } as const;
const daily = { unit: "day", rappen: 2000 } as const;

// Money and time.
assert.equal(chf(2000), "CHF 20");
assert.equal(chf(205), "CHF 2.05");
assert.deepEqual([free, hourly, daily].map(priceWords), [
  "Free",
  "CHF 2.50 an hour",
  "CHF 20 a day",
]);
assert.equal(lengthWords(1), "1 hour");
assert.equal(lengthWords(48), "2 days");
assert.equal(totalRappen(free, 5), 0);
assert.equal(totalRappen(hourly, 5), 1250);
assert.equal(totalRappen(daily, 72), 6000);
assert.equal(lengthAllowed(hourly, 5, 4), false, "past the limit");
assert.equal(lengthAllowed(hourly, 1.5, 4), false);
assert.equal(lengthAllowed(daily, 30, 72), false, "a day is a whole day");
assert.deepEqual(lengthChoices(daily, 72), [24, 48, 72]);
assert.deepEqual(lengthChoices(hourly, 3), [1, 2, 3], "the limit itself is offered");

// The way to pay is an OrangeCat page and nothing else.
assert.equal(orangeCatPage(" https://orangecat.ch/anna "), "https://orangecat.ch/anna");
assert.ok(orangeCatPage("https://www.orangecat.ch/p/1"));
for (const bad of [
  "http://orangecat.ch/anna",
  "https://orangecat.ch",
  "https://orangecat.ch.example.com/anna",
  "https://evil.example/orangecat.ch",
  "https://orangecat.ch@evil.example/a",
  "https://me:pw@orangecat.ch/a",
  "https://orangecat.ch:8443/a",
  "https://loki.orangecat.ch/a",
  "javascript:alert(1)",
  "anna",
])
  assert.equal(orangeCatPage(bad), null, bad);

// A listing.
const input: ListingInput = {
  title: " Big PC ",
  goodFor: "Images",
  maxHours: 24,
  price: hourly,
  payUrl: "https://orangecat.ch/anna",
};
const why = (over: Partial<ListingInput>) => {
  const read = readListing({ ...input, ...over });
  return read.ok ? null : read.why;
};
assert.equal(why({}), null);
const lent = readListing({ ...input, price: { unit: "free", rappen: 900 } });
assert.ok(lent.ok);
assert.deepEqual([lent.value.title, lent.value.price, lent.value.payUrl], ["Big PC", free, null]);
assert.match(why({ title: "a" })!, /title/);
assert.match(why({ maxHours: 721 })!, /30 days/);
assert.match(why({ price: daily, maxHours: 30 })!, /whole days/);
assert.match(why({ price: { unit: "hour", rappen: 0 } })!, /price/);
assert.match(why({ payUrl: "https://example.com/pay" })!, /OrangeCat/);

const ready = { goodFor: "Images", price: hourly, payUrl: input.payUrl, blocked: false };
assert.equal(listingProblem(ready), null);
assert.match(listingProblem({ ...ready, payUrl: null })!, /OrangeCat page/);
assert.equal(listingProblem({ ...ready, price: free, payUrl: null }), null);
assert.match(listingProblem({ ...ready, blocked: true })!, /Loki paused/);

// The computer: one plain reason, or none.
const on = new Date(now - 60_000);
const sealed: SealReport = { ready: true, check: on.getTime(), at: on.toISOString() };
const machine = {
  machineId: "abcdefgh1234",
  channel: "local",
  lastSeenAt: new Date(now),
  guestsOnAt: on as Date | null,
  guestSeal: sealed as SealReport | null,
};
const problem = (over: Partial<typeof machine>, open = true) =>
  computerProblem({ ...machine, ...over }, open, now);
assert.equal(problem({}), null);
assert.match(computerProblem(null, true, now)!, /not on your account/);
assert.match(problem({ channel: "cloud" })!, /not your own/);
assert.match(problem({ machineId: "legacy:local" })!, /too old/);
assert.match(problem({ lastSeenAt: new Date(now - MACHINE_ONLINE_MS - 1) })!, /not been seen/);
assert.match(problem({}, false)!, /cannot take/);
assert.match(problem({ guestsOnAt: null })!, /Turn on/);
assert.match(problem({ guestSeal: null })!, /getting the sealed room ready/);
assert.ok(problem({ guestSeal: { ...sealed, check: 1 } }), "an old report proves nothing");
assert.match(problem({ guestSeal: { ...sealed, ready: false, why: "system" } })!, /Linux/);

// The facts are built field by field: no computer name can slip in.
const facts = machineFacts({
  hostname: "annas-desk",
  platform: "linux",
  cpus: 16,
  memTotalMb: 65_536,
  gpus: [{ name: "NVIDIA GeForce RTX 3060", memoryMb: null }],
});
assert.doesNotMatch(JSON.stringify(facts), /annas-desk/);
assert.equal(factsLine(facts), "64 GB memory · 16 cores", "no card a guest cannot use");
assert.deepEqual(
  factRows(facts).map((r) => r.label),
  ["Graphics", "Memory", "Processor", "System"],
  "a disk that was not reported is left out",
);
assert.deepEqual(factRows(machineFacts(null)), []);
assert.equal(publicName({ name: "anna@example.test", username: null }), "Someone on Loki");
assert.equal(publicName({ name: "a@b.test", username: "anna" }), "anna");

// Who can do what next.
assert.deepEqual(actsFor("owner", "asked"), ["accept", "decline"]);
assert.deepEqual(actsFor("owner", "accepted"), ["paid", "decline"]);
assert.deepEqual(actsFor("guest", "asked"), ["withdraw"]);
assert.deepEqual(actsFor("guest", "active"), ["end"]);
for (const over of ["declined", "withdrawn", "ended"] as const)
  assert.deepEqual([...actsFor("owner", over), ...actsFor("guest", over)], []);

const ask = { state: "active", priceUnit: "hour", endsAt: new Date(now + 1), shareRevoked: false };
assert.equal(shownState(ask, now), "active");
assert.equal(shownState({ ...ask, endsAt: new Date(now) }, now), "ended", "its time is up");
assert.equal(shownState({ ...ask, shareRevoked: true }, now), "ended", "ended on Compute");
assert.equal(shownState({ ...ask, state: "starting" }, now), "accepted");
assert.equal(shownState({ ...ask, state: "starting", priceUnit: "free" }, now), "asked");

console.log("market-rules: ok");
