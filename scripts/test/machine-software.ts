// The software on a machine (lib/machines/software) and the machine as
// placement reads it (lib/compute/profile): redesign PRD 7.11, item R12.7.
import assert from "node:assert/strict";
import {
  sanitizeSoftware,
  softwareInstalled,
  softwareWords,
  versionIn,
} from "../../src/lib/machines/software";
import { sanitizeMachineInfo } from "../../src/lib/machine-info";
import { machineStatusOf, type StatusSnapshot } from "../../src/lib/status/model";
import { profileOf } from "../../src/lib/compute/profile";
import { placeJob } from "../../src/lib/compute/placement";
import { needsFor } from "../../src/config/job-needs";

assert.equal(versionIn("git version 2.43.0"), "2.43.0");
assert.equal(versionIn("v22.11.0"), "22.11.0");
assert.equal(versionIn("Docker version 27.3.1, build ce12230"), "27.3.1");
assert.equal(versionIn("ollama"), null);

const readAt = Date.parse("2026-12-11T01:40:00Z");
const raw = {
  readAt,
  tools: [
    { id: "pnpm", installed: true, version: "10.2.0" },
    { id: "node", installed: true, version: "v22.11.0" },
    { id: "git", installed: true, version: "git version 2.43.0" },
    { id: "podman", installed: false, version: "9.9" },
    { id: "ollama", installed: false, version: null },
    { id: "headless-browser", installed: true, version: null },
    // Not a tool Loki looks for, a repeat, and a malformed one: all dropped.
    { id: "rm -rf", installed: true, version: "1" },
    { id: "node", installed: false, version: null },
    { id: "docker", installed: "yes" },
  ],
};
const software = sanitizeSoftware(raw)!;
assert.deepEqual(
  software.tools.map((t) => `${t.id}:${t.installed ? (t.version ?? "yes") : "no"}`),
  ["pnpm:10.2.0", "node:22.11.0", "git:2.43.0", "podman:no", "ollama:no", "headless-browser:yes"],
);
assert.equal(sanitizeSoftware(null), null);
assert.equal(sanitizeSoftware({ tools: [] }), null, "a list with no read time is no reading");

// The card's words, in a fixed order, with the time of the reading.
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16);
assert.deepEqual(softwareWords(software, clock), {
  installed: "git 2.43.0 · Node 22.11.0 · pnpm 10.2.0 · Headless browser",
  missing: "Not installed: Podman, Ollama",
  read: "read 01:40",
});
assert.equal(softwareWords(null, clock), null, "no list is not an empty list");

// Docker was not in what the machine sent: it is absent, not "not installed".
assert.equal("docker" in softwareInstalled(software), false);
assert.equal(softwareInstalled(software).podman, false);

// ── Through the heartbeat and the status model to a placement ───────────────
const info = sanitizeMachineInfo({
  hostname: "g-latitudee7470",
  platform: "linux",
  cpus: 4,
  load1: 1.2,
  memTotalMb: 31_000,
  memAvailableMb: 12_000,
  gpus: [],
  diskTotalMb: 500_000,
  diskFreeMb: 120_000,
  software: raw,
})!;
assert.equal(info.software?.tools.length, 6);
const now = new Date(readAt + 60_000);
const snapshot = (machine: StatusSnapshot["machine"]): StatusSnapshot => ({
  channel: "local",
  observedAt: new Date(now.getTime() - 10_000),
  runnerVersion: "0.9.0",
  machine,
  powerSource: "ac",
  panes: [],
  aiTools: [
    { id: "claude", label: "Claude Code", installed: true, auth: "login", healthy: true },
    { id: "codex", label: "Codex", installed: false, auth: "none", healthy: false },
  ],
});
const status = machineStatusOf(snapshot(info), { connected: true, now });
assert.equal(status.software?.readAt, readAt);
assert.equal(status.gpuMemoryBytes, 0, "an empty GPU list is no GPU, which is a reading");

const profile = profileOf(status);
assert.equal(profile.software?.claude, true);
assert.equal(profile.software?.codex, false);
assert.equal(profile.software?.node, true);
assert.equal(profile.installs, "none", "nothing can bring software with a job yet");

// A session with Claude Code is placed; one with Codex is not, and says why.
const withClaude = placeJob(
  needsFor("coding-session", { software: ["claude"] }),
  [profile],
  now.getTime(),
);
assert.equal(withClaude.chosen?.name, "g-latitudee7470");
const withCodex = placeJob(
  needsFor("coding-session", { software: ["codex"] }),
  [profile],
  now.getTime(),
);
assert.equal(
  withCodex.dropped[0]!.reason,
  "codex is not installed there and no software may be added",
);
// A GPU job has no home here.
assert.equal(
  placeJob(needsFor("ai-model"), [profile], now.getTime()).dropped[0]!.reason,
  "it has no GPU",
);

// A runner from before this reports neither software nor GPUs: both stay
// "not reported", and a job that needs a tool is not placed on a guess.
const older = machineStatusOf(
  snapshot({
    hostname: "old-runner",
    cpus: 8,
    load1: 0.5,
    memTotalMb: 16_000,
    memAvailableMb: 9_000,
    diskTotalMb: 200_000,
    diskFreeMb: 90_000,
  }),
  { connected: true, now },
);
assert.equal(older.software, null);
assert.equal(older.gpuMemoryBytes, null);
assert.equal(
  placeJob(needsFor("build"), [profileOf(older)], now.getTime()).dropped[0]!.reason,
  "it did not report whether git and node and pnpm are installed",
);
console.log("machine-software: ok");
