/**
 * What uses a computer's memory, and how often it ran short: one reading every
 * few minutes, kept on that computer by the hour for two weeks
 * (desktop/src/main/machine-strain). The heartbeat carries only the summary.
 *
 * A program is its name. What it was started with, its files and its windows
 * are never read: that is where private things are.
 *
 * Pure: the rules live here so they can be tested without a computer.
 */
import { plainFact } from "./profile";

export type ProgramUse = { name: string; mb: number };
export type StrainReading = {
  at: number;
  totalMb: number;
  availableMb: number;
  swapUsedMb: number;
  /** Share of the last five minutes in which something waited for memory, in percent; null when the system does not say. */
  waiting: number | null;
  /** How busy the processor was since the reading before, in percent; null for the first. */
  busy?: number | null;
  programs: ProgramUse[];
};
export type StrainHour = {
  /** Hours since 1970. */
  hour: number;
  readings: number;
  short: number;
  /** The most memory asked for at once: used and moved out to swap together. */
  peakMb: number;
  /** The busiest the processor was between two readings, in percent; absent when not measured. */
  busy?: number;
  programs: ProgramUse[];
};
export type Strain = {
  /** When the first kept reading was taken. */
  since: string;
  /** Hours with a reading, and those of them in which memory ran short. */
  hours: number;
  shortHours: number;
  /** Hours in which the processor was measured, and those in which it was fully busy. */
  cpuHours: number;
  busyHours: number;
  peakMb: number;
  now: ProgramUse[];
  /** The most each program used at once in the time kept. */
  most: ProgramUse[];
};

export const STRAIN_EVERY_MS = 5 * 60_000;
const HOUR = 3_600_000;
const KEEP_HOURS = 14 * 24;
const TOP = 6;
/** Below this, a program is not why a computer is slow. */
const WORTH_NAMING_MB = 100;
/** From here on, five minutes long, work waits for the processor. */
const FULLY_BUSY = 90;

/** Used memory and what was moved out to swap: what the programs asked for. */
export const demandMb = (r: Pick<StrainReading, "totalMb" | "availableMb" | "swapUsedMb">) =>
  r.totalMb - r.availableMb + r.swapUsedMb;

/**
 * Short: little is left AND much was moved out, or next to nothing is left, or
 * programs stood still waiting, or they asked for a fifth more than there is.
 * Swap in use alone is not: a healthy system moves out what nobody touches.
 */
export function ranShort(r: StrainReading): boolean {
  const left = r.availableMb / r.totalMb;
  return (
    left < 0.05 ||
    demandMb(r) > 1.2 * r.totalMb ||
    (left < 0.15 && r.swapUsedMb > 0.25 * r.totalMb) ||
    (r.waiting !== null && r.waiting >= 10)
  );
}

const NAMES: Record<string, string> = {
  claude: "Claude Code",
  "claude-desktop": "Claude Desktop",
  codex: "Codex",
  brave: "Brave",
  chrome: "Chrome",
  chromium: "Chromium",
  firefox: "Firefox",
  node: "Node programs",
  "next-server": "Website previews (Next.js)",
  plasmashell: "The desktop itself",
  kwin_wayland: "The desktop itself",
  code: "VS Code",
  QtWebEngineProc: "Web pages inside other programs",
};

/**
 * The name a person knows. Linux cuts a program's name at 15 characters, NixOS
 * wraps it (".claude-wrapped"), and Node names its thread, not itself: then
 * the program file's own name says which it is.
 */
