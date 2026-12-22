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
import { quotaFromText } from "@/lib/quota-reading";
import { summarizeOutcomes } from "@/lib/routing-outcomes";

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
  contextTokens?: number;
  userId?: string;
};

export type RouteDecision = RouterDecision & {
  profile: JobProfile;
  needsApproval: boolean;
  approvalReason: string | null;
};

export function routeJob(input: RouteInput): RouteDecision {
  const profile = profileJob(input.text, input.weight);
  const rules: OwnerRules = {
    neverTools: [],
    // Grok stays a candidate so it can be offered. Approval is decided after
    // the choice: it is never applied automatically.
    needsYes: {},
    paidUsageAllowed: false,
    reserve: {},
  };
  // Grok stays a candidate so it can be offered, but needsYes keeps it from
  // being chosen until the person says yes.
  const decision = chooseForItem({
    itemId: input.itemId,
    workClass: profile.workClass,
    candidates: input.candidates,
    rules,
    evidence:
      input.evidence ??
      (input.userId
        ? summarizeOutcomes(input.userId).map((row) => ({
            aiTool: row.aiTool,
            model: row.model,
            effort: row.effort,
            workClass: row.workClass as JobProfile["workClass"],
            results: row.results,
            passed: row.results ? row.passed / row.results : 0,
          }))
        : []),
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
      })
    : false;
  const grok = chosen ? NEVER_AUTOMATIC.has(chosen.aiTool.toLowerCase()) : false;
  const needsApproval = Boolean(chosen) && (!automatic || grok);
  const quotaBit = chosen
    ? decision.considered.find((c) => c.candidate === chosen)?.quotaSays
    : null;
  const reason = chosen
    ? `${chosen.model} ${chosen.effort}: ${profile.taskType}${quotaBit ? `, ${quotaBit}` : ""}`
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

export function unknownQuota(source: string, readAt: number): QuotaReading {
  return { remaining: null, resetsAt: null, out: false, source, readAt };
}

/** Candidates from a machine's reported inventory. Models come from the tool. */
export function candidatesFromInventory(
  inventory: ReadonlyArray<{
    id: string;
    installed: boolean;
    auth: string;
    healthy: boolean;
    models?: string[];
    disabled?: boolean;
    probe?: { detail?: string | null } | null;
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
          paidBy: "subscription",
          quota: (() => {
            const read = quotaFromText(tool.probe?.detail, `${tool.id} probe`, now);
            return {
              remaining: read.remaining,
              resetsAt: read.resetsAt,
              out: read.out,
              source: read.source,
              readAt: read.readAt,
            };
          })(),
          contextWindow: null,
          strength,
        });
      }
    });
  }
  return out;
}
