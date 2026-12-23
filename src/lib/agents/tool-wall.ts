/** Why an AI tool cannot start on a machine now: its true state, never "not
 *  installed" for a tool that is there (R70). Pure. */
import type { LaunchToolState, LaunchToolView } from "@/lib/agents/launch-tool-state";
import type { ProviderBlock, ToolWall } from "@/lib/provider-switch";

const BLOCK: Partial<Record<LaunchToolState, ProviderBlock>> = {
  not_installed: "not-installed",
  out_of_limit: "spent",
  not_signed_in: "signed-out",
  check_failed: "failing",
  turned_off: "off",
};

export function toolWall(
  tool: Pick<LaunchToolView, "label" | "state" | "reason" | "resetAt">,
  where: string,
): ToolWall | null {
  const block = BLOCK[tool.state];
  if (!block) return null;
  const words: Record<ProviderBlock, string> = {
    "not-installed": `${tool.label} is not installed on ${where}.`,
    spent: `${tool.label} on ${where}: ${tool.reason}`,
    "signed-out": `${tool.label} is installed on ${where}, but signed out.`,
    failing: `${tool.label} is installed on ${where}, but did not answer its last check.`,
    off: `${tool.label} is turned off on ${where}.`,
  };
  return { block, because: words[block], resetsAt: tool.resetAt };
}
