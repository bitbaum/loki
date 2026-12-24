/**
 * What happens after an automated run failed (R118): it goes again, on the
 * same AI tool or the next one, or says what it needs. Nobody was looking when
 * it failed, so the answer is written down, never only shown.
 *
 * The person's switching policy decides (lib/switch-policy): a tool that is
 * automatic starts by itself, any other asks with one tap. One follow-up per
 * run, and a second attempt that fails is not sent a third time. Pure.
 */
import { looksLikeAgentCapacityIssue, looksLikeAgentNoAnswer } from "@/lib/agent-resolution";
import { allowanceOf } from "@/lib/agents/low-allowance";
import { decideAutoReimplement } from "@/lib/feedback/auto-reimplement-policy";
import { planHandoff, type HandoffMachine } from "@/lib/handoff/plan";
import { maySwitchAutomatically, type SwitchPolicy } from "@/lib/switch-policy";

export type RunFollowUp = {
  at: string;
  kind: "started" | "asked" | "stopped";
  /** What was done, or what the run needs, in one sentence. */
  line: string;
  /** The AI tool it goes on with. */
  tool?: string;
  runId?: string;
};

export type FailedRun = {
  id: string;
  projectKey: string;
  adapter: string;
  outcome: string | null;
  error: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  priorRunId: string | null;
  followUp: RunFollowUp | null;
  /** A person sent it and is told when it closes. */
  sentByPerson: boolean;
};

const FAILED = new Set(["error", "timeout", "hang"]);
/** Older failures are listed, not started again hours later out of nowhere. */
export const FOLLOW_UP_WINDOW_MS = 3 * 60 * 60_000;

/** What a run gets when nobody could follow it up in time: no machine
 *  reported, or Loki itself was away. Silence would read as "being handled". */
export const TOO_LATE_LINE =
  "Loki did not get to it in time, and does not start old work by itself. Run it again if you still want it.";

/** The failed automated runs nobody has followed up yet, newest first. */
export function runsToFollowUp(runs: readonly FailedRun[], now: number): FailedRun[] {
  return unanswered(runs).filter((r) => now - r.finishedAt!.getTime() <= FOLLOW_UP_WINDOW_MS);
}

/** The ones it is too late for: they get TOO_LATE_LINE, never a new start. */
export function runsMissed(runs: readonly FailedRun[], now: number): FailedRun[] {
  return unanswered(runs).filter((r) => now - r.finishedAt!.getTime() > FOLLOW_UP_WINDOW_MS);
}

function unanswered(runs: readonly FailedRun[]): FailedRun[] {
  return runs.filter((r) => {
    const ended = r.finishedAt?.getTime();
    if (!r.outcome || !FAILED.has(r.outcome) || !ended || r.followUp || r.sentByPerson)
      return false;
    // Something newer runs or ran on the project: that is the answer to it.
    return !runs.some(
      (o) =>
        o.projectKey === r.projectKey && o.id !== r.id && o.startedAt.getTime() > ended - 60_000,
    );
  });
}

export type FollowUpPlan =
  | { kind: "start"; tool: string; toolName: string; why: string }
  | { kind: "ask"; tool: string; toolName: string; why: string }
  | { kind: "stop"; line: string };

export function planFollowUp(input: {
  run: Pick<FailedRun, "adapter" | "error" | "outcome" | "priorRunId">;
  machines: readonly HandoffMachine[];
  order: readonly string[] | null;
  policy: SwitchPolicy;
  toolName: (id: string) => string;
}): FollowUpPlan {
  const { run, policy } = input;
  const error = run.error?.trim() ?? "";
  const name = input.toolName(run.adapter);
  if (run.priorRunId) {
    return { kind: "stop", line: "It failed twice, so it was not sent again. Open it to see why." };
  }
  const decision = decideAutoReimplement(error || run.outcome, null);
  if (!decision.retry) {
    return {
      kind: "stop",
      line:
        decision.reason === "needs-auth"
          ? `${name} is signed out. Sign it in under Compute, then run it again.`
          : decision.reason === "needs-workspace"
            ? "The project's folder could not be opened there. Check its repository, then run it again."
            : "Loki cannot send it again as it was. Open it to see why.",
    };
  }
  const spent = looksLikeAgentCapacityIssue(error);
  const again = input.machines
    .filter((m) => m.online)
    .flatMap((m) => m.tools.filter((t) => t.id === run.adapter && t.startable && !t.lastResort));
  // On the last of its limit the next tool gets it (R905).
  const nearlyOut = again.length > 0 && again.every((t) => allowanceOf(t.left) === "kept");
  const same = again.length > 0 && !nearlyOut;
  if (same && !spent && !looksLikeAgentNoAnswer(error)) {
    const why = run.outcome === "timeout" ? "it ran out of time" : "it stopped partway";
    return {
      kind: maySwitchAutomatically(policy, { tool: run.adapter }) ? "start" : "ask",
      tool: run.adapter,
      toolName: name,
      why,
    };
  }
  const home = input.machines.find((m) => m.online)?.id ?? "cloud";
  const plan = planHandoff({
    fromTool: run.adapter,
    fromMachine: home,
    machines: input.machines,
    order: input.order,
    policy,
  });
  const why = spent
    ? `${name} ran out of its limit`
    : nearlyOut
      ? `${name} is nearly out of its limit`
      : `${name} did not answer`;
  if (plan.kind === "none") return { kind: "stop", line: `${why}. ${plan.why}` };
  return {
    kind: plan.kind === "automatic" ? "start" : "ask",
    tool: plan.target.tool,
    toolName: plan.target.toolName,
    why,
  };
}

export type RunRetryPayload = { kind: "run_retry"; runId: string; tool: string };

export function parseRunRetryPayload(raw: unknown): RunRetryPayload | null {
  const p = (raw ?? {}) as Record<string, unknown>;
  return p.kind === "run_retry" && typeof p.runId === "string" && typeof p.tool === "string"
    ? { kind: "run_retry", runId: p.runId, tool: p.tool }
    : null;
}
