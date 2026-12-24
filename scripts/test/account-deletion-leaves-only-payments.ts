/**
 * What is still there once an account is deleted for good (R15): the record of
 * its payments, without its person, and rows that belong to somebody else.
 * A new table that would outlive its person has to be named here, or it fails.
 *
 * Run: npx tsx scripts/test/account-deletion-leaves-only-payments.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";
import * as schema from "../../src/db/schema";
import {
  deletionConfirmWord,
  paymentRecordsCutoff,
  PAYMENT_RECORDS_KEPT_YEARS,
} from "../../src/lib/account/deletion";

const KEPT = {
  "oc_billing_grants.user_id": "a payment, kept for the books without its person",
};
const SOMEBODY_ELSES = {
  "invitations.used_by": "the inviter's",
  "project_invitations.accepted_by": "the project owner's",
  "site_feedback.live_approved_by": "the project owner's",
  "site_feedback.reporter_user_id": "the project owner's",
  "site_versions.created_by": "the site owner's",
  "studio_requests.builder_user_id": "the requester's",
  "loki_key_reservations.user_id": "Loki's own count of what its key spent",
  "cloud_offer_prices.changed_by": "Loki's own price, in force whoever set it",
  "plan_settings.created_by": "Loki's own price, in force whoever set it",
  "server_switches.changed_by": "Loki's own switch, in force whoever set it",
};

const outlive: string[] = [];
for (const value of Object.values(schema)) {
  if (!(value instanceof PgTable)) continue;
  const table = getTableConfig(value);
  for (const fk of table.foreignKeys) {
    const ref = fk.reference();
    if (getTableConfig(ref.foreignTable as PgTable).name !== "users") continue;
    if (fk.onDelete !== "set null") continue;
    for (const column of ref.columns) outlive.push(`${table.name}.${column.name}`);
  }
}
assert.deepEqual(
  outlive.sort(),
  [...Object.keys(KEPT), ...Object.keys(SOMEBODY_ELSES)].sort(),
  "only payments, and other people's rows, outlive an account",
);

// Nothing on a payment says whose it was once the account is off it.
const payment = getTableConfig(schema.ocBillingGrants).columns.map((c) => c.name);
assert.deepEqual(payment.sort(), [
  "amount_btc",
  "created_at",
  // How many months of AI time the pass has given: a count, not a person.
  "engine_periods_given",
  "engine_wanted",
  "expires_at",
  "external_id",
  "id",
  "period_days",
  "plan",
  "user_id",
]);

// The waitlist is kept by address, so no foreign key clears it.
const users = readFileSync(new URL("../../src/db/queries/users.ts", import.meta.url), "utf8");
assert.match(users, /\.delete\(waitlistEntries\)/, "the waitlist entry goes with the account");

const now = new Date("2036-12-24T00:00:00Z");
assert.equal(
  paymentRecordsCutoff(now).getUTCFullYear(),
  now.getUTCFullYear() - PAYMENT_RECORDS_KEPT_YEARS,
);

assert.equal(deletionConfirmWord({ username: "ada", email: "ada@example.test" }), "ada");
assert.equal(deletionConfirmWord({ username: "", email: "ada@example.test" }), "ada@example.test");
assert.equal(deletionConfirmWord({}), "");

console.log("✓ a deleted account leaves only its payments");
