// The Inbox's list (lib/inbox/list, redesign PRD 6.3): groups in a fixed
// order, the last two weeks first, older items apart, one count. Pure.
import assert from "node:assert/strict";
import {
  INBOX_RECENT_MS,
  INBOX_GROUPS,
  composeInboxList,
  machineCareItems,
  failedRunItems,
  settledWork,
  inboxAge,
  type InboxItem,
  waitingSessionItems,
} from "../../src/lib/inbox/list";
import { failureKey, workKey } from "../../src/lib/inbox/subject";

const now = Date.parse("2026-12-10T20:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();
const H = 3_600_000;
const D = 24 * H;
const item = (over: Partial<InboxItem> & Pick<InboxItem, "id" | "group">): InboxItem => ({
  who: "Loki",
  text: "Something to decide.",
  at: ago(H),
  action: "Open",
  href: "/inbox",
  ...over,
});

// Ages, in the fewest words.
assert.equal(inboxAge(ago(20_000), now), "just now");
assert.equal(inboxAge(ago(25 * 60_000), now), "25m ago");
assert.equal(inboxAge(ago(H), now), "1h ago");
assert.equal(inboxAge(ago(9 * H), now), "9h ago");
assert.equal(inboxAge(ago(3 * D), now), "3d ago");
assert.equal(inboxAge("nonsense", now), "");

const list = composeInboxList({
  now,
  items: [
    item({ id: "fix:1", group: "suggested-fixes", at: ago(H) }),
    item({ id: "run:1", group: "failed-runs", at: ago(2 * H) }),
    item({ id: "report:1", group: "visitor-reports", who: "Francesco Tarallo", at: ago(5 * D) }),
    item({ id: "report:2", group: "visitor-reports", at: ago(3 * D) }),
    item({ id: "approval:1", group: "approvals", at: ago(30 * 60_000) }),
    item({ id: "old:1", group: "visitor-reports", who: "hometownvalor.com", at: ago(19 * D) }),
    item({ id: "bad", group: "approvals", at: "nonsense" }),
  ],
});
// One count, and what it is made of.
assert.equal(list.total, 6);
assert.equal(
  list.headline,
  "6 decisions wait for you: 5 from the last 2 weeks, 1 older. Each line is one.",
);
// Groups in the fixed order, only the ones with something in them.
assert.deepEqual(
  list.recent.map((g) => [g.label, g.rows.length]),
  [
    ["Approvals", 1],
    ["Visitor reports", 2],
    ["Failed runs", 1],
    ["Suggested fixes", 1],
  ],
);
// Newest first inside a group.
assert.deepEqual(
  list.recent[1]!.rows.map((r) => [r.id, r.age]),
  [
    ["report:2", "3d ago"],
    ["report:1", "5d ago"],
  ],
);
// Older than two weeks: apart, and said to be old.
assert.deepEqual(
  list.older.map((r) => [r.id, r.age, r.old]),
  [["old:1", "19d ago", true]],
);
assert.equal(INBOX_RECENT_MS, 14 * D);

// Headlines at the edges.
assert.equal(composeInboxList({ items: [], now }).headline, "Nothing needs you.");
assert.equal(
  composeInboxList({ items: [item({ id: "a", group: "approvals" })], now }).headline,
  "1 decision waits for you. Each line is one.",
);
assert.match(
  composeInboxList({ items: [item({ id: "a", group: "approvals", at: ago(20 * D) })], now })
    .headline,
  /^1 decision waits for you, all older than 2 weeks/,
);

// Failed runs: one line per project; a success since then clears them.
const run = (projectKey: string, outcome: string | null, hoursAgo: number) => ({
  id: `${projectKey}-${hoursAgo}`,
  projectKey,
  intent: "custom",
  outcome,
  startedAt: new Date(now - hoursAgo * H),
  finishedAt: new Date(now - hoursAgo * H + 600_000),
});
const failed = failedRunItems(
  [
    run("botsmann", "timeout", 1),
    run("botsmann", "timeout", 2),
    run("botsmann", "hang", 3),
    run("botsmann~1a2b3c4d", "error", 4), // another lane of the same project
    run("loki", "error", 4),
    run("loki", "success", 5),
    run("loki", "error", 6), // before the success: history
    run("heidi", "success", 1),
    run("heidi", "timeout", 2), // before the success: history
    run("evig", "partial", 1), // not a failure
  ],
  (key) => key[0]!.toUpperCase() + key.slice(1),
);
assert.deepEqual(
  failed.map((f) => [f.who, f.text, f.action]),
  [
    [
      "Botsmann",
      "3 runs ran out of time, 1 run stopped partway. Run it again or put it away.",
      "Decide",
    ],
    ["Loki", "1 run stopped partway. Run it again or put it away.", "Decide"],
  ],
);
assert.equal(failed[0]!.href, "/terminal?tab=botsmann");
assert.equal(failed[0]!.failed!.runIds.length, 4, "putting it away puts all of them away");

// A failure that was put away is answered: its line goes, and neither the
// blocked project nor the alert about it takes its place.
{
  const away = [{ ...run("shop", "error", 2), dismissed: true }, run("shop", "error", 5)];
  assert.deepEqual(
    failedRunItems(away, (k) => k),
    [],
  );
  const blocked = item({ id: "project:shop", group: "projects", about: [workKey("Shop")] });
  const alert = item({ id: "alert:e", group: "alerts", about: [failureKey("shop")] });
  const settled = settledWork(away);
  assert.equal(composeInboxList({ items: [blocked, alert], now, settled }).total, 0);
  // It failed again since: a new decision.
  const again = [run("shop", "error", 1), ...away];
  assert.equal(failedRunItems(again, (k) => k)[0]!.failed!.runIds.length, 1);
  assert.deepEqual(settledWork(again), []);
  assert.deepEqual(settledWork([run("shop", "success", 1), ...away]), []);
}

// One failed job is one line: not also the project it blocked and the alert.
{
  const blocked = item({ id: "project:b", group: "projects", about: [workKey("Botsmann")] });
  const flagged = item({ id: "project:f", group: "projects", who: "Botsmann" });
  const escalation = item({ id: "alert:e", group: "alerts", about: [failureKey("botsmann")] });
  const other = item({ id: "alert:o", group: "alerts" });
  const one = composeInboxList({ now, items: [escalation, blocked, flagged, other, ...failed] });
  assert.deepEqual(
    one.recent.flatMap((g) => g.rows).map((r) => r.id),
    ["runs:botsmann", "runs:loki", "project:f", "alert:o"],
    "a hole someone flagged is its own subject; the blocked project and the alert are not",
  );
  assert.equal(one.total, 4);
  // Nothing else speaks for it: the blocked project stays.
  assert.equal(composeInboxList({ now, items: [blocked, escalation] }).total, 2);
}
// A machine that crossed a limit is one Inbox line (PRD 7.3.1 point 4): only
// what needs attention now, one line per machine, its most pressing.
{
  const items = machineCareItems(
    [
      {
        channel: "local",
        name: "g-latitudee7470",
        lastSeen: "2026-12-10T08:55:00Z",
        care: [
          { level: "warn", text: "Swap 70% used" },
          {
            level: "bad",
            text: "Disk 97% full, 6.7 GB free · read 08:55 · see what is taking space.",
          },
          { level: "bad", text: "A second bad thing" },
        ],
      },
      // Worth knowing is not a decision: no line.
      {
        channel: "cloud",
        name: "bitbaum",
        lastSeen: null,
        care: [{ level: "warn", text: "Load is high" }],
      },
      { channel: "cloud", name: null, lastSeen: null, care: [] },
    ],
    "2026-12-10T09:00:00Z",
  );
  assert.deepEqual(items, [
    {
      id: "machine:local",
      group: "machines",
      who: "g-latitudee7470",
      text: "Disk 97% full, 6.7 GB free · read 08:55 · see what is taking space.",
      at: "2026-12-10T08:55:00Z",
      action: "Open",
      href: "/compute",
    },
  ]);
  // A full disk Loki can clean is freed from the line itself (R0.6): the list
  // of what goes is made for that one computer, and only for who may clean it.
  const GB = 1024 ** 3;
  const full = {
    channel: "local",
    name: "studio-pc",
    computer: "c0ffee00-1111",
    lastSeen: "2026-12-10T08:55:00Z",
    disk: { totalBytes: 233 * GB, freeBytes: 2.5 * GB },
    care: [{ level: "bad" as const, text: "Disk 99% full", action: "clean" }],
  };
  const [line] = machineCareItems([full], "2026-12-10T09:00:00Z", () => true);
  assert.equal(
    line!.text,
    "The disk is nearly full: 2.5 GB free of 233 GB. When it is full, the work on it stops.",
  );
  assert.equal(line!.action, "Free up space");
  assert.deepEqual(line!.cleanup, { machine: "local", computer: "c0ffee00-1111" });
  // Programs a stopped job left running have their own line and press (R958).
  const left = {
    count: 7,
    name: "Brave",
    memoryMb: 2100,
    cpuHours: 1.9,
    since: "2026-12-06T09:00:00Z",
  };
  const both = machineCareItems([{ ...full, forgotten: left }], "2026-12-10T09:00:00Z", () => true);
  assert.equal(both.length, 2, "the disk is still said");
  assert.equal(
    both[0]!.text,
    "7 copies of Brave without a window run and nothing uses them, the oldest for 4 days. They hold 2.1 GB of memory and used 1.9 hours of processor time.",
  );
  assert.deepEqual(both[0]!.cleanup, {
    machine: "local",
    computer: "c0ffee00-1111",
    only: "program",
  });
  assert.deepEqual(machineCareItems([{ ...full, care: [], forgotten: left }], ""), []);
  const [others] = machineCareItems([{ ...full, channel: "cloud" }], "", (m) => m === "local");
  assert.equal(others!.cleanup, undefined, "a shared machine is its operator's to clean");
  assert.equal(others!.action, "Open");
  const [cut] = machineCareItems(
    [
      {
        ...full,
        care: [{ level: "bad" as const, text: "Not connected", action: null }, ...full.care],
      },
    ],
    "",
    () => true,
  );
  assert.equal(cut!.cleanup, undefined, "nothing sent to it would arrive");
  // It is listed last, under its own heading.
  const withMachine = composeInboxList({ items, now });
  assert.equal(withMachine.total, 1);
  assert.deepEqual(
    [...withMachine.recent.map((g) => g.label), ...(withMachine.older.length ? ["Older"] : [])].at(
      -1,
    ),
    withMachine.older.length ? "Older" : "Compute",
  );
  assert.equal(INBOX_GROUPS.at(-1)!.id, "machines");
}

// The decision panel beside the list (PRD 6.3) reads the whole text, the
// reason and the approval's id from the row: composing must not drop them.
{
  const withPanel = composeInboxList({
    now,
    items: [
      item({
        id: "approval:a1",
        group: "approvals",
        detail: "The whole message.",
        reason: "Nothing arrived.",
        actionId: "a1",
      }),
    ],
  });
  const row = withPanel.recent[0]!.rows[0]!;
  assert.equal(row.detail, "The whole message.");
  assert.equal(row.reason, "Nothing arrived.");
  assert.equal(row.actionId, "a1");
}

// Flagged projects and the person's alerts are decisions too (PRD 6.3, R8:
// what only the old front door counted). They are lines in the Inbox, in their
// own groups between Studio requests and Compute, and they are in its count.
{
  const withBoth = composeInboxList({
    now,
    items: [
      item({ id: "approval:a", group: "approvals" }),
      item({ id: "project:p1", group: "projects", who: "Corner shop", urgent: true }),
      item({ id: "alert:l1", group: "alerts", who: "Loki" }),
      item({ id: "machine:cloud", group: "machines" }),
    ],
  });
  assert.equal(withBoth.total, 4, "the count includes projects and alerts");
  assert.deepEqual(
    withBoth.recent.map((g) => g.id),
    ["approvals", "projects", "alerts", "machines"],
    "their place in the fixed order",
  );
  const project = withBoth.recent.find((g) => g.id === "projects")!.rows[0]!;
  assert.equal(project.urgent, true, "an urgent project keeps its flag for the dot");
  assert.equal(INBOX_GROUPS.find((g) => g.id === "projects")!.label, "Projects that need you");
}
// A session stopped at a question on its screen waits for the person (R56);
// one that works, or waits for CI, does not.
{
  const session = {
    id: "cloud:loki~1234abcd",
    projectKey: "loki",
    title: "Fix the header",
    providerName: "Codex",
    state: "waiting",
    waitingReason: "permission",
    lastOutputAt: "2026-12-21T09:00:00.000Z",
    openUrl: "https://loki.example/terminal?project=loki~1234abcd",
  };
  const read = "2026-12-21T10:00:00.000Z";
  const items = waitingSessionItems(
    [
      session,
      { ...session, id: "b", state: "working", waitingReason: "ci" },
      { ...session, id: "c", state: "working", waitingReason: null },
    ],
    (name) => name.toUpperCase(),
    read,
  );
  assert.equal(items.length, 1);
  assert.equal(items[0]!.group, "approvals");
  assert.equal(items[0]!.who, "LOKI");
  assert.equal(items[0]!.text, "Codex asks for your permission to go on.");
  assert.equal(items[0]!.at, session.lastOutputAt);
  assert.equal(items[0]!.href, "/terminal?project=loki~1234abcd");
}
console.log("inbox-list: ok");
