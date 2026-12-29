/**
 * Is a session stopped at its AI tool's usage limit (R89)?
 *
 * The tool stays open at the wall, so no exit says so; its screen does. A
 * session that merely talks about limits prints on, so the words count only
 * once the screen has been still for a while, and the server hands the work
 * on only when the tool's own limits say it is out as well. Pure.
 */
export const LIMIT_QUIET_MS = 60_000;

/** Screens position words with cursor moves, so the spaces may be missing. */
const words = (text: string) => text.split(/\s+/).join("\\s*");

const WALL = new RegExp(
  [
    // Claude Code
    `you.{0,3}ve${words(" hit your")}.{0,24}limit`,
    `you.{0,3}ve${words(" reached your")}.{0,24}limit`,
    words("Claude usage limit reached"),
    `(?:5-hour|weekly|session)\\s*limit\\s*reached`,
    words("out of extra usage"),
    // Codex and Cursor say "You've hit your usage limit"; Antigravity / Gemini:
    words("usage limit reached for"),
    `you\\s*have\\s*exhausted\\s*your.{0,40}(?:capacity|quota)`,
    `(?:quota|token\\s*limit|rate\\s*limit)\\s*(?:exceeded|reached|exhausted)`,
    words("out of tokens"),
    words("credits exhausted"),
  ].join("|"),
  "i",
);

const plain = (screen: string) =>
  screen.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\x1b\][^\x07]*\x07/g, "");

export function atUsageLimit(
  screen: string | null | undefined,
  quietMs: number | null | undefined,
): boolean {
  if (!screen || quietMs == null || quietMs < LIMIT_QUIET_MS) return false;
  return WALL.test(plain(screen).slice(-1500));
}
