import { modelLabel } from "@/lib/claude-transcript";
import { providerLabel } from "@/lib/agent-labels";

/** The AI tool a session runs, as a person names it: "Claude", "Codex". */
export function sessionToolName(provider: string | null | undefined): string | null {
  const id = provider?.trim().toLowerCase();
  if (!id) return null;
  return providerLabel(id === "agent" ? "cursor" : id);
}

/**
 * What a session runs on, said the same way in its row, its header, its tab
 * and its details (R35): "Codex · gpt-5.2 · medium". What nobody reported is
 * said to be unknown, never filled in from a preference.
 */
export function sessionToolLine(s: {
  provider: string | null | undefined;
  model: string | null | undefined;
  effort?: string | null;
}): string {
  const tool = sessionToolName(s.provider);
  return [
    tool ?? "AI tool unknown",
    s.model ? modelLabel(s.model) : tool ? "model unknown" : null,
    s.effort,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A session's folder as a person writes it: "~/dev/loki", not the server's
 *  whole path, and without a minted name's code. Null when there is none. */
export function sessionPlace(folder: string | null | undefined): string | null {
  const path = folder?.trim();
  if (!path) return null;
  return path
    .replace(/-refresh-[0-9a-f]{32}(?=\/|$)/, "")
    .replace(/^(?:\/home\/[^/]+|\/Users\/[^/]+|\/root)(?=\/|$)/, "~");
}

/** The line under an open session's name: where it is, by what is recorded. */
export function sessionWhereLine(input: {
  tool: string | null;
  machine: string | null;
  folder: string | null | undefined;
  branch: string | null | undefined;
}): string {
  return [
    input.tool,
    input.machine,
    sessionPlace(input.folder),
    input.branch ? `branch ${input.branch}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
