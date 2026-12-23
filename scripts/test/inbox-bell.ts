// The bell is the Inbox's count and its first lines (lib/inbox/bell;
// redesign PRD 6.2, sheets u-bell-*). Pure, and the wiring by its source.
import assert from "node:assert/strict";
import fs from "node:fs";
import { BELL_COUNTS, bellLines, bellTitle } from "../../src/lib/inbox/bell";
import { composeInboxList, type InboxItem } from "../../src/lib/inbox/list";

const now = Date.parse("2026-12-11T05:00:00Z");
const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();
const item = (
  id: string,
  group: InboxItem["group"],
  who: string,
  text: string,
  h: number,
): InboxItem => ({
  id,
  group,
  who,
  text,
  at: ago(h),
  action: "Open",
  href: `/x/${id}`,
});
const inbox = composeInboxList({
  items: [
    item("f1", "failed-runs", "Botsmann", "6 runs ran out of time.", 2),
    item("a1", "approvals", "hometownvalor.com", "Build request", 19 * 24),
    item(
      "s1",
      "suggested-fixes",
      "Loki",
      "Show your computer as online while its heartbeat is fresh",
      1,
    ),
    item("m1", "machines", "Loki Cloud", "Disk 97% full.", 0.5),
    item("r1", "visitor-reports", "Corner shop", "The hours are wrong.", 30),
    item("r2", "visitor-reports", "Corner shop", "A link is dead.", 40),
  ],
  now,
  clock: (t) => new Date(t).toISOString().slice(11, 16),
});

assert.equal(bellTitle(12), "12 need you");
assert.equal(bellTitle(1), "1 needs you");
assert.equal(bellTitle(0), "Nothing needs you");
assert.equal(bellTitle(null), "Needs you", "a count that could not be read is not shown as zero");
assert.equal(BELL_COUNTS, "The bell counts everything in the Inbox");

const { lines, more } = bellLines(inbox, 4);
assert.equal(lines.length, 4);
assert.equal(more, 2, "what is not shown is counted, behind Open Inbox");
// The Inbox's own order: its groups in their fixed order, older items last.
assert.deepEqual(
  lines.map((l) => l.id),
  ["r1", "r2", "f1", "s1"],
);
const byId = Object.fromEntries(bellLines(inbox, 10).lines.map((l) => [l.id, l]));
// One line each: who and what; then what kind and how long ago.
assert.equal(byId.f1!.title, "Botsmann · 6 runs ran out of time");
assert.match(byId.f1!.secondary, /^Failed run · /);
assert.match(byId.a1!.secondary, /^Approval · 19d ago$/);
assert.equal(byId.s1!.secondary, "Suggested fix · 1h ago");
// Red only for what is wrong now; the rest wait.
assert.deepEqual(Object.fromEntries(Object.values(byId).map((l) => [l.id, l.tone])), {
  r1: "warning",
  r2: "warning",
  f1: "negative",
  s1: "warning",
  m1: "negative",
  a1: "warning",
});
assert.equal(byId.f1!.href, "/x/f1", "a line opens where its decision is made");
assert.deepEqual(bellLines({ recent: [], older: [] }), { lines: [], more: 0 });

// ── The bell's badge is the Inbox's number, read once for every place ───────
const pill = fs.readFileSync("src/components/shell/NotificationsPill.tsx", "utf8");
assert.match(pill, /useInboxCount\(\)/);
assert.doesNotMatch(pill, /groupBell|splitBell/, "the badge no longer counts notifications");
const panel = fs.readFileSync("src/components/shell/NotificationPanel.tsx", "utf8");
assert.match(panel, /bellLines\(/);
assert.match(panel, /href="\/inbox"/);
console.log("inbox-bell: ok");
