/**
 * Unit tests for cross-device low-capacity detection and offloading
 * (src/lib/machines/offload.ts) + home terminal tool scripts.
 */
import assert from "node:assert/strict";
import {
  capacityPressureOf,
  offloadRecommendations,
  recommendOffload,
  type OffloadMachine,
} from "@/lib/machines/offload";
import { homeInnerScriptFor, parseHomeTerminalInfo } from "@/lib/home-terminal";

const base = (over: Partial<OffloadMachine> = {}): OffloadMachine => ({
  id: "m-laptop",
  machineId: "m-laptop",
  channel: "local",
  name: "Laptop",
  online: true,
  server: false,
  alwaysOn: false,
  cpus: 4,
  load1: 0.8,
  memTotalMb: 32_768,
  memAvailableMb: 16_384,
  swapTotalMb: 8_192,
  swapFreeMb: 8_192,
  diskTotalMb: 256_000,
  diskFreeMb: 100_000,
  workingSessions: 1,
  workingMax: 4,
  newSessionHold: false,
  readyTools: ["claude", "codex", "gemini"],
  ...over,
});

// 1. Healthy machine has no capacity pressure
assert.equal(capacityPressureOf(base()), null);

// 2. Offline machine does not raise live pressure
assert.equal(capacityPressureOf(base({ online: false, memAvailableMb: 512 })), null);

// 3. Low RAM, full disk, full slots, and high CPU load are all detected
assert.equal(capacityPressureOf(base({ memAvailableMb: 900 }))?.kind, "memory");
assert.equal(capacityPressureOf(base({ diskFreeMb: 4_000 }))?.kind, "disk");
assert.equal(capacityPressureOf(base({ workingSessions: 4, workingMax: 4 }))?.kind, "slots");
assert.equal(capacityPressureOf(base({ load1: 12, cpus: 4 }))?.kind, "load");

// 4. Prefers healthy always-on Hetzner server over offline or pressured peers
const laptopTight = base({
  id: "laptop-1",
  machineId: "laptop-1",
  name: "Laptop 1",
  memAvailableMb: 1024,
});
const offlineServer = base({
  id: "srv-off",
  machineId: "srv-off",
  name: "Sleeping Box",
  online: false,
  server: true,
  alwaysOn: true,
  memAvailableMb: 32_000,
});
const tightPeer = base({
  id: "laptop-2",
  machineId: "laptop-2",
  name: "Busy Laptop",
  memAvailableMb: 900,
});
const hetznerServer = base({
  id: "srv-hetzner",
  machineId: "srv-hetzner",
  name: "Hetzner Box",
  server: true,
  alwaysOn: true,
  memAvailableMb: 16_000,
});
const lokiCloud = base({
  id: "cloud",
  machineId: null,
  channel: "cloud",
  name: "Loki Cloud",
  server: true,
  alwaysOn: true,
  memAvailableMb: 12_000,
});

const advice = recommendOffload(laptopTight, [
  laptopTight,
  offlineServer,
  tightPeer,
  hetznerServer,
  lokiCloud,
]);
assert.ok(advice);
assert.equal(advice.target.id, "srv-hetzner");
assert.equal(advice.target.machineId, "srv-hetzner");
assert.match(advice.summary, /Hetzner Box/);
assert.equal(advice.alternatives[0]?.id, "cloud");

// 5. offloadRecommendations maps every strained machine
const all = offloadRecommendations([laptopTight, hetznerServer]);
assert.equal(all.size, 1);
assert.equal(all.get("laptop-1")?.target.id, "srv-hetzner");

// 6. Home terminal inner scripts for Antigravity, Codex, Shell
assert.match(homeInnerScriptFor("gemini"), /\bagy\b/);
assert.match(homeInnerScriptFor("codex"), /\bcodex\b/);
assert.match(homeInnerScriptFor("shell"), /exec "\$\{SHELL/);

const parsed = parseHomeTerminalInfo(
  JSON.stringify({
    tab: "loki-home",
    mux: "zellij",
    attach: "ssh g@box -t zellij attach dev-work",
    zellijSession: "dev-work",
    tool: "gemini",
  }),
);
assert.equal(parsed?.zellijSession, "dev-work");
assert.equal(parsed?.tool, "gemini");

console.log("machine-offload: ok");
