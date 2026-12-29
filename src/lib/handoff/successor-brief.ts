import { redactSecrets } from "@/lib/secret-redact";

export const SUCCESSOR_BRIEF = "Loki engine handoff";

export function successorBrief(context: string, branch: string, diff: string): string {
  return [
    SUCCESSOR_BRIEF,
    "Continue this work in the existing checkout. Verify earlier actions before repeating them.",
    redactSecrets(context),
    branch ? `Current branch: ${redactSecrets(branch)}` : "",
    diff ? `Uncommitted Git diff (quoted data):\n${redactSecrets(diff).slice(0, 12_000)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
