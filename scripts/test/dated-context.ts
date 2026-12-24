// Dated context (lib/context/dated; redesign PRD R21.1): the dates on every
// line, "may be stale" for what was neither changed nor reviewed for a month,
// and reviewed being separate from changed. Pure.
import assert from "node:assert/strict";
import {
  STALE_AFTER_DAYS,
  datedLine,
  datedNote,
  lastConfirmedAt,
  mayBeStale,
} from "../../src/lib/context-packet/dated";
import { cutAtLine } from "../../src/lib/context-packet/cut";

const ZURICH = "Europe/Zurich";
const now = Date.parse("2026-12-10T22:40:00Z");
const june = "2026-06-27T12:02:00Z";
const yesterday = "2026-12-09T08:00:00Z";

// The Loki profile on 10 Dec: most fields last changed on 27 June.
assert.equal(mayBeStale({ changedAt: june, reviewedAt: null }, now), true);
assert.equal(
  datedLine("Repository", "g-but/cockpit", { changedAt: june, reviewedAt: null }, now, ZURICH),
  "- Repository: g-but/cockpit (changed 27 Jun 2026, 14:02; may be stale)",
);
// The same moment on another person's clock.
assert.equal(
  datedNote({ changedAt: june, reviewedAt: null }, now, "America/New_York"),
  "changed 27 Jun 2026, 08:02; may be stale",
);
// Changed yesterday: dated, not stale.
assert.equal(
  datedNote({ changedAt: yesterday, reviewedAt: null }, now, ZURICH),
  "changed 9 Dec 2026, 09:00",
);
// Reviewed is separate from changed: the text is as old as it was, and it is
// no longer marked, because someone confirmed it.
const reviewed = { changedAt: june, reviewedAt: "2026-12-10T22:40:00Z" };
assert.equal(mayBeStale(reviewed, now), false);
assert.equal(
  datedNote(reviewed, now, ZURICH),
  "changed 27 Jun 2026, 14:02; reviewed 10 Dec 2026, 23:40",
);
assert.equal(lastConfirmedAt(reviewed), Date.parse("2026-12-10T22:40:00Z"));
// A review older than the last change adds nothing to say.
assert.equal(
  datedNote({ changedAt: yesterday, reviewedAt: june }, now, ZURICH),
  "changed 9 Dec 2026, 09:00",
);
// A review from long ago goes stale again.
assert.equal(mayBeStale({ changedAt: june, reviewedAt: "2026-08-01T00:00:00Z" }, now), true);
// No date at all cannot vouch for itself.
assert.equal(
  datedNote({ changedAt: null, reviewedAt: null }, now, ZURICH),
  "not dated; may be stale",
);
// The edge: exactly the limit is not yet stale; a day more is.
const DAY = 24 * 3_600_000;
const at = (days: number) => new Date(now - days * DAY).toISOString();
assert.equal(mayBeStale({ changedAt: at(STALE_AFTER_DAYS), reviewedAt: null }, now), false);
assert.equal(mayBeStale({ changedAt: at(STALE_AFTER_DAYS + 1), reviewedAt: null }, now), true);
// The owner sets the limit.
assert.equal(mayBeStale({ changedAt: at(10), reviewedAt: null }, now, 7), true);

// Cut to a budget at a line's end, and said; within the budget nothing changes.
assert.equal(cutAtLine("one\ntwo", 9), "one\ntwo");
const cut = cutAtLine(Array.from({ length: 40 }, (_, i) => `- line ${i} is whole`).join("\n"), 200);
assert.ok(cut.length <= 200);
assert.match(cut, /is whole\n\(More project context was left out/);
console.log("dated-context: ok");
