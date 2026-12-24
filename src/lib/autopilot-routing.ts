/**
 * Autopilot routing: model, effort and machine per job (R93).
 *
 * Pure. Profiles come from the caller (the tool's own list, live quota,
 * recorded outcomes). Unknown quota is never treated as plenty. Grok is
 * never chosen automatically.
 */
import {
  chooseForItem,
  type Candidate,
  type Evidence,
  type OwnerRules,
  type QuotaReading,
  type RouterDecision,
  type WorkClass,
} from "@/lib/auto-mode/router";
import { NEVER_AUTOMATIC, maySwitchAutomatically, type SwitchPolicy } from "@/lib/switch-policy";
import { billsByUse } from "@/lib/agents/tool-order";
import { toolQuotaOf, type ToolLimits } from "@/lib/agents/tool-limits";

export type JobProfile = {
  workClass: WorkClass;
  taskType: string;
  risk: "low" | "medium" | "high";
  latency: "waiting" | "background";
  why: string;
};

const MECHANICAL =
  /\b(rename|typo|format|lint|hardcoded|stale value|mechanical|whitespace|comment)\b/i;
const HARD = /\b(concurren|race|deadlock|memory leak|security|auth|migration)\b/i;
const REVIEW = /\b(review|audit)\b/i;
const DESIGN = /\b(design|layout|ui|ux|screen)\b/i;
const RESEARCH = /\b(research|investigate|why)\b/i;

export function profileJob(text: string, weight?: string | null): JobProfile {
  const t = text.trim();
  if (HARD.test(t) || weight === "hard") {
    return {
      workClass: "hard",
      taskType: "hard",
      risk: "high",
      latency: "background",
      why: "hard or risky work",
    };
  }
  if (REVIEW.test(t)) {
    return {
      workClass: "review",
      taskType: "review",
      risk: "medium",
      latency: "background",
      why: "review",
    };
  }
  if (DESIGN.test(t)) {
    return {
      workClass: "design",
      taskType: "UI",
      risk: "medium",
      latency: "waiting",
      why: "design or UI",
    };
  }
  if (MECHANICAL.test(t) || weight === "mechanical") {
    return {
      workClass: "mechanical",
      taskType: "mechanical edit",
      risk: "low",
      latency: "background",
      why: "mechanical edit",
    };
  }
  if (RESEARCH.test(t)) {
    return {
      workClass: "long-context",
      taskType: "research",
      risk: "medium",
      latency: "background",
      why: "research",
    };
  }
  return {
    workClass: "routine",
    taskType: "routine",
    risk: "medium",
    latency: "background",
    why: "routine work",
  };
}

export type RouteInput = {
  itemId: string;
  text: string;
  weight?: string | null;
  candidates: Candidate[];
  evidence?: Evidence[];
  policy: SwitchPolicy;
  now: number;
  /** The AI tools this account has off: never used, whatever is installed. */
  off?: readonly string[];
  contextTokens?: number;
  /** The model whose attempt at this job failed: only a stronger one of the
   *  same tool, or the same one thinking harder, is an answer to that. */
  failedOn?: { model: string; effort?: string | null } | null;
};

export type RouteDecision = RouterDecision & {
  profile: JobProfile;
  needsApproval: boolean;
  approvalReason: string | null;
};

export function routeJob(input: RouteInput): RouteDecision {
  const profile = profileJob(input.text, input.weight);
  const escalated = input.failedOn ? strongerThan(input.candidates, input.failedOn) : null;
  const rules: OwnerRules = {
    neverTools: [...(input.off ?? [])],
    // Grok stays a candidate so it can be offered. Approval is decided after
    // the choice: it is never applied automatically.
    needsYes: {},
    paidUsageAllowed: false,
    reserve: {},
  };
  const decision = chooseForItem({
    itemId: input.itemId,
    workClass: profile.workClass,
    candidates: escalated ?? input.candidates,
    rules,
    evidence: input.evidence ?? [],
    contextTokens: input.contextTokens ?? 0,
    current: null,
    writtenBy: null,
    now: input.now,
  });
  const chosen = decision.chosen;
  const automatic = chosen
    ? maySwitchAutomatically(input.policy, {
        tool: chosen.aiTool,
        model: chosen.model,
        machine: chosen.machine,
        billed: chosen.paidBy !== "subscription" && chosen.paidBy !== "free_pool",
      })
    : false;
  const grok = chosen ? NEVER_AUTOMATIC.has(chosen.aiTool.toLowerCase()) : false;
  const needsApproval = Boolean(chosen) && (!automatic || grok);
  const quotaBit = chosen
    ? decision.considered.find((c) => c.candidate === chosen)?.quotaSays
    : null;
  const after = escalated ? `, after ${input.failedOn!.model} failed at it` : "";
  const reason = chosen
    ? `${chosen.model} ${chosen.effort}: ${profile.taskType}${quotaBit ? `, ${quotaBit}` : ""}${after}`
    : decision.reason;
  return {
    ...decision,
    reason,
    profile,
    needsApproval,
    approvalReason: needsApproval
      ? grok
        ? "Grok is never chosen automatically. Approve the switch to use it."
        : "Your switching policy asks before this change."
      : null,
  };
}

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

