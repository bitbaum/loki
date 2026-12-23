/**
 * Snapshot uncommitted work before a stop (R67). The snapshot lives on
 * persistent storage under ~/.loki/snapshots, never only in /tmp.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";

export function snapshotRoot(): string {
  return process.env.LOKI_SNAPSHOT_ROOT || path.join(os.homedir(), ".loki", "snapshots");
}

export type SnapshotResult =
  { ok: true; dir: string; files: string[] } | { ok: false; reason: string };

/** The time git may take when the machine cannot wait: before a watchdog
 *  stop, and while the runner itself is being stopped. */
export const SNAPSHOT_URGENT_MS = 3_000;

export function snapshotWorktree(
  tab: string,
  folder: string | null | undefined,
  gitTimeoutMs = 15_000,
): SnapshotResult {
  if (!folder || !fs.existsSync(folder)) {
    return { ok: false, reason: "working folder is not on disk" };
  }
  const dest = path.join(snapshotRoot(), tab.replace(/[^a-zA-Z0-9._-]+/g, "-"), String(Date.now()));
  try {
    fs.mkdirSync(dest, { recursive: true });
    let listed = "";
    try {
      // -z: names as they are (no quoting), a rename as two entries. -uall: the
      // files of a new folder, which one "dir/" line used to drop.
      listed = execFileSync(
        "git",
        ["-C", folder, "status", "--porcelain", "-z", "--untracked-files=all"],
        { encoding: "utf8", timeout: gitTimeoutMs, maxBuffer: 16 * 1024 * 1024 },
      );
    } catch {
      return { ok: false, reason: "git status did not answer" };
    }
    const files: string[] = [];
    const entries = listed.split("\0");
    for (let i = 0; i < entries.length; i++) {
      const rel = entries[i]!.slice(3);
      // A rename or copy names the old path in the next entry.
      if (/^[RC]|^.[RC]/.test(entries[i]!)) i++;
      if (!rel) continue;
      const from = path.join(folder, rel);
      if (!fs.existsSync(from) || fs.statSync(from).isDirectory()) continue;
      const to = path.join(dest, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
      files.push(rel);
    }
    fs.writeFileSync(path.join(dest, "SNAPSHOT.txt"), files.join("\n"));
    return { ok: true, dir: dest, files };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "snapshot failed" };
  }
}

export function stopKeptLine(snapshot: SnapshotResult): string {
  if (snapshot.ok) {
    return snapshot.files.length
      ? `Uncommitted files were copied to ${snapshot.dir}.`
      : `The working folder was checked; there were no uncommitted files. Snapshot: ${snapshot.dir}.`;
  }
  return `The uncommitted files could not be snapshotted (${snapshot.reason}).`;
}
