/**
 * Codex writes its limits into the session log on every turn. This reads the
 * newest one on the machine; it sends no prompt.
 */
import fs from "fs";
import path from "path";
import { codexLimitsFromLog, type ToolLimits } from "./tool-limits";

const DAYS = 3;
const FILES = 6;
const TAIL = 256 * 1024;

function newestDirs(root: string): string[] {
  // sessions/<year>/<month>/<day>: names sort as dates do.
  const down = (dirs: string[]) =>
    dirs.flatMap((dir) => {
      try {
        return fs
          .readdirSync(dir)
          .filter((name) => /^\d{2,4}$/.test(name))
          .sort()
          .reverse()
          .slice(0, DAYS)
          .map((name) => path.join(dir, name));
      } catch {
        return [];
      }
    });
  return down(down(down([root]))).slice(0, DAYS);
}

function tailOf(file: string, size: number): string {
  const fd = fs.openSync(file, "r");
  try {
    const length = Math.min(size, TAIL);
    const buf = Buffer.alloc(length);
    const read = fs.readSync(fd, buf, 0, length, size - length);
    return buf.toString("utf8", 0, read);
  } finally {
    fs.closeSync(fd);
  }
}

export function readCodexLimits(home: string): ToolLimits | null {
  const files = newestDirs(path.join(home, ".codex", "sessions"))
    .flatMap((dir) => {
      try {
        return fs
          .readdirSync(dir)
          .filter((name) => /^rollout-.*\.jsonl$/.test(name))
          .map((name) => {
            const file = path.join(dir, name);
            const st = fs.statSync(file);
            return { file, size: st.size, mtime: st.mtimeMs };
          });
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, FILES);
  let newest: ToolLimits | null = null;
  for (const { file, size } of files) {
    try {
      const found = codexLimitsFromLog(tailOf(file, size));
      if (found && (!newest || found.readAt > newest.readAt)) newest = found;
    } catch {
      // Removed or locked in between: the next file may do.
    }
  }
  return newest;
}
