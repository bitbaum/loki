import {
  AI_TOOLS_OFF_UNTIL_CHOSEN,
  SWITCHABLE_AI_TOOLS,
  type SwitchableAiTool,
} from "@/config/machines";

const OFF_UNTIL_CHOSEN = new Set<string>(AI_TOOLS_OFF_UNTIL_CHOSEN);

/** The AI tools that are on for this account, from users.fleet_settings.
 *  Pure — lib/machines/ai-tools reads and writes the row.
 *  Grok and Cursor stay off until chosen. Every other session tool stays on
 *  until the person turns it off. */
export function aiToolsFromSettings(settings: unknown): SwitchableAiTool[] {
  const raw = (settings as { aiTools?: Record<string, unknown> } | null)?.aiTools;
  const chosen = raw && typeof raw === "object" ? raw : {};
  return SWITCHABLE_AI_TOOLS.filter((id) =>
    OFF_UNTIL_CHOSEN.has(id) ? chosen[id] === true : chosen[id] !== false,
  );
}
