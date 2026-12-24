/**
 * Inviting from the waitlist asks first and says how many mails go out.
 * Run: npx tsx scripts/test/waitlist-invite-words.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  inviteCount,
  inviteQuestion,
  inviteResult,
  readyToInvite,
} from "../../src/lib/waitlist-invite-words";

assert.equal(readyToInvite({ confirmed: 7, invited: 3 }), 4);
assert.equal(readyToInvite({ confirmed: 0, invited: 1 }), 0);

assert.equal(inviteCount("3", 4, 20), 3);
for (const bad of ["", "0", "-1", "2.5", "1e1", "5", "abc"])
  assert.equal(inviteCount(bad, 4, 20), null, `"${bad}" is not a number to send`);
assert.equal(inviteCount("21", 100, 20), null, "never more than one hour allows");

assert.equal(inviteQuestion(1).title, "Send 1 mail?");
assert.equal(inviteQuestion(5).title, "Send 5 mails?");
assert.match(inviteQuestion(5).body, /^The 5 people who have waited longest/);

assert.equal(inviteResult({ invited: 5, notSent: 0, stopped: false }), "5 people invited.");
assert.match(inviteResult({ invited: 0, notSent: 0, stopped: false }), /No mail was sent/);
assert.match(
  inviteResult({ invited: 0, notSent: 2, stopped: false }),
  /^No mail was sent\. 2 people/,
);
assert.match(inviteResult({ invited: 2, notSent: 1, stopped: true }), /1 person .* keeps .* limit/);

// The first button and Enter only ask; the one call that sends hangs on the
// button inside the question.
const source = readFileSync("src/components/admin/InviteFromWaitlist.tsx", "utf8");
assert.equal(source.split('postJson("/api/invitations"').length, 2, "one place sends");
assert.equal(source.match(/\bsend\(/g)?.length, 2, "send() is declared once and called once");
const [form, modal] = source.split("<Modal");
assert.match(modal!, /void send\(asking\)/, "sending needs the question on screen");
assert.doesNotMatch(form!.slice(form!.indexOf("return (")), /send\(/, "the form never sends");

console.log("waitlist-invite-words: ok");
