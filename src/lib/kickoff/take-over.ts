import {
  getProjectAccess,
  transferProjectOwnership,
  upsertProjectMember,
} from "@/db/queries/project-access";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { userProjects } from "@/db/schema/user-projects";
import { logDebug } from "@/db/queries/debug-logs";
import { dismissActiveAlertsByType } from "@/db/queries/alerts";
import { isFleetInfrastructureAllowed } from "@/lib/execution-access";
import { dispatchStep } from "@/lib/kickoff/steps";
import { injectPrompt } from "@/lib/inject-core";
import { orangeCatOriginOf } from "@/lib/integrations/orangecat-run-update";
import { getOrchestrationRunById } from "@/db/queries/orchestration-runs";
import { listQueuedBuilds } from "@/db/queries/queued-builds";

export type TakeOverResult =
  | { ok: true; alreadyOwner: boolean; started: boolean; error?: string }
  | { ok: false; status: number; error: string };

/**
 * The operator takes a queued project over and starts its build.
 *
 * Existing paths only: the project moves into the operator's account through
 * transferProjectOwnership (the call the studio's client hand-over uses), which
 * leaves the person on it with an editor seat — their co-developer role. The
 * operator is made a member first because that call hands a project to a
 * member. Then "Start build" sends what the person asked for, as the
 * operator's OWN work, which routes to the operator's normal sandboxed cloud
 * lane: the task they wrote when one was saved, the project's first build
 * otherwise.
 * Owner-only, audited in debug_logs, idempotent: a project already the
 * operator's is not moved again, and a request that was started is not started
 * twice.
 */
export async function takeOverQueuedProject(
  operatorId: string,
  projectId: string,
): Promise<TakeOverResult> {
  if (!(await isFleetInfrastructureAllowed(operatorId))) {
    return { ok: false, status: 403, error: "Only the owner can take a project over." };
  }
  // The operator has no access yet, so read the owner from the row itself.
  const mine = await getProjectAccess(operatorId, projectId);
  let alreadyOwner = mine?.role === "owner";
  // A failed read stops here: starting the first build in place of the task
  // the person wrote would be the wrong work.
  const asked = (await listQueuedBuilds()).find((b) => b.projectId === projectId) ?? null;
  // Yours, and nothing waits on it any more: an earlier press started it.
  if (alreadyOwner && !asked) return { ok: true, alreadyOwner, started: true };
  if (!alreadyOwner) {
    const [row] = await db
      .select({ owner: userProjects.userId })
      .from(userProjects)
      .where(and(eq(userProjects.entityProjectId, projectId), eq(userProjects.isActive, true)))
      .limit(1);
    if (!row) return { ok: false, status: 404, error: "Project not found." };
    await upsertProjectMember(projectId, operatorId, "editor");
    const moved = await transferProjectOwnership(projectId, row.owner, operatorId);
    if (!moved.ok) {
      return { ok: false, status: 409, error: `Could not take it over (${moved.refusal}).` };
    }
    void logDebug({
      source: "kickoff/take-over",
      level: "info",
      message: "Operator took over a queued project",
      meta: { projectId, from: row.owner, to: operatorId },
    });
    alreadyOwner = false;
  }

  // Whoever asked from OrangeCat still waits for the end of it there.
  const saved = asked
    ? await getOrchestrationRunById(asked.requester.id, asked.runId).catch(() => null)
    : null;
  const orangecat = orangeCatOriginOf(saved?.payload);
  const started = asked?.prompt
    ? await injectPrompt(
        {
          tab: asked.projectName,
          projectId,
          allowHostedFallback: false,
          customPrompt: asked.prompt,
          ...(orangecat ? { orangecat } : {}),
        },
        operatorId,
      )
    : await dispatchStep(operatorId, projectId, { kind: "kickoff" });
  await dismissActiveAlertsByType(operatorId, "queued_build").catch(() => 0);
  const ok = started.body.ok === true;
  return {
    ok: true,
    alreadyOwner,
    started: ok,
    ...(ok
      ? {}
      : {
          error:
            typeof started.body.error === "string"
              ? started.body.error
              : "The build did not start.",
        }),
  };
}
