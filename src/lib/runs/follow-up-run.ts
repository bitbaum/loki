/** Failed automated runs go again, ask, or say what they need (R118). */
import { listFailedRunFacts, mergeRunPayload } from "@/db/queries/orchestration-runs";
import { getUserPreferences } from "@/db/queries/user-preferences";
import { enqueueAction } from "@/lib/actions/enqueue-action";
import { loadLaunchMachines } from "@/lib/agents/launch-machines-load";
import { providerLabel } from "@/config/quota-alternatives";
import { ACTION_TYPE } from "@/lib/constants/statuses";
import { readSwitchPolicy } from "@/lib/machines/switch-policy-store";
import { projectTitle } from "@/lib/project-display";
import { retryProjectRun } from "@/lib/project-retry";
import { savedProviderOrder } from "@/lib/provider-switch";
import { offerHeldStarts } from "@/lib/reroute-queue";
import { watchWasteSoon } from "@/lib/waste/watch";
import { releaseHeldJobs } from "./tool-choice";
import {
  TOO_LATE_LINE,
  planFollowUp,
  runsMissed,
  runsToFollowUp,
  type RunFollowUp,
  type RunRetryPayload,
} from "./follow-up";

const LOOK_BACK_MS = 24 * 60 * 60_000;

export async function followUpFailedRuns(userId: string, now = Date.now()): Promise<number> {
  const failed = await listFailedRunFacts(userId, LOOK_BACK_MS);
  for (const run of runsMissed(failed, now))
    await mergeRunPayload(run.id, {
      followUp: { at: new Date(now).toISOString(), kind: "stopped", line: TOO_LATE_LINE },
    });
  const due = runsToFollowUp(failed, now);
  if (due.length === 0) return 0;
  const [{ machines }, policy, prefs] = await Promise.all([
    loadLaunchMachines(userId),
    readSwitchPolicy(userId),
    getUserPreferences(userId).catch(() => null),
  ]);
  const order = savedProviderOrder(prefs?.agentOrder);
  for (const run of due) {
    const project = projectTitle({ name: run.projectKey });
    const plan = planFollowUp({ run, machines, order, policy, toolName: providerLabel });
    const write = (f: Omit<RunFollowUp, "at">) =>
      mergeRunPayload(run.id, { followUp: { at: new Date(now).toISOString(), ...f } });
    if (plan.kind === "stop") {
      await write({ kind: "stopped", line: plan.line });
      continue;
    }
    const again = plan.tool === run.adapter ? "again" : `on ${plan.toolName}`;
    if (plan.kind === "ask") {
      const payload: RunRetryPayload = { kind: "run_retry", runId: run.id, tool: plan.tool };
      await enqueueAction(
        userId,
        {
          type: ACTION_TYPE.OTHER,
          title: `Run ${project}'s job ${again}`,
          description: `The last automated run did not finish: ${plan.why}. The same request goes ${again}${
            plan.tool === run.adapter ? ` on ${plan.toolName}` : ""
          }.`,
          reasoning: "Your switching policy asks before this AI tool starts by itself.",
          payload,
        },
        { origin: "loki" },
      );
      await write({ kind: "asked", tool: plan.tool, line: `Waits for your yes to run ${again}.` });
      continue;
    }
    // Written first: a crash in between must not send it twice.
    await write({ kind: "started", tool: plan.tool, line: `Loki ran it ${again}.` });
    const sent = await retryProjectRun(userId, run.id, {
      agent: plan.tool,
      auto: { because: plan.why },
    });
    await write(
      sent.ok
        ? {
            kind: "started",
            tool: plan.tool,
            line: `Loki ran it ${again}.`,
            ...(sent.runId ? { runId: sent.runId } : {}),
          }
        : { kind: "stopped", line: `Loki could not run it ${again}: ${sent.error}` },
    );
  }
  return due.length;
}

const lastLook = new Map<string, number>();
/** From the heartbeat: at most every few minutes per account, never throws. */
export function followUpSoon(userId: string, now = Date.now()): void {
  // Its own clock: waste is said within a minute or it is not worth saying.
  watchWasteSoon(userId, now);
  if (now - (lastLook.get(userId) ?? 0) < 3 * 60_000) return;
  lastLook.set(userId, now);
  void Promise.all([
    followUpFailedRuns(userId, now),
    releaseHeldJobs(userId),
    offerHeldStarts(userId, now),
  ]).catch((e: unknown) => console.error("[follow-up]", e instanceof Error ? e.message : e));
}
