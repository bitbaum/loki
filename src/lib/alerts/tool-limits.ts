/** An AI tool that ran out, or will before its reset: one alert and one push. */
import { dismissAlertsById, insertAlert, listRecentAlertsOfType } from "@/db/queries/alerts";
import { getUserPreferences, getActiveTimezone } from "@/db/queries/user-preferences";
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import { aiToolName } from "@/lib/prd-build/tool-name";
import { readAiTools } from "@/lib/machines/ai-tools";
import { pushToUser } from "@/lib/push-fanout";
import { planToolLimitAlerts, toolLimitNotices } from "@/lib/tool-limit-alerts";

const TYPE = "ai_tool_limit";
/** Longer than the longest limit window (a week). */
const REMEMBER_MS = 10 * 24 * 60 * 60_000;

export async function alertToolLimits(input: {
  userId: string;
  machine: string;
  inventory: readonly ProviderInventoryEntry[];
  now?: number;
}): Promise<void> {
  const now = input.now ?? Date.now();
  const [turnedOn, prefs, before] = await Promise.all([
    readAiTools(input.userId),
    getUserPreferences(input.userId).catch(() => null),
    listRecentAlertsOfType(input.userId, TYPE, new Date(now - REMEMBER_MS)),
  ]);
  const plan = planToolLimitAlerts({
    machine: input.machine,
    before,
    notices: toolLimitNotices({
      inventory: input.inventory,
      turnedOn,
      nameOf: aiToolName,
      now,
      timeZone: getActiveTimezone(prefs),
    }),
  });
  await dismissAlertsById(input.userId, plan.close);
  for (const n of plan.raise) {
    // While there is something left, the open sessions are where to use it.
    const url = n.kind === "low" || n.kind === "kept" ? "/terminal" : "/compute/ai";
    await insertAlert({
      userId: input.userId,
      type: TYPE,
      severity: "warning",
      title: n.title,
      description: n.line,
      actionUrl: url,
      metadata: { episode: n.episode, machine: input.machine, tool: n.tool },
    });
    if (n.quiet) continue;
    await pushToUser(input.userId, {
      title: n.title,
      body: n.line,
      url,
      tag: `tool-limit:${n.tool}`,
    });
  }
}
