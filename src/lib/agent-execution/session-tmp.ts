/**
 * A session's own /tmp, kept outside its container (R67).
 *
 * The container is removed when it ends, and its /tmp went with it: on 21 Dec
 * 2026 an agent had put its working folder there and 18 files were lost when
 * the box was stopped for memory. Now /tmp is a folder on the machine, one per
 * session name, so what was there is there again when the session goes on.
 *
 * The folder lies outside the home every session of an account shares: a
 * session sees only its own, and cannot swap another's for a link to
 * somewhere it may not look.
 */
import fs from "node:fs";
import path from "node:path";

/** Kept this long after the session last started, then removed. */
export const SESSION_TMP_KEEP_MS = 7 * 24 * 60 * 60_000;

export function sessionTmpRoot(uid: number = process.getuid?.() ?? 1000): string {
  return path.join("/var/tmp", `loki-session-tmp-${uid}`);
}

/** Made if missing, for its owner only; false when it is not a folder of ours. */
function ownFolder(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { mode: 0o700 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") return false;
  }
  try {
    const st = fs.lstatSync(dir);
    return st.isDirectory() && st.uid === (process.getuid?.() ?? st.uid);
  } catch {
    return false;
  }
}

/** The folder for a session, ready to be its /tmp; null: the container's own. */
export function prepareSessionTmp(name: string, root = sessionTmpRoot()): string | null {
  if (!/^[A-Za-z0-9._-]+$/.test(name) || /^\.+$/.test(name)) return null;
  const dir = path.join(root, name);
  if (!ownFolder(root) || !ownFolder(dir)) return null;
  try {
    // The mark of a display that ran in the container before: a new one would
    // take the number for used.
    for (const entry of fs.readdirSync(dir))
      if (/^\.X\d+-lock$/.test(entry)) fs.rmSync(path.join(dir, entry), { force: true });
    const now = new Date();
    fs.utimesSync(dir, now, now);
  } catch {
    // Still a usable folder.
  }
  return dir;
}

/** Remove what no session has used for a week. `live`: containers there now. */
export function sweepSessionTmp(
  live: readonly string[],
  now = Date.now(),
  root = sessionTmpRoot(),
): string[] {
  const gone: string[] = [];
  let names: string[] = [];
  try {
    names = fs.readdirSync(root);
  } catch {
    return gone;
  }
  for (const name of names) {
    if (live.some((c) => c === name || c.startsWith(`${name}-`))) continue;
    const dir = path.join(root, name);
    try {
      if (now - fs.lstatSync(dir).mtimeMs < SESSION_TMP_KEEP_MS) continue;
      fs.rmSync(dir, { recursive: true, force: true });
      gone.push(name);
    } catch {
      // Tried again at the next start.
    }
  }
  return gone;
}
