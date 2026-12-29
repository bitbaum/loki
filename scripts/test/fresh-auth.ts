/**
 * Fresh authentication is a server stamp. The AccountKit session path uses
 * personSignedInFreshly: a fresh stamp passes, a stale one fails, a missing
 * one fails. A desktop-window handoff does not stamp. Sign-out clears it.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FRESH_SIGN_IN_MS } from "../../src/lib/session";
import { freshAuthHolds, interactiveSignInPath } from "../../src/lib/fresh-auth";

let n = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
};

async function main() {
  const now = Date.now();
  await check("a fresh stamp passes", () => {
    assert.equal(freshAuthHolds(new Date(now - 60_000), now), true);
  });
  await check("a stale stamp fails", () => {
    assert.equal(freshAuthHolds(new Date(now - FRESH_SIGN_IN_MS - 1), now), false);
  });
  await check("a missing stamp fails", () => {
    assert.equal(freshAuthHolds(null, now), false);
  });
  await check("a desktop-window handoff is not an interactive sign-in", () => {
    assert.equal(interactiveSignInPath("/loki/desktop-window"), false);
    assert.equal(interactiveSignInPath("/loki/token-session"), false);
    assert.equal(interactiveSignInPath("/sign-in/email"), true);
    assert.equal(interactiveSignInPath("/magic-link/verify"), true);
    assert.equal(interactiveSignInPath("/passkey/verify-authentication"), true);
    assert.equal(interactiveSignInPath("/callback/github"), true);
  });
  await check("an email code is an interactive sign-in", () => {
    assert.equal(interactiveSignInPath("/sign-in/email-otp"), true);
  });
  await check("setting a first password requires a fresh sign-in and does not stamp", () => {
    const route = readFileSync("src/app/api/me/password/route.ts", "utf8");
    assert.match(route, /personSignedInFreshly/);
    assert.equal(route.includes("stampFreshAuth"), false);
  });
  await check("the desktop window does not stamp", () => {
    const plugin = readFileSync("src/lib/auth/shared/desktop-window-plugin.ts", "utf8");
    assert.equal(plugin.includes("stampFreshAuth"), false);
  });

  console.log(`fresh-auth: ${n} checks passed`);
}

void main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
