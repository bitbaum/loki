import { SWITCHABLE_AI_TOOLS, type SwitchableAiTool } from "@/config/machines";

/** The switchable AI tools an account turned on, from users.fleet_settings.
 *  Pure — lib/machines/ai-tools reads and writes the row. */
export function aiToolsFromSettings(settings: unknown): SwitchableAiTool[] {
  const raw = (settings as { aiTools?: Record<string, unknown> } | null)?.aiTools;
  if (!raw || typeof raw !== "object") return [];
  return SWITCHABLE_AI_TOOLS.filter((id) => raw[id] === true);
}
