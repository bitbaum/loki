/**
 * Token and machine key files are private: the directory is 0700 and each
 * file is 0600. An existing loose file is tightened when it is read.
 * Run: npx tsx scripts/test/token-file-modes.ts
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "loki-token-"));
process.env.HOME = home;

async function main() {
  const { saveToken, loadToken, tokenDir, tokenPath } =
    await import("../../desktop/src/main/token-store");

  mkdirSync(tokenDir, { recursive: true });
  writeFileSync(tokenPath, "ck_loose\n");
  chmodSync(tokenDir, 0o755);
  chmodSync(tokenPath, 0o644);
  assert.equal(loadToken(), "ck_loose");
  assert.equal(statSync(tokenDir).mode & 0o777, 0o700);
  assert.equal(statSync(tokenPath).mode & 0o777, 0o600);

  assert.equal(saveToken("ck_new").ok, true);
  assert.equal(statSync(tokenDir).mode & 0o777, 0o700);
  assert.equal(statSync(tokenPath).mode & 0o777, 0o600);

  console.log("token-file-modes: ok");
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
