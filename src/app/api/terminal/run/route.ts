import { type NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { getApiUserId } from "@/lib/session";
import { isValidUuid } from "@/lib/utils";
import {
  getLatestRunForProjectKey,
  getOrchestrationRunById,
} from "@/db/queries/orchestration-runs";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import {
  ensureRunFixShipping,
  hydrateFeedbackSnapshot,
} from "@/lib/feedback/attach-work";
import { deriveFeedbackWork } from "@/lib/feedback/work-phase";
import { FEEDBACK_STATUS } from "@/lib/constants/statuses";
import { buildTerminalRunView } from "@/lib/terminal-run-view";

/**
 * GET /api/terminal/run?project=X&run=Y
 *
 * Commentary for the Terminal Loki rail: the same run Watch is looking at,
 * collapsed to phase + next action, plus — once the agent finished — the fix
 * ledger's PR / diff / CI / deploy / live preview so the captain can see the
 * change without reading scrollback.
 */
export async function GET(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);

  const project = req.nextUrl.searchParams.get("project")?.trim() || null;
  const runParam = req.nextUrl.searchParams.get("run")?.trim() || null;
  if (runParam && !isValidUuid(runParam)) return jsonError("Invalid run id", 400);
  if (!project && !runParam) return jsonError("project or run is required", 400);

  const run = runParam
    ? await getOrchestrationRunById(userId, runParam)
    : project
      ? await getLatestRunForProjectKey(userId, project)
      : null;
  if (!run) return jsonOk({ view: null });

  // One hydrate, shared with the inbox row, Watch and Implement's guard. This
  // route used to keep its own copy, and that copy still fell back to "any
  // builder will do" when the channel was unknown — reporting a local run
  // healthy whenever the cloud box happened to be up.
  const snap = await hydrateFeedbackSnapshot(userId, run);

  const projectRow = run.projectId
    ? await getUserProjectByEntityId(userId, run.projectId).catch(() => null)
    : null;
  // Refresh the ledger here too — Feedback inbox was the only caller, so a
  // Control/Terminal custom dispatch never stamped payload.fix and the rail
  // had nothing to show but scrollback.
  const fix = await ensureRunFixShipping(userId, run, projectRow).catch(() => snap?.fix ?? null);
  if (snap && fix) snap.fix = fix;

  const work = deriveFeedbackWork(FEEDBACK_STATUS.DISPATCHED, snap);
  const view = buildTerminalRunView({
    runId: run.id,
    projectKey: run.projectKey,
    work,
    lastProgressAt: snap?.lastProgressAt ?? null,
    error: snap?.error ?? null,
    liveUrl: projectRow?.liveUrl ?? null,
    fix,
  });

  return jsonOk({ view });
}

export const runtime = "nodejs";
