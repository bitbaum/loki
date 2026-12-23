/**
 * Whether a session's working folder survives a restart (R67). On 21 Dec 2026
 * a Codex session worked in a container's /tmp: when the container went, 18
 * files that were nowhere else went with it.
 */
import { realpathSync, statfsSync } from "node:fs";
import { tmpdir } from "node:os";

/** Filesystems that live in memory: tmpfs and ramfs. */
const IN_MEMORY = new Set([0x01021994, 0x858458f6]);
const TEMPORARY = ["/tmp", "/var/tmp", "/dev/shm", "/run"];

const inside = (dir: string, root: string) => dir === root || dir.startsWith(`${root}/`);

/** True when what is in `dir` can be gone after a restart. */
export function isTemporaryFolder(
  dir: string,
  look: { real?: (p: string) => string; type?: (p: string) => number } = {},
): boolean {
  let at = dir;
  try {
    at = (look.real ?? realpathSync)(dir);
  } catch {
    // Not there yet: judged by its name.
  }
  if ([...TEMPORARY, tmpdir()].some((root) => inside(at, root))) return true;
  try {
    return IN_MEMORY.has((look.type ?? ((p) => statfsSync(p).type))(at));
  } catch {
    return false;
  }
}
