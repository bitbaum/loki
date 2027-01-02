// State honesty for a session: `online` means the PTY is up now (the runner's
// own list), `builder` is the one it runs on, and a prompt or a peek for a tab
// nobody runs is a 409 `session-ended` with what to do, not a queued 200.
// Run: npx tsx scripts/test/session-ended.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tabAlive } from "@/lib/run-status";
import { SESSION_ENDED_CODE, sessionEndedBody } from "@/lib/session-ended";
import { shapeSessionRow } from "@/lib/integrations/orangecat-sessions";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const runner = { openTabs: ["loki", "Heidi~aaaa1111"], observedAt: new Date() };

check("tabAlive: listed is up, missing is gone, a stale or absent report is unknown", () => {
  assert.equal(tabAlive("Heidi~aaaa1111", runner, true), true);
  assert.equal(
    tabAlive("heidi~AAAA1111", runner, true),
    true,
    "case and punctuation do not matter",
  );
  assert.equal(tabAlive("Heidi~b1d5bd70", runner, true), false, "the lane closed");
  assert.equal(tabAlive("Heidi~b1d5bd70", runner, false), null, "stale: cannot tell");
  assert.equal(tabAlive("Heidi~b1d5bd70", null, true), null, "no report: cannot tell");
});

check("the 409 body names the code, the tab and what to do", () => {
  const send = sessionEndedBody("Heidi~b1d5bd70", "send");
  assert.equal(send.code, SESSION_ENDED_CODE);
  assert.equal(send.code, "session-ended");
  assert.equal(send.ok, false);
  assert.match(send.error, /Heidi~b1d5bd70/);
  assert.match(send.error, /not queued/);
  assert.match(send.nextStep, /fresh run|dispatch/i);
  assert.match(sessionEndedBody("x", "peek").error, /no screen/);
});

const presence = { cloud: true, local: true, any: true };
check("what the open session does now outranks the run that closed before it", () => {
  const run = {
    id: "50744182",
    state: "failed",
    label: "Failed",
    reason: "It never reached an agent.",
    task: "x",
    track: "The agent never started.",
    prUrl: null,
    lastProgressAt: null,
  };
  const base = {
    project: "loki",
    builderPref: null,
    presence,
    agentAlive: true,
    transcriptAt: null,
  };
  const now = { state: "working" as const, label: "Working", reason: null };
  const row = shapeSessionRow({ ...base, run, now });
  assert.deepEqual(
    [row.state, row.label, row.reason, row.track],
    ["working", "Working", null, null],
  );
  assert.equal(shapeSessionRow({ ...base, run }).state, "failed", "nothing newer: the run says it");
  assert.equal(shapeSessionRow({ ...base, run: null, now }).state, "working", "no run of its own");
  const reads = readFileSync("src/lib/session-reads.ts", "utf8");
  assert.match(reads, /openSessionOf\(\{/, "the list asks the index's rule, not one of its own");
});

check("online is the PTY, builder is where it runs", () => {
  const base = { project: "Heidi", builderPref: null, presence, run: null, transcriptAt: null };
  const up = shapeSessionRow({ ...base, agentAlive: true, channel: "cloud" });
  assert.equal(up.online, true);
  assert.equal(up.builder, "cloud", "the builder the session is on, not null for 'no preference'");
  const gone = shapeSessionRow({ ...base, agentAlive: false, channel: "local" });
  assert.equal(gone.online, false, "a finished lane is not online while a builder is connected");
  assert.equal(gone.builder, "local");
  assert.equal(
    shapeSessionRow({ ...base, agentAlive: null }).online,
    false,
    "unknown is not online",
  );
});

check("tab-inject and peek-tab ask the one question before queueing", () => {
  const inject = readFileSync("src/app/api/control/tab-inject/route.ts", "utf8");
  const peek = readFileSync("src/app/api/control/peek-tab/route.ts", "utf8");
  // A lane tab is planned by the session index (deliver, resume in place,
  // refuse while asking, or session-ended); any other unregistered tab asks
  // the runner's own list.
  assert.match(inject, /if \(!project && isDerivedRunTab\(tab\)\) \{[\s\S]*?planLaneSteer\(/);
  assert.match(
    inject,
    /else if \(!project\) \{[\s\S]*?if \(await tabHasEnded\(userId, tab\)\) return sessionEndedResponse\(tab, "send"\)/,
  );
  assert.ok(
    inject.indexOf("planLaneSteer(") < inject.indexOf("enqueueInjectCommand(userId"),
    "a lane is planned before anything is queued",
  );
  assert.ok(
    inject.indexOf("tabHasEnded(userId") < inject.indexOf("enqueueInjectCommand(userId"),
    "before the bare inject is queued",
  );
  assert.ok(
    inject.indexOf("tabHasEnded(userId") <
      inject.indexOf(
        "recordTabDispatch({\n    userId,\n    tab,\n    project,\n    adapter,\n    customPrompt: prompt,\n    resolvedPrompt: promptToSend,\n    promptLabel,\n    prdBuild,\n  });",
      ),
    "and before a run is recorded for a prompt that goes nowhere",
  );
  assert.ok(peek.indexOf("tabHasEnded(") < peek.indexOf("enqueuePendingCommand({"));
});

console.log(`session-ended: ${n} checks ok`);
