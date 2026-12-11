/**
 * Capacity gates, and what Loki does when one fails (redesign PRD 3.2, 0A.3,
 * item R0.6).
 *
 * A gate is a rule over a reading. A reading that was not taken is "not
 * reported": the gate is then neither passed nor failed, and a step that
 * needs it does not start on a guess (PRD 2.1). Nothing here works around a
 * gate.
 *
 * When a gate fails the order is fixed and needs nobody: clean regenerable
 * files on that machine, move the work to the other allowed machine, wait.
 * The owner hears only when every allowed machine has failed its gates for
 * six hours. This file is the decision; the caller measures and acts.
 */
import { MACHINE_THRESHOLDS as T } from "@/config/machine-thresholds";

export type MachineKind = "loki-cloud" | "own-computer";

/** What was measured on a machine. `null` is "not reported", never zero. */
export type CapacityReading = {
  /** The machine's own name: a hostname, or "Loki Cloud". */
  machine: string;
  kind: MachineKind;
  diskTotalBytes: number | null;
  diskFreeBytes: number | null;
  swapTotalBytes: number | null;
  swapUsedBytes: number | null;
  memAvailableBytes: number | null;
  /** One-minute load average. */
  load: number | null;
  /** Whether the heavy-step lock is free; null when it could not be read. */
  heavyLockFree: boolean | null;
  /** When it was read, epoch ms. */
  readAt: number;
};

export type GateStep = "session-start" | "heavy-step" | "fallback-verify";
export type GateState = "pass" | "fail" | "not-reported";
export type GateResult = {
  gate: "swap" | "disk" | "memory" | "load" | "heavy-lock";
  state: GateState;
  /** The rule and the reading, in words. */
  says: string;
};

const GB = 1024 ** 3;
const gb = (bytes: number) => `${(bytes / GB).toFixed(1)} GB`;
const pct = (share: number) => `${Math.round(share * 100)}%`;

function swapGate(r: CapacityReading): GateResult {
  const rule = `swap under ${pct(T.swap.sessionStartUsed)}`;
  if (r.swapTotalBytes === null || r.swapUsedBytes === null) {
    return { gate: "swap", state: "not-reported", says: `Needs ${rule}; swap was not reported.` };
  }
  // A machine with no swap at all has none in use.
  const used = r.swapTotalBytes === 0 ? 0 : r.swapUsedBytes / r.swapTotalBytes;
  return {
    gate: "swap",
    state: used < T.swap.sessionStartUsed ? "pass" : "fail",
    says: `Needs ${rule}; it is ${pct(used)}.`,
  };
}

function diskGate(r: CapacityReading, step: GateStep): GateResult {
  if (r.diskTotalBytes === null || r.diskFreeBytes === null || r.diskTotalBytes <= 0) {
    return { gate: "disk", state: "not-reported", says: "Disk was not reported." };
  }
  const used = 1 - r.diskFreeBytes / r.diskTotalBytes;
  const reading = `it is ${pct(used)} full, ${gb(r.diskFreeBytes)} free`;
  if (step === "session-start") {
    const need = T.ownComputerSessionFreeBytes;
    return {
      gate: "disk",
      state: r.diskFreeBytes >= need ? "pass" : "fail",
      says: `Needs ${gb(need)} free; ${reading}.`,
    };
  }
  const limit = step === "fallback-verify" ? T.disk.fallbackVerifyUsed : T.disk.badUsed;
  return {
    gate: "disk",
    state: used < limit ? "pass" : "fail",
    says: `Needs disk under ${pct(limit)}; ${reading}.`,
  };
}

function memoryGate(r: CapacityReading, step: GateStep): GateResult {
  const need =
    step === "fallback-verify"
      ? T.memory.fallbackVerifyAvailableBytes
      : T.memory.heavyStepAvailableBytes;
  if (r.memAvailableBytes === null) {
    return {
      gate: "memory",
      state: "not-reported",
      says: `Needs ${gb(need)} of memory available; memory was not reported.`,
    };
  }
  return {
    gate: "memory",
    state: r.memAvailableBytes >= need ? "pass" : "fail",
    says: `Needs ${gb(need)} of memory available; ${gb(r.memAvailableBytes)} is.`,
  };
}

function loadGate(r: CapacityReading): GateResult {
  const limit = T.memory.fallbackVerifyMaxLoad;
  if (r.load === null) {
    return {
      gate: "load",
      state: "not-reported",
      says: `Needs load under ${limit}; load was not reported.`,
    };
  }
  return {
    gate: "load",
    state: r.load < limit ? "pass" : "fail",
    says: `Needs load under ${limit}; it is ${r.load.toFixed(2)}.`,
  };
}

function lockGate(r: CapacityReading): GateResult {
  if (r.heavyLockFree === null) {
    return {
      gate: "heavy-lock",
      state: "not-reported",
      says: "The heavy-step lock could not be read.",
    };
  }
  return {
    gate: "heavy-lock",
    state: r.heavyLockFree ? "pass" : "fail",
    says: r.heavyLockFree
      ? "The heavy-step lock is free."
      : "Another heavy step holds the lock; this one waits its turn.",
  };
}

