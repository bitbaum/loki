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
  assert.match(pair, /wantsHostKey/);
  assert.match(pair, /replaceMachineId/);
  assert.doesNotMatch(pair, /issueKeyForExistingMachine|bindMachineKey/);
  const desktop = readFileSync("src/app/api/agent-tokens/desktop/route.ts", "utf8");
  assert.match(desktop, /getPersonSessionUserId/);
  const approve = readFileSync("src/app/api/agent-tokens/pair/route.ts", "utf8");
  assert.match(approve, /getPersonSessionUserId/);
  assert.doesNotMatch(approve, /getSessionUserId/);
});

check("view mode opens no input channel, and the old screen routes check the host", () => {
  const host = readFileSync("desktop/resources/remote-host.html", "utf8");
  assert.match(host, /permission === "control"/);
  assert.match(host, /createDataChannel\("input"/);
  const frame = readFileSync("src/app/api/screen/frame/route.ts", "utf8");
  assert.match(frame, /authorizeDesktopMachine/);
  const input = readFileSync("src/app/api/screen/input/route.ts", "utf8");
  assert.match(input, /getPersonSessionUserId/);
  assert.match(input, /hostKeyHash/);
  const away = readFileSync("src/app/api/machines/[id]/away/route.ts", "utf8");
  assert.match(away, /personSignedInFreshly/);
  const confirm = readFileSync("src/app/api/machines/[id]/away/confirm/route.ts", "utf8");
  assert.match(confirm, /authorizeDesktopMachine/);
});

check("opening a live session needs the pairing key, not a self-chosen id", () => {
  const sessions = readFileSync("src/app/api/remote/sessions/route.ts", "utf8");
  assert.match(sessions, /hostKeyHash/);
  const live = readFileSync("src/app/api/screen/live/route.ts", "utf8");
  assert.match(live, /getPersonSessionUserId/);
  assert.doesNotMatch(live, /getSessionUserId/);
});

console.log(`remote-pairing: ${n} checks passed`);
