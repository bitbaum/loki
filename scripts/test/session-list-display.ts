/**
 * Earlier titles and end lines (R87b / R125 / R126).
 *
 * Run: npx tsx scripts/test/session-list-display.ts
 */
import assert from "node:assert/strict";
import {
  SESSION_END_REASON_UNKNOWN,
  earlierDistinguisher,
  earlierSessionStatus,
  humanSessionTitle,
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

check("real task prompts become a short title, not a cut-down prompt", () => {
  const cases: Array<[string, string, string]> = [
    [
      "Substrata",
      'Every substrata PR is red on one test: "no committed dataset"',
      "Every substrata PR is red on one test",
    ],
    [
      "Bitbaum",
      "Box operation for the studio, not a change to this project's code",
      "Box operation for the studio, not a change to this",
    ],
    [
      "Causius",
      'G, 2 Dec: Causius should be "more beautiful than any other site"',
      "Causius should be more beautiful than any other site",
    ],
  ];
  for (const [project, task, short] of cases) {
    const line = sessionDisplayTitle(project, task);
    assert.equal(line, `${project} · ${short}`);
    assert.doesNotMatch(line, /…/);
    assert.ok(humanSessionTitle(task, project).length <= 56);
  }
  assert.equal(
    sessionDisplayTitle(
      "Substrata",
      'Every substrata PR is red on one test: "no committed datase…',
    ),
    "Substrata · Every substrata PR is red on one test",
  );
});

check("a recorded end names when and why", () => {
  const status = earlierSessionStatus({
    ended: {
      tab: "causius",
      why: "over-memory",
      at: "2026-12-21T14:35:00.000Z",
      heldBytes: 10.8 * 1024 ** 3,
      capBytes: 7 * 1024 ** 3,
      unexpected: true,
    },
  });
  assert.match(status.reason, /Stopped by Loki at 14:35/);
  assert.match(status.reason, /10\.8 GB/);
  assert.equal(status.action, "Resume");
});

check("a legacy entry says the reason was not recorded and shows last activity", () => {
  const status = earlierSessionStatus({
    lastActivityAt: "2026-12-22T09:12:00.000Z",
  });
  assert.match(status.reason, new RegExp(SESSION_END_REASON_UNKNOWN));
  assert.match(status.reason, /last activity 09:12/);
  assert.doesNotMatch(status.reason, /Stopped by Loki|memory|crash|quota/i);
  assert.equal(status.action, "Resume");
});

check("two sessions with the same title can be told apart by folder", () => {
  assert.equal(
    earlierDistinguisher("/home/ubuntu/.loki/worktrees/causius/round-5"),
    "…/causius/round-5",
  );
  assert.equal(earlierDistinguisher("/home/ubuntu/dev/causius"), "…/dev/causius");
  assert.equal(earlierDistinguisher("Causius"), null);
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