/** The gates that apply to a step on a machine (PRD 3.2). */
export function gatesFor(reading: CapacityReading, step: GateStep): GateResult[] {
  if (step === "session-start") {
    // Loki Cloud starts a session on swap; a person's computer on free disk.
    return reading.kind === "loki-cloud" ? [swapGate(reading)] : [diskGate(reading, step)];
  }
  const gates = [diskGate(reading, step), memoryGate(reading, step), lockGate(reading)];
  if (step === "fallback-verify") gates.push(loadGate(reading));
  return gates;
}

export type GateVerdict = {
  machine: string;
  step: GateStep;
  /** Passes only when every gate passed. Not reported is not a pass. */
  state: GateState;
  gates: GateResult[];
  readAt: number;
};

export function checkGates(reading: CapacityReading, step: GateStep): GateVerdict {
  const gates = gatesFor(reading, step);
  const state: GateState = gates.some((g) => g.state === "fail")
    ? "fail"
    : gates.some((g) => g.state === "not-reported")
      ? "not-reported"
      : "pass";
  return { machine: reading.machine, step, state, gates, readAt: reading.readAt };
}

export type SelfHelpInput = {
  step: GateStep;
  /** The machine the work is on, and its verdict. */
  here: GateVerdict;
  /** Whether cleanup already ran on it since this gate began failing. */
  cleanedHere: boolean;
  /** The other machine the approval allows, with its verdict; null when there is none. */
  other: GateVerdict | null;
  /** When every allowed machine began failing, epoch ms; null when one passes. */
  allFailingSince: number | null;
  /** Whether the owner was already told about this failure. */
  ownerTold: boolean;
  now: number;
};

export type SelfHelpAction =
  | { type: "proceed"; on: string }
  | { type: "wait-for-lock"; on: string; says: string }
  | { type: "clean"; on: string; says: string }
  | { type: "move"; from: string; to: string; says: string }
  | { type: "wait"; says: string; tellOwner: boolean };

const failing = (v: GateVerdict) =>
  v.gates
    .filter((g) => g.state !== "pass")
    .map((g) => g.says)
    .join(" ");

/**
 * What to do about a step's gates, in the PRD's order: clean, move, wait.
 * Cleanup can only help a disk gate; it is not tried for swap or memory.
 */
export function decideSelfHelp(input: SelfHelpInput): SelfHelpAction {
  const { here, other } = input;
  if (here.state === "pass") return { type: "proceed", on: here.machine };

  const failed = here.gates.filter((g) => g.state === "fail").map((g) => g.gate);
  // Only the lock is in the way: heavy steps take turns. Nothing to clean or move.
  if (failed.length === 1 && failed[0] === "heavy-lock" && here.state === "fail") {
    return {
      type: "wait-for-lock",
      on: here.machine,
      says: `${here.machine}: another heavy step is running; this one starts when it ends.`,
    };
  }
  if (failed.includes("disk") && !input.cleanedHere) {
    return {
      type: "clean",
      on: here.machine,
      says: `${here.machine}: ${failing(here)} Cleaning regenerable files first, measured before and after.`,
    };
  }
  if (other && other.state === "pass") {
    return {
      type: "move",
      from: here.machine,
      to: other.machine,
      says: `${here.machine}: ${failing(here)} Moving the work to ${other.machine}.`,
    };
  }
  const since = input.allFailingSince;
  const tellOwner = !input.ownerTold && since !== null && input.now - since >= T.tellOwnerAfterMs;
  const others = other ? ` ${other.machine}: ${failing(other)}` : " No other machine is allowed.";
  return {
    type: "wait",
    says: `${here.machine}: ${failing(here)}${others} Waiting, and checking again.`,
    tellOwner,
  };
}

/** `df -kP <path>` output: total and free bytes of the mount, or null. */
export function parseDf(output: string): { totalBytes: number; freeBytes: number } | null {
  const line = output.trim().split("\n").at(-1) ?? "";
  const cells = line.trim().split(/\s+/);
  const total = Number(cells[1]);
  const free = Number(cells[3]);
  if (cells.length < 6 || !Number.isFinite(total) || !Number.isFinite(free) || total <= 0) {
    return null;
  }
  return { totalBytes: total * 1024, freeBytes: free * 1024 };
}

/** The fields of `/proc/meminfo` a gate needs, in bytes; null where absent. */
export function parseMeminfo(text: string): {
  memAvailableBytes: number | null;
  swapTotalBytes: number | null;
  swapUsedBytes: number | null;
} {
  const kb = (name: string) => {
    const m = new RegExp(`^${name}:\\s+(\\d+)\\s*kB`, "m").exec(text);
    return m ? Number(m[1]) * 1024 : null;
  };
  const total = kb("SwapTotal");
  const free = kb("SwapFree");
  return {
    memAvailableBytes: kb("MemAvailable"),
    swapTotalBytes: total,
    swapUsedBytes: total !== null && free !== null ? total - free : null,
  };
}

/** A verdict as a record: every gate with its rule and its reading. */
export function renderVerdict(v: GateVerdict): string {
  const mark = { pass: "pass", fail: "FAIL", "not-reported": "not reported" } as const;
  return [
    `${v.machine} · ${v.step} · ${mark[v.state]} · read ${new Date(v.readAt).toISOString()}`,
    ...v.gates.map((g) => `  ${g.gate}: ${mark[g.state]}. ${g.says}`),
  ].join("\n");
}