export function programName(comm: string, file: string | null): string | null {
  const own = /^(?:node-)?MainThread$/.test(comm) ? (file?.split("/").at(-1) ?? "node") : comm;
  const bare = own
    .replace(/^\./, "")
    .replace(/-w(?:r(?:a(?:p(?:p(?:e(?:d)?)?)?)?)?)?$/, "")
    .replace(/ \(.*$/, "");
  return NAMES[bare] ?? plainFact(bare, 40) ?? null;
}

/** One line per program, the largest first. */
export function groupPrograms(rows: ReadonlyArray<ProgramUse>, top = TOP): ProgramUse[] {
  const sum = new Map<string, number>();
  for (const r of rows) sum.set(r.name, (sum.get(r.name) ?? 0) + r.mb);
  return [...sum]
    .map(([name, mb]) => ({ name, mb: Math.round(mb) }))
    .filter((p) => p.mb >= WORTH_NAMING_MB)
    .sort((a, b) => b.mb - a.mb)
    .slice(0, top);
}

/** The most each program used in any of the lists. */
function most(lists: ReadonlyArray<readonly ProgramUse[]>): ProgramUse[] {
  const peak = new Map<string, number>();
  for (const p of lists.flat()) peak.set(p.name, Math.max(peak.get(p.name) ?? 0, p.mb));
  return groupPrograms([...peak].map(([name, mb]) => ({ name, mb })));
}

export function addReading(kept: readonly StrainHour[], r: StrainReading): StrainHour[] {
  const hour = Math.floor(r.at / HOUR);
  const was = kept.find((h) => h.hour === hour);
  const busy = Math.max(was?.busy ?? -1, Math.round(r.busy ?? -1));
  const now: StrainHour = {
    hour,
    readings: (was?.readings ?? 0) + 1,
    short: (was?.short ?? 0) + (ranShort(r) ? 1 : 0),
    peakMb: Math.max(was?.peakMb ?? 0, Math.round(demandMb(r))),
    ...(busy >= 0 ? { busy } : {}),
    programs: most([was?.programs ?? [], r.programs]),
  };
  // A clock set back leaves hours from the future: they go too.
  return [...kept.filter((h) => h.hour < hour && h.hour > hour - KEEP_HOURS), now];
}

export function summarise(kept: readonly StrainHour[], now: ProgramUse[]): Strain | undefined {
  const first = kept[0];
  if (!first) return undefined;
  return {
    since: new Date(first.hour * HOUR).toISOString(),
    hours: kept.length,
    shortHours: kept.filter((h) => h.short > 0).length,
    cpuHours: kept.filter((h) => h.busy !== undefined).length,
    busyHours: kept.filter((h) => (h.busy ?? 0) >= FULLY_BUSY).length,
    peakMb: Math.max(...kept.map((h) => h.peakMb)),
    now,
    most: most(kept.map((h) => h.programs)),
  };
}

const amount = (raw: unknown, max: number): number | null =>
  typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= max
    ? Math.round(raw)
    : null;

function sanitizePrograms(raw: unknown): ProgramUse[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, TOP).flatMap((entry) => {
    const p = (entry ?? {}) as Record<string, unknown>;
    const name = plainFact(p.name, 40);
    const mb = amount(p.mb, 1e8);
    return name && mb !== null ? [{ name, mb }] : [];
  });
}

/** The hours in the computer's own file; one that is damaged starts again. */
export function sanitizeHours(raw: unknown): StrainHour[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(-KEEP_HOURS).flatMap((entry) => {
    const h = (entry ?? {}) as Record<string, unknown>;
    const [hour, readings, short, peakMb] = [
      amount(h.hour, 1e8),
      amount(h.readings, 1e4),
      amount(h.short, 1e4),
      amount(h.peakMb, 1e8),
    ];
    if (hour === null || readings === null || short === null || peakMb === null) return [];
    const busy = amount(h.busy, 100);
    return [
      {
        hour,
        readings,
        short,
        peakMb,
        ...(busy === null ? {} : { busy }),
        programs: sanitizePrograms(h.programs),
      },
    ];
  });
}

export function sanitizeStrain(raw: unknown): Strain | undefined {
  const s = (raw ?? {}) as Record<string, unknown>;
  const [hours, shortHours, peakMb] = [
    amount(s.hours, KEEP_HOURS),
    amount(s.shortHours, KEEP_HOURS),
    amount(s.peakMb, 1e8),
  ];
  if (!hours || shortHours === null || !peakMb) return undefined;
  if (typeof s.since !== "string" || !Number.isFinite(Date.parse(s.since))) return undefined;
  const cpuHours = Math.min(amount(s.cpuHours, KEEP_HOURS) ?? 0, hours);
  return {
    since: new Date(s.since).toISOString(),
    hours,
    shortHours: Math.min(shortHours, hours),
    cpuHours,
    busyHours: Math.min(amount(s.busyHours, KEEP_HOURS) ?? 0, cpuHours),
    peakMb,
    now: sanitizePrograms(s.now),
    most: sanitizePrograms(s.most),
  };
}
