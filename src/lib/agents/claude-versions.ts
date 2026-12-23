/**
 * Claude Code keeps its versions side by side and one link says which is
 * used. When the linked one cannot start, an older one still can (R137.9):
 * on 23 Dec 2026 every new session was refused until a person set the link
 * back by hand.
 *
 * Reads and moves only that link; no version is ever removed or written.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { cannotStart } from "./start-failure";

const VERSION = /^\d+(?:\.\d+)+$/;

export const claudeLink = (home: string) => path.join(home, ".local", "bin", "claude");
const versionsDir = (home: string) => path.join(home, ".local", "share", "claude", "versions");

export const claudeVersionFile = (home: string, version: string) =>
  path.join(versionsDir(home), version);

export function newestFirst(versions: readonly string[]): string[] {
  const parts = (v: string) => v.split(".").map(Number);
  return [...versions].sort((a, b) => {
    const [x, y] = [parts(a), parts(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (y[i] ?? 0) - (x[i] ?? 0);
      if (d) return d;
    }
    return 0;
  });
}

/** Why this file does not start; null when it does, or is only slow. */
export function tryStart(bin: string): string | null {
  try {
    execFileSync(bin, ["--version"], { timeout: 5_000, stdio: "ignore" });
    return null;
  } catch (e) {
    return cannotStart(e);
  }
}

/** The version the link names, or null when it is not such a link. */
export function linkedClaudeVersion(home: string): string | null {
  try {
    const target = path.resolve(path.dirname(claudeLink(home)), fs.readlinkSync(claudeLink(home)));
    const version = path.basename(target);
    return path.dirname(target) === versionsDir(home) && VERSION.test(version) ? version : null;
  } catch {
    return null;
  }
}

export type ClaudeFallback = {
  /** The version in use now. */
  using: string;
  /** The newer one that does not start, and why. */
  broken: string;
  why: string;
};

/**
 * Point the link at the newest version that starts. Null when nothing had to
 * change: the linked one starts, or no other does, or it is not a link Loki
 * understands.
 */
export function fallBackToWorkingClaude(
  home: string,
  start: (bin: string) => string | null = tryStart,
): ClaudeFallback | null {
  const linked = linkedClaudeVersion(home);
  if (!linked) return null;
  const why = start(claudeVersionFile(home, linked));
  if (!why) return null;
  let names: string[];
  try {
    names = fs.readdirSync(versionsDir(home)).filter((n) => VERSION.test(n) && n !== linked);
  } catch {
    return null;
  }
  const using = newestFirst(names).find((n) => start(claudeVersionFile(home, n)) === null);
  if (!using) return null;
  pointClaudeAt(home, using);
  return { using, broken: linked, why };
}

/** In one step, so no start in between finds no link. */
export function pointClaudeAt(home: string, version: string): void {
  const link = claudeLink(home);
  const next = `${link}.loki-${process.pid}`;
  fs.rmSync(next, { force: true });
  fs.symlinkSync(claudeVersionFile(home, version), next);
  fs.renameSync(next, link);
}
