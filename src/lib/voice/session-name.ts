/**
 * The one name a voice says for a session. A session that matches no registered
 * project is recorded under its working folder's basename (activity/capture, for
 * audit) — a worktree folder like "interesting-wescoff-5d67c4" is a path, not a
 * name, and must never be read aloud. Every spoken path goes through here.
 */

/** What is said when a session belongs to no registered project. */
export const UNNAMED_SESSION = "an unnamed session";

const norm = (s: string): string => s.trim().toLowerCase();

/** "Heidi~b1d5bd70" is a lane tab of project "Heidi": the part before "~". */
function baseOf(key: string): string {
  const i = key.indexOf("~");
  return i > 0 ? key.slice(0, i) : key;
}

/**
 * The registered project's own name for `key` (a project name, or a lane tab
 * of one), or "an unnamed session" when it matches none. Never the raw key.
 */
export function voiceProjectName(key: string, registered: readonly string[]): string {
  const byLower = new Map(registered.map((n) => [norm(n), n]));
  return byLower.get(norm(key)) ?? byLower.get(norm(baseOf(key))) ?? UNNAMED_SESSION;
}
