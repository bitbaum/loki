/**
 * Reads this machine's capacity and prints each gate with its rule and its
 * reading (redesign PRD 3.2, R0.1). It changes nothing: it never deletes a
 * lock, cleans a file or works around a gate.
 *
 *   npx tsx scripts/prd-capacity-check.ts [--kind loki-cloud|own-computer] [--out <file>]
 *
 * Exit 0 when the session-start gate passes, 1 when it fails, 2 when it was
 * not reported.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  checkGates,
  parseDf,
  parseMeminfo,
  renderVerdict,
  type CapacityReading,
  type MachineKind,
} from "@/lib/prd-build/capacity";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const host = os.hostname();
// The cloud builder's hostname is the fleet's; everything else is a person's computer.
const kind =
  (arg("--kind") as MachineKind | undefined) ??
  (host === "bitbaum" ? "loki-cloud" : "own-computer");

const read = <T>(fn: () => T): T | null => {
  try {
    return fn();
  } catch {
    return null;
  }
};
const df = read(() => parseDf(execFileSync("df", ["-kP", os.homedir()], { encoding: "utf8" })));
const mem = read(() => parseMeminfo(fs.readFileSync("/proc/meminfo", "utf8")));
const lock = path.join(os.homedir(), ".loki", "heavy-step.lock");
const reading: CapacityReading = {
  machine: kind === "loki-cloud" ? "Loki Cloud" : host,
  kind,
  diskTotalBytes: df?.totalBytes ?? null,
  diskFreeBytes: df?.freeBytes ?? null,
  swapTotalBytes: mem?.swapTotalBytes ?? null,
  swapUsedBytes: mem?.swapUsedBytes ?? null,
  memAvailableBytes: mem?.memAvailableBytes ?? null,
  load: read(() => os.loadavg()[0]),
  heavyLockFree: read(() => !fs.existsSync(lock)),
  readAt: Date.now(),
};

const start = checkGates(reading, "session-start");
const text = [
  renderVerdict(start),
  renderVerdict(checkGates(reading, "heavy-step")),
  renderVerdict(checkGates(reading, "fallback-verify")),
].join("\n\n");
console.log(text);
const out = arg("--out");
if (out) fs.writeFileSync(out, `${text}\n`);
process.exit(start.state === "pass" ? 0 : start.state === "fail" ? 1 : 2);
