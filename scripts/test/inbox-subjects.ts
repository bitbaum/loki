// What counts as a decision, and what a line is about (lib/inbox/subject,
// config/alert-types; R45, R147). Pure.
import assert from "node:assert/strict";
import { ALERT_TYPES, DECISION_ALERT_TYPES, alertDecides } from "../../src/config/alert-types";
import {
  alertSubjects,
  failureKey,
  noticeIsToldElsewhere,
  sessionKey,
  workKey,
} from "../../src/lib/inbox/subject";

// One project, however its name is written, and whichever lane worked on it.
assert.equal(workKey("Corner Shop"), workKey("corner-shop"));
assert.equal(workKey("corner-shop~1a2b3c4d"), workKey("corner-shop"));
assert.notEqual(workKey("corner-shop"), workKey("corner-shop-2"));
assert.notEqual(workKey("loki"), failureKey("loki"));
// Two lanes are two sessions.
assert.notEqual(sessionKey("loki"), sessionKey("loki~1a2b3c4d"));

// What only happened is not a decision; it stays in the bell.
for (const news of ["fix_live", "session_handoff", "pending_approvals", "new_feedback"]) {
  assert.equal(alertDecides(news, "urgent"), false, news);
}
assert.equal(alertDecides("fix_deploy_failed", "warning"), true);
assert.equal(alertDecides("session_ended_unexpectedly", "urgent"), true);
assert.equal(
  alertDecides("session_ended_unexpectedly", "warning"),
  false,
  "a session that was brought back by itself needs nobody",
);
assert.equal(alertDecides("a_type_nobody_raises", "urgent"), false);
for (const type of DECISION_ALERT_TYPES) {
  assert.equal(ALERT_TYPES[type].audience, "operator", `${type} is for the person`);
}

// A notice about something with a line of its own is not a second line.
assert.equal(noticeIsToldElsewhere({ key: "approval:1" }), true);
assert.equal(noticeIsToldElsewhere({ key: "escalation:loki" }), true);
assert.equal(noticeIsToldElsewhere({ key: "gave-up:loki" }), false);
assert.equal(noticeIsToldElsewhere({}), false);
assert.equal(noticeIsToldElsewhere(null), false);

assert.deepEqual(alertSubjects("run_escalation", { projectKey: "loki" }), [failureKey("loki")]);
assert.deepEqual(alertSubjects("session_needs_a_look", { tab: "loki" }), [sessionKey("loki")]);
assert.deepEqual(alertSubjects("run_escalation", null), []);
assert.deepEqual(alertSubjects("notice", { projectKey: "loki" }), []);
console.log("inbox-subjects: ok");
