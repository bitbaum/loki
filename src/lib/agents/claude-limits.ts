/**
 * Claude Code hands its limits to its status line after every answer, at no
 * token cost. Loki starts it with a status line that keeps them in a file and
 * prints nothing, and reads that file. A status line of the person's own is
 * never replaced: then the limits stay unknown.
 */
import fs from "fs";
import path from "path";
import { claudeLimitsFromStatus, type ToolLimits } from "./tool-limits";

const FILE = "loki-limits.json";

/** Runs in Claude Code's own shell. Only a message that carries limits is
 *  kept, and it replaces the last one whole. */
const KEEP_LIMITS =
  'i=$(cat); case "$i" in *rate_limits*) ' +
  `f="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/${FILE}"; ` +
  'printf %s "$i" > "$f.$$" && mv "$f.$$" "$f";; esac';

/** The settings a session is started with, or null to leave Claude's alone. */
export function claudeLimitSettings(settingsFiles: readonly string[]): string | null {
  for (const file of settingsFiles) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { statusLine?: unknown };
      if (raw.statusLine) return null;
    } catch {
      // No such file: nothing of the person's to keep.
    }
  }
  return JSON.stringify({ statusLine: { type: "command", command: KEEP_LIMITS } });
}

export function readClaudeLimits(home: string): ToolLimits | null {
  try {
    const file = path.join(home, ".claude", FILE);
    return claudeLimitsFromStatus(fs.readFileSync(file, "utf8"), fs.statSync(file).mtimeMs);
  } catch {
    return null;
  }
}
