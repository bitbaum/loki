/**
 * The model and effort for a job nobody named one for (R93): from what the
 * machine reports, this account's policy and how earlier runs ended. Null
 * leaves the usual order: the project's choice, then the tool's own default.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { fleetOutcomeCounts, routingOutcomeCounts } from "@/db/queries/routing-evidence";
import { getRuntimeSnapshot } from "@/db/queries/runtime-snapshots";
import type { BuilderChannel } from "@/lib/constants/statuses";
import {
  candidatesFromInventory,
  routeJob,
  routeNotes,
  type RouteNotes,
} from "@/lib/autopilot-routing";
import { evidenceWithFleet } from "@/lib/routing-outcomes";
import { SWITCHABLE_AI_TOOLS } from "@/config/machines";
import { aiToolsFromSettings } from "@/lib/machines/ai-tools-rules";
import { policyFromFleetSettings } from "@/lib/switch-policy";

export type RoutedJob = {
  model: string;
  effort: string;
  reason: string;
  notes: RouteNotes | null;
};

export async function routeForJob(
  userId: string,
  job: {
    itemId: string;
    text: string;
    tool: string;
    channel: BuilderChannel;
    failedOn: { model: string; effort?: string | null } | null;
  },
): Promise<RoutedJob | null> {
  try {
    const snap = await getRuntimeSnapshot(userId, job.channel).catch(() => null);
    const candidates = candidatesFromInventory(
      snap?.providerInventory ?? [],
      job.channel === "cloud" ? "Loki Cloud" : "Computer",
      Date.now(),
    ).filter((c) => c.aiTool === job.tool);
    if (!candidates.length) return null;
    const [row, own, fleet] = await Promise.all([
      db.query.users.findFirst({ where: eq(users.id, userId), columns: { fleetSettings: true } }),
      // Earlier results are a help, never a condition.
      routingOutcomeCounts(userId).catch(() => []),
      fleetOutcomeCounts(),
    ]);
    const on = new Set<string>(aiToolsFromSettings(row?.fleetSettings));
    const decision = routeJob({
      itemId: job.itemId,
      text: job.text,
      candidates,
      policy: policyFromFleetSettings(row?.fleetSettings),
      now: Date.now(),
      off: SWITCHABLE_AI_TOOLS.filter((id) => !on.has(id)),
      evidence: evidenceWithFleet(own, fleet),
      failedOn: job.failedOn,
    });
    if (!decision.chosen || decision.needsApproval) return null;
    return {
      model: decision.chosen.model,
      effort: decision.chosen.effort,
      reason: decision.reason,
      notes: routeNotes(decision),
    };
  } catch {
    return null;
  }
}
