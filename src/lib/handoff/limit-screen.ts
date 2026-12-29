import { limitReachedOn } from "@/lib/quota-reading";
/** Wait for the CLI to settle before treating its diagnostic as a stop. */
export const LIMIT_QUIET_MS = 60_000;

const plain = (screen: string) =>
  screen
    .replace(/\x1b\[\d*C/g, " ")
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b\][^\x07]*\x07/g, "");

/** Only the category and epoch reset leave the runner. */
export function engineLimit(
  engine: string,
  model: string | null,
  screen: string,
  observedAt: number,
): { engine: string; model: string | null; until: number | null } | null {
  const lines = plain(screen)
    .slice(-2000)
    .split(/[\r\n]+/)
    .map((line) => line.replace(/you\s*[’']ve/gi, "you've"));
  const limit = limitReachedOn(lines, observedAt);
  return limit ? { engine, model, until: limit.resetsAt } : null;
}

export function atUsageLimit(
  screen: string | null | undefined,
  quietMs: number | null | undefined,
): boolean {
  if (!screen || quietMs == null || quietMs < LIMIT_QUIET_MS) return false;
  return engineLimit("", null, screen, Date.now() - quietMs) !== null;
}
