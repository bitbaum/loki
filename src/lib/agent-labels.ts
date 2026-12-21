// Leaf file with the agent ID list + label map. Intentionally has zero
// Node imports (no fs, no child_process, no path) so it can be safely
// imported from client components AND from the server-side registry.
//
// Labels come from the provider inventory (provider-specs.ts), the one
// table of tools a machine can report.

import { PROVIDERS } from "@/lib/agents/provider-specs";

export const ALL_AGENT_IDS = ["codex", "claude", "gemini", "cursor", "grok", "openclaw"] as const;
export type AnyAgentId = (typeof ALL_AGENT_IDS)[number];

function labelFromInventory(id: string): string | undefined {
  const spec = PROVIDERS.find((p) => p.id === id);
  if (!spec) return undefined;
  // Pricing and the sidebar name the product Antigravity. New session may
  // still say Gemini as the CLI's own short name.
  if (spec.id === "gemini") return spec.label;
  return spec.sessionLabel ?? spec.label;
}

/** Display labels for every agent ID — derived from the provider inventory. */
export const AGENT_LABELS: Record<AnyAgentId, string> = {
  claude: labelFromInventory("claude") ?? "Claude",
  codex: labelFromInventory("codex") ?? "Codex",
  cursor: labelFromInventory("cursor") ?? "Cursor",
  gemini: labelFromInventory("gemini") ?? "Antigravity",
  grok: labelFromInventory("grok") ?? "Grok",
  openclaw: "OpenClaw",
};

/** The name a person sees for a tool the runner reported. */
export function providerLabel(id: string): string {
  return (
    labelFromInventory(id) ??
    AGENT_LABELS[id as AnyAgentId] ??
    (id ? id[0]!.toUpperCase() + id.slice(1) : id)
  );
}
