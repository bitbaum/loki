/**
 * The operator's checklist tells the truth and never shows a value
 * (lib/admin/readiness.ts).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readiness } from "../../src/lib/admin/readiness";

const SECRET = "sk-very-secret-value";
const by = (env: Record<string, string>, mail = true) =>
  Object.fromEntries(readiness(env, { mailConfigured: mail }).map((r) => [r.id, r]));

// Nothing set: nothing is ready, and every missing name is said.
const none = by({}, false);
assert.equal(none.signups.ready, false);
assert.match(none.signups.summary, /LOKI_OPERATOR_USER_ID/);
assert.equal(none["own-keys"].ready, false);
assert.equal(none.frontier.ready, false);
assert.match(none.frontier.summary, /no frontier models/);
assert.equal(none.mail.ready, false);

// The door reads the exact value its gate reads: "1" is not open, "true" is.
const base = { LOKI_OPERATOR_USER_ID: "u", AUTH_SECRET: SECRET };
assert.equal(by({ ...base, LOKI_SIGNUPS_OPEN: "1" }).signups.on, false);
const open = by({ ...base, LOKI_SIGNUPS_OPEN: "true" }).signups;
assert.equal(open.ready && open.on, true);
assert.match(open.summary, /Anyone can make an account/);

// Payments: ready is not on. Both must be said apart, so "everything is set
// up" and "we take money" are never confused.
const pay = {
  ORANGECAT_WEBHOOK_SECRET: SECRET,
  ORANGECAT_PAY_URL_PERSONAL: "https://x",
  ORANGECAT_PAY_URL_PRO: "https://x",
  ORANGECAT_PAY_URL_TEAM: "https://x",
};
const closed = by(pay).bitcoin;
assert.equal(closed.ready, true);
assert.equal(closed.on, false);
assert.match(closed.summary, /Ready to switch on/);
assert.equal(by({ ...pay, LOKI_PAYMENTS_OPEN: "1" }).bitcoin.on, true);
assert.equal(by({ ORANGECAT_WEBHOOK_SECRET: SECRET }).bitcoin.ready, false);

// An optional line never blocks.
assert.equal(by({ GROQ_API_KEY: SECRET }).free.ready, true);

// NAMES, NEVER VALUES: nothing the checklist returns contains a value it read.
const all = JSON.stringify(
  readiness(
    {
      ...base,
      ...pay,
      GROQ_API_KEY: SECRET,
      BYOK_SEAL_SECRET: SECRET,
      OPENROUTER_MANAGEMENT_KEY: SECRET,
    },
    { mailConfigured: true },
  ),
);
assert.ok(!all.includes(SECRET), "a value leaked into the checklist");
assert.ok(!all.includes("https://x"), "a checkout address leaked into the checklist");

// It is on the operator's page, with the people list beside it.
const page = readFileSync("src/app/(app)/admin/[[...screen]]/page.tsx", "utf8");
assert.match(page, /<ReadinessList rails=\{rails\} \/>/);
assert.match(page, /<PeopleList people=\{people\} \/>/);
assert.match(page, /lokiBusiness\.mayOpen\(viewer\)\) notFound\(\)/, "still operator-only");
assert.match(
  readFileSync("src/lib/admin/adapter.ts", "utf8"),
  /mayOpen: \(viewer\) => isOperatorUser\(viewer\)/,
  "and the operator is who that is",
);

console.log("admin-readiness: ok");
