/** The branch work travels on when it changes machines. Pure, for server and runner. */

/** A branch name git accepts, unique per hand-off: `loki/continue/<tab>-<utc>`. */
export function handoffBranch(tab: string, now: Date): string {
  const slug =
    tab
      .toLowerCase()
      .replace(/~[0-9a-f]+$/, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "session";
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "")
    .replace("T", "-");
  return `loki/continue/${slug}-${stamp}`;
}

/** The first runner that can send a session's work itself (agent-execution/send-work). */
export const SENDS_WORK_FROM = "0.8.95";

/** The only branches a machine sends work to: never one a person or a release uses. */
export function isHandoffBranch(branch: string): boolean {
  return /^loki\/continue\/[a-z0-9-]{1,80}$/.test(branch);
}
