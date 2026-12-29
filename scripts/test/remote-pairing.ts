/**
 * A machine key is minted only after a person says yes to a pairing code.
 * An account token cannot mint one, and a client-chosen id is not enough.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

check("no route lets an account token mint a machine key", () => {
  assert.equal(existsSync("src/app/api/agent/pair/key/route.ts"), false);
  const tokens = readFileSync("src/app/api/agent-tokens/route.ts", "utf8");
  assert.doesNotMatch(tokens, /bindMachineKey|machineKey|machineId/);
  const mint = readFileSync("src/components/desktop/FleetRunnerAutoMint.tsx", "utf8");
  assert.doesNotMatch(mint, /machineKey|saveMachineKey/);
});

check("pairing issues the machine id on the server after a person's yes", () => {
  const pair = readFileSync("src/db/queries/machine-pairings.ts", "utf8");
  assert.match(pair, /randomUUID\(\)/);
  assert.match(pair, /newMachineKey\(\)/);
  assert.doesNotMatch(pair, /issueKeyForExistingMachine|bindMachineKey/);
  const desktop = readFileSync("src/app/api/agent-tokens/desktop/route.ts", "utf8");
  assert.match(desktop, /getPersonSessionUserId/);
});

check("opening a live session needs the pairing key, not a self-chosen id", () => {
  const sessions = readFileSync("src/app/api/remote/sessions/route.ts", "utf8");
  assert.match(sessions, /hostKeyHash/);
  const live = readFileSync("src/app/api/screen/live/route.ts", "utf8");
  assert.match(live, /getPersonSessionUserId/);
  assert.doesNotMatch(live, /getSessionUserId/);
});

console.log(`remote-pairing: ${n} checks passed`);
