// An owner letting a guest use the owner's AI subscription
// (lib/compute/subscription-sharing; redesign PRD 7.11 version 5.13, R12.9):
// off until the owner turns it on, after one plain warning, and not offered
// until the guest's environment has passed its attack tests.
import assert from "node:assert/strict";
import {
  GUEST_ENVIRONMENT_PROVEN,
  mayShareSubscription,
  sharingWarning,
  turnSharingOff,
  turnSharingOn,
} from "../../src/lib/compute/subscription-sharing";

const now = Date.parse("2026-12-11T02:10:00Z");

// The state the build ships in: the environment is not proven, so nothing is
// offered, whatever anyone has agreed to.
assert.equal(GUEST_ENVIRONMENT_PROVEN, false);
assert.equal(mayShareSubscription({ on: true, warnedAt: now }), false);
{
  const r = turnSharingOn(null, { readWarning: true, now });
  assert.equal(r.ok, false);
  assert.equal(r.consent.on, false);
  assert.match(r.why!, /has not passed its attack tests/);
}

// The warning names whose terms were read, and says so when none were.
assert.equal(
  sharingWarning({ id: "claude", name: "Claude Code" }),
  "Anthropic's terms do not allow sharing your Claude Code account with other people, and Anthropic could limit or close the account if you do (terms read 11 Dec 2026).",
);
assert.match(sharingWarning({ id: "codex", name: "Codex" }), /^OpenAI's terms do not allow/);
assert.match(sharingWarning({ id: "grok", name: "Grok" }), /^Loki has not read the terms for Grok/);

// With a proven environment (as a test only): off by default; on only after
// the warning; the warning is read once.
const proven = { environmentProven: true };
assert.equal(mayShareSubscription(null, true), false, "off until the owner turns it on");
{
  const unread = turnSharingOn(null, { readWarning: false, now, ...proven });
  assert.deepEqual(unread, {
    consent: { on: false, warnedAt: null },
    ok: false,
    why: "Read the warning first.",
  });
  const on = turnSharingOn(null, { readWarning: true, now, ...proven });
  assert.deepEqual(on, { consent: { on: true, warnedAt: now }, ok: true, why: null });
  assert.equal(mayShareSubscription(on.consent, true), true);
  // Off at once; the record that the warning was read stays.
  const off = turnSharingOff(on.consent);
  assert.deepEqual(off, { on: false, warnedAt: now });
  assert.equal(mayShareSubscription(off, true), false);
  // On again later: the warning is not asked for a second time ("once").
  const again = turnSharingOn(off, { readWarning: false, now: now + 5, ...proven });
  assert.deepEqual(again.consent, { on: true, warnedAt: now });
}
// A consent that claims to be on without the warning is not honoured.
assert.equal(mayShareSubscription({ on: true, warnedAt: null }, true), false);
console.log("subscription-sharing: ok");
