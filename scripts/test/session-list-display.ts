/**
 * Earlier titles and end lines (R87b / R125 / R126 / R87d).
 *
 * Run: npx tsx scripts/test/session-list-display.ts
 */
import assert from "node:assert/strict";
import {
  SESSION_END_REASON_UNKNOWN,
  SESSION_FOLDER_UNKNOWN,
  earlierDistinguisher,
  earlierFolderLine,
  earlierNewestFirst,
  earlierSessionStatus,
  earlierWhen,
  humanSessionTitle,
  preferFullerTitle,
  sessionDisplayTitle,
} from "../../src/lib/session-list-display";
import { isBellAlert } from "../../src/lib/alerts/relevance";
import { alertRestatesListedSource, isSystemAlertType } from "../../src/config/alert-types";
import { readFileSync } from "node:fs";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const NOW = Date.parse("2026-12-22T12:00:00Z");

check("a brief that names a file is shown without the path", () => {
  const title = humanSessionTitle(
    "Causius round 5. Read /home/ubuntu/.loki/briefs/causius-round-5.md",
    "Causius",
  );
  assert.equal(title, "Causius round 5");
  assert.doesNotMatch(title, /\//);
});

check("a title that is only a path falls back to the project", () => {
  assert.equal(
    humanSessionTitle("/home/ubuntu/.loki/briefs/causius-round-5.md", "Causius"),
    "Causius",
  );
});

check("the list line is the project, then the human title", () => {
  assert.equal(
    sessionDisplayTitle("Causius", "Causius round 5. Read /home/ubuntu/.loki/briefs/x.md"),
    "Causius · Causius round 5",
  );
});

check("live truncated prompts become a 3-to-6-word summary, never a mid-word cut", () => {
  const cases: Array<[string, string, string]> = [
    ["Substrata", "Continue draft PR substrata#431 (branch", "Continue draft PR substrata#431"],
    [
      "Substrata",
      "Continue draft PR substrata#431 (branch feature/foo)",
      "Continue draft PR substrata#431",
    ],
    [
      "Bitbaum",
      "Box operation for the studio, not a change to this",
      "Box operation for the studio",
    ],
    [
      "Solon",
      "Finish Solon PR #704 law-change drafts with evidence",
      "Finish Solon PR #704 law-change drafts",
    ],
    [
      "Substrata",
      'Every substrata PR is red on one test: "no committed datase…',
      "Every substrata PR is red",
    ],
    [
      "Causius",
      'G, 2 Dec: Causius should be "more beautiful than any other…',
      "Causius should be more beautiful",
    ],
  ];
  for (const [project, task, short] of cases) {
    const line = sessionDisplayTitle(project, task);
    const words = humanSessionTitle(task, project).split(/\s+/);
    assert.equal(line, `${project} · ${short}`);
    assert.ok(words.length >= 3 && words.length <= 6, `${task} → ${words.join(" ")}`);
    assert.doesNotMatch(line, /…/);
    assert.doesNotMatch(humanSessionTitle(task, project), /\($/);
    for (const word of words) {
      assert.ok(task.includes(word) || short.includes(word), `whole word ${word}`);
    }
  }
});

check("a recovered prompt replaces a stored title that was cut short", () => {
  assert.equal(
    preferFullerTitle(
      "Continue draft PR substrata#431 (branch…",
      "Continue draft PR substrata#431 (branch feature/foo)",
    ),
    "Continue draft PR substrata#431 (branch feature/foo)",
  );
});

check("a recorded end names when and why", () => {
  const status = earlierSessionStatus(
    {
      ended: {
        tab: "causius",
        why: "over-memory",
        at: "2026-12-21T14:35:00.000Z",
        heldBytes: 10.8 * 1024 ** 3,
        capBytes: 7 * 1024 ** 3,
        unexpected: true,
      },
    },
    NOW,
  );
  assert.match(status.reason, /Stopped by Loki yesterday 15:35/);
  assert.match(status.reason, /10\.8 GB/);
  assert.equal(status.action, "Resume");
});

check("a legacy entry says the reason was not recorded and shows last activity", () => {
  const status = earlierSessionStatus(
    {
      lastActivityAt: "2026-12-22T09:12:00.000Z",
    },
    NOW,
  );
  assert.match(status.reason, new RegExp(SESSION_END_REASON_UNKNOWN));
  assert.match(status.reason, /last activity today 10:12/);
  assert.doesNotMatch(status.reason, /Stopped by Loki|memory|crash|quota/i);
  assert.equal(status.action, "Resume");
});

check("today, yesterday and a short date tell rows apart", () => {
  assert.equal(earlierWhen("2026-12-22T11:12:00.000Z", NOW), "today 12:12");
  assert.equal(earlierWhen("2026-12-21T14:35:00.000Z", NOW), "yesterday 15:35");
  assert.equal(earlierWhen("2026-12-18T09:00:00.000Z", NOW), "18 Dec 10:00");
});

check("two sessions with the same title can be told apart by folder", () => {
  assert.equal(
    earlierDistinguisher("/home/ubuntu/.loki/worktrees/causius/round-5"),
    "…/causius/round-5",
  );
  assert.equal(earlierDistinguisher("/home/ubuntu/dev/causius"), "…/dev/causius");
  assert.equal(earlierDistinguisher("Causius"), null);
  assert.equal(earlierFolderLine(null), SESSION_FOLDER_UNKNOWN);
  assert.equal(earlierFolderLine("/home/ubuntu/dev/causius"), "…/dev/causius");
});

check("Earlier lists the newest end first", () => {
  const rows = earlierNewestFirst([
    { id: "old", lastActivityAt: "2026-12-21T10:00:00.000Z" },
    {
      id: "new",
      ended: { at: "2026-12-22T11:00:00.000Z" },
      lastActivityAt: "2026-12-20T10:00:00.000Z",
    },
    { id: "mid", lastActivityAt: "2026-12-22T09:00:00.000Z" },
  ]);
  assert.deepEqual(
    rows.map((r) => r.id),
    ["new", "mid", "old"],
  );
});

check("the ended-session alert is for the person, the bell, and the Inbox", () => {
  assert.equal(isBellAlert({ type: "session_ended_unexpectedly" }), true);
  assert.equal(isSystemAlertType("session_ended_unexpectedly"), false);
  assert.equal(alertRestatesListedSource("session_ended_unexpectedly"), false);
  const inbox = readFileSync("src/lib/inbox/list-load.ts", "utf8");
  assert.match(inbox, /loadNeedsYouExtras/);
  assert.match(inbox, /group: "alerts"/);
  const extras = readFileSync("src/lib/needs-you-server.ts", "utf8");
  assert.match(extras, /session_ended_unexpectedly/);
  const runtime = readFileSync("src/app/api/control/runtime-state/route.ts", "utf8");
  assert.match(runtime, /alertUnexpectedSessionEnds/);
});

console.log(`session-list-display: ${n} checks ok`);
