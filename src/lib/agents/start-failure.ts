/**
 * Why a program that is there does not start, in words. "Not installed" was
 * said of a Claude Code whose file was only busy (R137.9), which sends a
 * person to install what they have.
 */
const WORDS: Record<string, string> = {
  ETXTBSY: "its file is busy, another program still has it open",
  EACCES: "this user may not run its file",
  ENOEXEC: "its file is damaged or for another kind of computer",
  EIO: "its file cannot be read from the disk",
  ENOMEM: "the computer has no memory left for it",
  EAGAIN: "the computer cannot start another process",
};

/** Null when it did start, whatever it answered, or was only slow. */
export function cannotStart(error: unknown): string | null {
  const e = error as { code?: unknown; errno?: unknown } | null;
  if (!e || typeof e.code !== "string") return null;
  if (e.code === "ENOENT") return "its file is not there";
  // Node's own refusals (ERR_…, a full output buffer) say nothing about the file.
  if (!/^E[A-Z0-9]+$/.test(e.code) || e.code === "ETIMEDOUT") return null;
  return WORDS[e.code] ?? `the computer refused to start it (${e.code})`;
}
