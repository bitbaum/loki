/**
 * What each kind of job needs from a machine, in one file (redesign PRD 7.11,
 * "Job needs and machine power"; items R12.5, R12.7). Placement
 * (lib/compute/placement) reads only this.
 *
 * Every number here is a PROPOSAL to be corrected by measurement, as the PRD
 * says. Two are tied to numbers the capacity rules already use (a heavy
 * step's memory, the disk's hard floor), so they cannot drift apart.
 */
import { MACHINE_THRESHOLDS as T } from "@/config/machine-thresholds";

const GB = 1024 ** 3;

/** A machine's size, from what it reports (not from its name). */
export type SizeClass = "small" | "medium" | "large";
export const SIZE_ORDER: SizeClass[] = ["small", "medium", "large"];

/**
 * Proposal. Small: under 4 cores or under 8 GB of memory (the Nuremberg
 * server: 2 and 3). Large: 8 cores and 12 GB or more (Falkenstein: 8 and 15).
 */
export const SIZE_CLASSES = {
  smallBelowCores: 4,
  smallBelowMemoryBytes: 8 * GB,
  largeFromCores: 8,
  largeFromMemoryBytes: 12 * GB,
} as const;

export type JobKind =
  "small-check" | "build" | "deploy" | "coding-session" | "visual-walk" | "ai-model" | "data-work";

export type JobNeeds = {
  kind: JobKind;
  /** Free memory it needs to start. */
  memoryBytes: number;
  /** Free disk it needs to start. */
  diskBytes: number;
  /** The smallest machine it may be sent to, however idle a smaller one is. */
  minSize: SizeClass;
  /** Tools that must be there, by the names a machine reports them under. */
  software: string[];
  /** GPU memory it needs; null when it needs no GPU. */
  gpuMemoryBytes: number | null;
  /** Only this chip type will do; null when either does. */
  chip: "x86" | "arm" | null;
  /** It carries secrets, so the machine must be allowed to receive them. */
  secrets: boolean;
  /** It runs for hours, so a machine that may be closed is a poor home. */
  longRunning: boolean;
};

const base = {
  gpuMemoryBytes: null,
  chip: null,
  secrets: false,
  longRunning: false,
} as const;

export const JOB_NEEDS: Record<JobKind, JobNeeds> = {
  "small-check": {
    ...base,
    kind: "small-check",
    memoryBytes: 1 * GB,
    diskBytes: 1 * GB,
    minSize: "small",
    software: ["git", "node"],
  },
  build: {
    ...base,
    kind: "build",
    // The same number a heavy step is gated on today.
    memoryBytes: T.memory.heavyStepAvailableBytes,
    diskBytes: T.disk.badFreeBytes,
    minSize: "medium",
    software: ["git", "node", "pnpm"],
  },
  deploy: {
    ...base,
    kind: "deploy",
    memoryBytes: T.memory.heavyStepAvailableBytes,
    diskBytes: T.disk.badFreeBytes,
    minSize: "medium",
    software: ["git", "node", "pnpm"],
    secrets: true,
  },
  "coding-session": {
    ...base,
    kind: "coding-session",
    memoryBytes: 2 * GB,
    diskBytes: T.disk.badFreeBytes,
    minSize: "medium",
    // Plus the session's AI tool, which the caller adds.
    software: ["git"],
    longRunning: true,
  },
  "visual-walk": {
    ...base,
    kind: "visual-walk",
    memoryBytes: 2 * GB,
    diskBytes: 1 * GB,
    minSize: "small",
    software: ["node", "headless-browser"],
  },
  "ai-model": {
    ...base,
    kind: "ai-model",
    memoryBytes: 2 * GB,
    diskBytes: 1 * GB,
    minSize: "small",
    software: [],
    // The caller sets what the model needs; any GPU at all by default.
    gpuMemoryBytes: 1,
  },
  "data-work": {
    ...base,
    kind: "data-work",
    memoryBytes: 1 * GB,
    diskBytes: 10 * GB,
    minSize: "small",
    software: [],
  },
};

/** A kind's needs, with what was measured or asked for laid over the proposal. */
export function needsFor(kind: JobKind, over: Partial<Omit<JobNeeds, "kind">> = {}): JobNeeds {
  const needs = JOB_NEEDS[kind];
  return {
    ...needs,
    ...over,
    software: [...new Set([...needs.software, ...(over.software ?? [])])],
  };
}
