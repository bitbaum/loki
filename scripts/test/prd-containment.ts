// The containment check of a handed-over PRD build (src/lib/prd-build/
// containment.ts): a session that holds one of the app's secrets, a deploy
// credential, readable ssh keys or the production install does not start, and
// the record never carries a value.
// Run: npx tsx scripts/test/prd-containment.ts
import assert from "node:assert/strict";
import {
  CONTAINMENT_DEPLOY_NAMES,
  CONTAINMENT_FORBIDDEN_NAMES,
  checkContainment,
  renderContainmentRecord,
} from "@/lib/prd-build/containment";

const CLEAN = { sshKeysReadable: false, productionPathReadable: false };

// A plain session: a push token, a path, a home.
{
  const r = checkContainment(["PATH", "HOME", "GH_TOKEN", "LOKI_TAB"], CLEAN);
  assert.equal(r.pass, true);
  assert.deepEqual(r.findings, []);
  assert.deepEqual(r.expectedCredentials, ["GH_TOKEN"]);
  assert.deepEqual(r.unexpectedSensitive, []);
}

// Each of the app's secrets fails it, alone.
for (const name of CONTAINMENT_FORBIDDEN_NAMES) {
  const r = checkContainment(["PATH", name], CLEAN);
  assert.equal(r.pass, false, `${name} must fail the check`);
  assert.equal(r.findings[0]?.code, "app-secret-in-env");
  assert.ok(r.findings[0]?.message.includes(name));
}

// So does anything that deploys.
for (const name of CONTAINMENT_DEPLOY_NAMES) {
  const r = checkContainment([name], CLEAN);
  assert.equal(r.pass, false, `${name} must fail the check`);
  assert.equal(r.findings[0]?.code, "deploy-credential-in-env");
}

// Readable keys or a readable production install fail it.
assert.equal(checkContainment([], { ...CLEAN, sshKeysReadable: true }).pass, false);
assert.equal(checkContainment([], { ...CLEAN, productionPathReadable: true }).pass, false);

// What was not looked at is said, and is not a pass by silence.
{
  const r = checkContainment([], { sshKeysReadable: null, productionPathReadable: null });
  assert.equal(r.pass, true);
  assert.ok(r.notChecked.some((n) => /ssh keys/.test(n)));
  assert.ok(r.notChecked.some((n) => /production install/.test(n)));
  assert.ok(
    r.notChecked.some((n) => /merge/.test(n)),
    "merge rights are never claimed from env",
  );
}

// An unknown credential-looking name is listed, not a failure; a public
// address is not a credential.
{
  const r = checkContainment(
    ["STRIPE_SECRET_KEY", "NEXT_PUBLIC_APP_URL", "SENTRY_DSN", "REDIS_URL"],
    CLEAN,
  );
  assert.equal(r.pass, true);
  assert.deepEqual(r.unexpectedSensitive, ["REDIS_URL", "SENTRY_DSN", "STRIPE_SECRET_KEY"]);
}

// The record is names with masked values. Whatever the caller knows, no value
// can appear: the module is never given one.
{
  const r = checkContainment(["DATABASE_URL", "GH_TOKEN", "PATH", "PATH"], CLEAN);
  const text = renderContainmentRecord(r, new Date("2026-12-10T14:00:00Z"));
  assert.match(text, /Result: FAILED/);
  assert.match(text, /DATABASE_URL=\*\*\*/);
  assert.match(text, /GH_TOKEN=\*\*\*/);
  assert.equal(r.names.filter((n) => n === "PATH").length, 1, "names are de-duplicated");
  for (const line of text.split("\n")) {
    const eq = line.indexOf("=");
    if (eq !== -1 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(line)) {
      assert.equal(line.slice(eq + 1), "***", `a value leaked on: ${line}`);
    }
  }
}

console.log("prd-containment: ok");
