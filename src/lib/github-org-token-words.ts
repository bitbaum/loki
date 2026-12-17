/**
 * The words for the server GitHub token's health (github-org-token.ts), pure so
 * Settings can render them in the browser.
 */

/** What the server's org token answered when GitHub was last asked. */
export type OrgTokenHealth =
  | { state: "works"; checkedAt: string }
  | { state: "refused"; status: number; checkedAt: string; refusedAt: string }
  | { state: "unknown"; checkedAt: string }
  | { state: "not-set" };

/** The plain words for an org token's health, for Settings. Never the value. */
export function orgTokenHealthWords(
  health: OrgTokenHealth,
  formatTime: (iso: string) => string = (iso) => iso,
): {
  label: string;
  sentence: string | null;
} {
  switch (health.state) {
    case "works":
      return { label: "works", sentence: null };
    case "not-set":
      return { label: "not set", sentence: null };
    case "unknown":
      return { label: "not checked", sentence: null };
    case "refused":
      return {
        label: `refused (${health.status})`,
        sentence: `Coding sessions push with the server's GitHub token. It was refused at ${formatTime(health.refusedAt)}: sessions cannot push until it is replaced.`,
      };
  }
}