/** What could do better than the attempt that failed, or null when nothing
 *  could: the choice is then made as for any job. */
function strongerThan(
  candidates: readonly Candidate[],
  failed: { model: string; effort?: string | null },
): Candidate[] | null {
  const was = candidates.find((c) => c.model === failed.model);
  if (!was) return null;
  const stronger = candidates.filter((c) => c.aiTool === was.aiTool && c.strength > was.strength);
  if (stronger.length) return stronger;
  const level = EFFORTS.indexOf(failed.effort ?? "medium");
  const harder = candidates.filter(
    (c) => c.model === failed.model && EFFORTS.indexOf(c.effort) > level,
  );
  return harder.length ? harder : null;
}

/** What the session shows when the reason is opened (R93): the job as Loki
 *  read it, and the best try of every other model with why it lost. */
export type RouteNotes = {
  job: string;
  others: Array<{ model: string; why: string }>;
};

const RISK = { low: "little can break", medium: "some risk", high: "much can break" } as const;

export function routeNotes(decision: RouteDecision): RouteNotes | null {
  const best = decision.considered.find((c) => c.candidate === decision.chosen);
  if (!best?.parts) return null;
  const won = best.parts;
  const others = new Map<string, { score: number; why: string }>();
  for (const c of decision.considered) {
    const { model } = c.candidate;
    if (model === best.candidate.model) continue;
    const score = c.score ?? -1;
    if ((others.get(model)?.score ?? -2) >= score) continue;
    const less = c.parts
      ? (
          [
            ["not as fitting for this kind of work", won.fit - c.parts.fit],
            ["passed less often before", (won.quality ?? 0.5) - (c.parts.quality ?? 0.5)],
            ["less of its limit left", won.quota - c.parts.quota],
            ["it would cost extra", won.cost - c.parts.cost],
          ] as const
        ).reduce((a, b) => (b[1] > a[1] ? b : a))
      : null;
    others.set(model, {
      score,
      why: c.excluded ?? (less && less[1] > 0 ? less[0] : "about as good; the first by name won"),
    });
  }
  const { taskType, risk, latency } = decision.profile;
  return {
    job: `${taskType}, ${RISK[risk]}, ${latency === "waiting" ? "you are waiting for it" : "runs in the background"}`,
    others: [...others].slice(0, 5).map(([model, { why }]) => ({ model, why })),
  };
}

export function unknownQuota(source: string, readAt: number): QuotaReading {
  return { remaining: null, resetsAt: null, out: false, source, readAt };
}

/** Candidates from a machine's reported inventory. Models come from the tool. */
export function candidatesFromInventory(
  inventory: ReadonlyArray<{
    id: string;
    installed: boolean;
    auth: string;
    authVia?: string | null;
    authMode?: string | null;
    healthy: boolean;
    models?: string[];
    disabled?: boolean;
    probe?: { detail?: string | null } | null;
    limits?: ToolLimits | null;
  }>,
  machine: string,
  now: number,
): Candidate[] {
  const out: Candidate[] = [];
  for (const tool of inventory) {
    if (tool.disabled || !tool.installed) continue;
    const models = tool.models?.filter(Boolean) ?? [];
    if (!models.length) continue;
    const efforts = ["low", "medium", "high"];
    models.forEach((model, i) => {
      const strength = models.length === 1 ? 0.5 : 1 - i / (models.length - 1);
      for (const effort of efforts) {
        out.push({
          aiTool: tool.id,
          lab: tool.id,
          model,
          effort,
          machine,
          installed: true,
          signedIn: tool.auth !== "none" || tool.healthy,
          paidBy: billsByUse(tool) ? "own_key" : "subscription",
          quota: toolQuotaOf(tool, now),
          contextWindow: null,
          strength,
        });
      }
    });
  }
  return out;
}
