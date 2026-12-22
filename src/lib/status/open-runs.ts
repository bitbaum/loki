/**
 * Runs an AI tool is working on now, by the rule Activity and Home already
 * use (openRunState). The status model counts what the machines' terminals
 * print; a sealed run prints where that scan cannot see, so Activity listed
 * three running agents under "Nothing is being built right now" (seen 22 Dec
 * 2026). Both readings now go through workLine.
 */
import { openRunSignalsFromPayload, openRunState } from "@/lib/open-run-state";
import { aiToolName } from "@/lib/prd-build/tool-name";
import { projectTitle } from "@/lib/project-display";
import { LOKI_CLOUD_NAME } from "@/lib/machine-name";
import type { OrchestrationRunPayload } from "@/db/schema/orchestration-runs";
import type { WorkingRun } from "./model";

export type OpenRunRow = {
  projectKey: string | null;
  adapter: string;
  startedAt: Date;
  finishedAt: Date | null;
  payload: OrchestrationRunPayload | null;
};

export function workingRunsOf(rows: readonly OpenRunRow[], nowMs: number): WorkingRun[] {
  return rows
    .filter(
      (r) =>
        !r.finishedAt &&
        openRunState(openRunSignalsFromPayload(r.startedAt, r.payload), nowMs) === "running",
    )
    .map((r) => ({
      project: projectTitle({ name: r.projectKey ?? "" }),
      tab: r.payload?.sessionTab ?? r.projectKey ?? "",
      aiTool: r.adapter ? aiToolName(r.adapter) : null,
      machine:
        r.payload?.ranOn?.channel === "cloud"
          ? LOKI_CLOUD_NAME
          : (r.payload?.ranOn?.hostname ?? null),
    }));
}
