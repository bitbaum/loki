/**
 * The runs that are open, each with what is known of it: the rule Activity
 * and Home already use (openRunState), plus who works on it and where. What
 * counts as working is decided in one place, lib/status/work-now, which reads
 * these beside the machines' own sessions.
 */
import { openRunSignalsFromPayload, openRunState } from "@/lib/open-run-state";
import { aiToolName } from "@/lib/prd-build/tool-name";
import { LOKI_CLOUD_NAME } from "@/lib/machine-name";
import { modelLabel } from "@/lib/claude-transcript";
import type { OrchestrationRunPayload } from "@/db/schema/orchestration-runs";
import type { OpenRun } from "./model";

export type OpenRunRow = {
  id: string;
  projectKey: string | null;
  adapter: string;
  startedAt: Date;
  finishedAt: Date | null;
  payload: OrchestrationRunPayload | null;
};

export function openRunsOf(rows: readonly OpenRunRow[], nowMs: number): OpenRun[] {
  return rows.flatMap((r) => {
    const tab = r.payload?.sessionTab ?? r.projectKey;
    if (r.finishedAt || !tab) return [];
    const signals = openRunSignalsFromPayload(r.startedAt, r.payload);
    const ranOn = r.payload?.ranOn;
    return [
      {
        id: r.id,
        projectKey: r.projectKey ?? tab,
        tab,
        title: r.payload?.sessionTitle ?? null,
        aiTool: r.adapter ? aiToolName(r.adapter) : null,
        model: r.payload?.model ? modelLabel(r.payload.model) : null,
        machine: ranOn?.channel === "cloud" ? LOKI_CLOUD_NAME : (ranOn?.hostname ?? null),
        channel: ranOn?.channel ?? null,
        state: openRunState(signals, nowMs),
        blocked: signals.blocked ?? null,
        // Typed into the session is heard from too: it was picked up.
        heardAt: signals.lastProgressAt ?? signals.deliveredAt ?? null,
        startedAt: r.startedAt.toISOString(),
      },
    ];
  });
}
