/**
 * Changing the address of an account (R15): only soon after signing in, never
 * without telling the address in use, and through AccountKit's verified change.
 *
 * Run: npx tsx scripts/test/email-change.ts
 */
import assert from "node:assert/strict";
import { isOpenSharedPath } from "../../src/lib/auth/shared/open-paths";
import { isRecentSession, lokiEmailChange } from "../../src/lib/auth/shared/email-change-plugin";
import { emailChangeAskedTemplate } from "../../src/lib/email";

assert.equal(isOpenSharedPath("/api/auth/change-email"), true);
assert.equal(isOpenSharedPath("/api/auth/verify-email"), true);
assert.equal(isOpenSharedPath("/api/auth/change-password"), false, "still one password writer");

const now = Date.parse("2026-12-24T12:00:00Z");
const QUARTER = 15 * 60;
assert.equal(isRecentSession(new Date(now - 60_000), QUARTER, now), true);
assert.equal(isRecentSession(new Date(now - QUARTER * 1000), QUARTER, now), false);
assert.equal(isRecentSession("not a date", QUARTER, now), false);

const { hooks } = lokiEmailChange();
for (const hook of [...(hooks?.before ?? []), ...(hooks?.after ?? [])]) {
  assert.equal(hook.matcher({ path: "/change-email" } as never), true);
  assert.equal(hook.matcher({ path: "/sign-in/email" } as never), false);
}

const mail = emailChangeAskedTemplate();
assert.match(mail.text, /change your password now/);
assert.match(mail.text, /\/settings/);

console.log("✓ email change");
process.exit(0);
