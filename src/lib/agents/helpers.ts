/**
 * Shared helpers for agent adapters.
 *
 * Each adapter is free to do its own thing, but these utilities are
 * the common building blocks: "is this command on PATH", "read a TOML
 * field". Centralized so an adapter that
 * forgets to handle a malformed config doesn't crash the whole
 * /control page render.
 */

import fs from "fs";
import path from "path";
import { existsSync } from "fs";
import { HOME } from "@/lib/constants";

function candidatePathDirs(): string[] {
  const dirs = (process.env.PATH ?? "").split(":").filter(Boolean);
  const userDirs = [
    path.join(HOME, ".local", "bin"),
    path.join(HOME, ".npm-global", "bin"),
    path.join(HOME, ".bun", "bin"),
    path.join(HOME, ".deno", "bin"),
    path.join(HOME, ".cargo", "bin"),
    path.join(HOME, ".opencode", "bin"),
    "/usr/local/bin",
    "/opt/homebrew/bin",
  ];

  const nvmVersionsDir = path.join(HOME, ".nvm", "versions", "node");
  try {
    for (const version of fs.readdirSync(nvmVersionsDir)) {
      userDirs.push(path.join(nvmVersionsDir, version, "bin"));
    }
  } catch {
    // nvm is optional.
  }

  return [...new Set([...dirs, ...userDirs])];
}

/** Find an executable in the same locations used for CLI detection. */
export function findCommandInPath(command: string): string | null {
  for (const dir of candidatePathDirs()) {
    const candidate = path.resolve(dir, command);
    try {
      if (existsSync(candidate) && fs.statSync(candidate).mode & 0o111) return candidate;
    } catch {
      // Ignore malformed path entries.
    }
  }
  return null;
}

export function commandExistsInPath(command: string): boolean {
  return findCommandInPath(command) !== null;
}
/** Read a top-level TOML string without picking up profile or tool settings. */
export function parseTomlStringField(raw: string, key: string): string | null {
  for (const line of raw.split(/\r?\n/)) {
    if (line.trimStart().startsWith("[")) break;
    const match = line.match(/^\s*([\w-]+)\s*=\s*(?:"([^"\\]*)"|'([^']*)')\s*(?:#.*)?$/);
    if (match?.[1] === key) return (match[2] ?? match[3])?.trim() || null;
  }
  return null;
}
