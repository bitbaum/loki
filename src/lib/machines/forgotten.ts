/**
 * Programs a stopped job left behind on a computer (PRD compute-continuity
 * R958). Only one kind is certain enough to name: a browser without a window.
 * Nobody can see or use one; a program started it and talks to it over a
 * connection. When that program is gone and nothing has been connected for an
 * hour, it runs for nobody.
 *
 * Pure. The readings are taken in desktop/src/main/forgotten-programs; what may
 * be closed is decided in cleanup-plan, like everything else that goes.
 */
import { plainFact } from "./profile";

/** Nothing connected for this long. */
export const FORGOTTEN_AFTER_MS = 60 * 60_000;

/** What the heartbeat carries: counts and one name, never how it was started. */
export type Forgotten = {
  count: number;
  /** "Brave"; "browsers" of several names. */
  name: string;
  memoryMb: number;
  /** Processor time they have used so far. */
  cpuHours: number;
  /** When the oldest one started, ISO. */
  since: string;
};

const BROWSER = /(brave|chrom|headless_shell|msedge|firefox)/i;

/** The browser itself, not one of the parts it starts. `args` never leaves the computer. */
export const isHiddenBrowser = (file: string, args: readonly string[]): boolean =>
  BROWSER.test(file.split("/").at(-1) ?? "") &&
  args.some((a) => /^--?headless(=|$)/.test(a)) &&
  !args.some((a) => a.startsWith("--type=") || a === "-contentproc");

/** What /proc/<pid>/cmdline holds. Chromium writes its own anew, with spaces between. */
export const argsOf = (cmdline: string): string[] => cmdline.split(/[\0\s]+/).filter(Boolean);

const LISTEN = "0A";
const ESTABLISHED = "01";

/**
 * Whether anything is connected to a program, from /proc/net/tcp and tcp6 and
 * the sockets it holds. Null when it listens nowhere: then nothing says so.
 */
export function isConnected(tables: string, sockets: ReadonlySet<string>): boolean | null {
  const rows = tables.split("\n").flatMap((line) => {
    const f = line.trim().split(/\s+/);
    const port = f[1]?.match(/:([0-9A-F]{4})$/)?.[1];
    return port && f[3] && f[9] ? [{ port, state: f[3], inode: f[9] }] : [];
  });
  const ports = new Set(
    rows.filter((r) => r.state === LISTEN && sockets.has(r.inode)).map((r) => r.port),
  );
  if (ports.size === 0) return null;
  return rows.some((r) => r.state === ESTABLISHED && ports.has(r.port));
}

export function summariseForgotten(
  programs: ReadonlyArray<{ name: string; memoryMb: number; cpuHours: number; startedAt: number }>,
): Forgotten | undefined {
  if (programs.length === 0) return undefined;
  const names = new Set(programs.map((p) => p.name));
  const sum = (of: (p: (typeof programs)[number]) => number) =>
    programs.reduce((n, p) => n + of(p), 0);
  return {
    count: programs.length,
    name: names.size === 1 ? programs[0]!.name : "browsers",
    memoryMb: Math.round(sum((p) => p.memoryMb)),
    cpuHours: Math.round(sum((p) => p.cpuHours) * 10) / 10,
    since: new Date(Math.min(...programs.map((p) => p.startedAt))).toISOString(),
  };
}

const amount = (v: unknown, max: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null;

export function sanitizeForgotten(raw: unknown): Forgotten | undefined {
  const r = (raw ?? {}) as Record<string, unknown>;
  const count = amount(r.count, 1e4);
  const memoryMb = amount(r.memoryMb, 1e8);
  const cpuHours = amount(r.cpuHours, 1e6);
  const name = plainFact(r.name, 40);
  if (!count || memoryMb === null || cpuHours === null || !name) return undefined;
  if (typeof r.since !== "string" || !Number.isFinite(Date.parse(r.since))) return undefined;
  return {
    count: Math.round(count),
    name,
    memoryMb,
    cpuHours,
    since: new Date(r.since).toISOString(),
  };
}

/** "3 days", "5 hours", "40 minutes". */
export function longWords(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (minutes < 90) return say(minutes, "minute");
  const hours = Math.round(minutes / 60);
  return hours < 48 ? say(hours, "hour") : say(Math.round(hours / 24), "day");
}

/** The Inbox's one sentence: what runs, for how long, and what it costs. */
export function forgottenWords(f: Forgotten, now: number): string {
  const long = longWords(now - Date.parse(f.since));
  const holds =
    f.memoryMb >= 950 ? `${(f.memoryMb / 1024).toFixed(1)} GB` : `${Math.round(f.memoryMb)} MB`;
  const used =
    f.cpuHours >= 0.1
      ? ` and used ${f.cpuHours} ${f.cpuHours === 1 ? "hour" : "hours"} of processor time`
      : "";
  const what = f.name === "browsers" ? "browsers" : `copies of ${f.name}`;
  return f.count === 1
    ? `A copy of ${f.name} without a window has run for ${long} and nothing uses it. It holds ${holds} of memory${used}.`
    : `${f.count} ${what} without a window run and nothing uses them, the oldest for ${long}. They hold ${holds} of memory${used}.`;
}
