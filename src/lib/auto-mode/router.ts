/**
 * Auto mode: for each work item, the best (AI tool, model, effort) across
 * everything signed in, and why (redesign PRD 7.10, item R12.3).
 *
 * There is no ladder. Nothing here walks an order of vendors. Candidates are
 * first filtered by rules that a score can never override (out of quota, the
 * owner's rules, anything that bills without the owner's yes, a context that
 * does not fit), then scored, and the choice is written down with the reason,
 * the readings it used and why each alternative lost.
 *
 * Pure: the same input gives the same choice and the same reason. It reads no
 * clock and no database. A reading that is missing or stale is "unknown",
 * which is never treated as plenty and never as full (PRD 7.9).
 *
 * Every weight below is a proposal from the PRD, in one place so the owner
 * can change it. None of them is a measurement.
 */

import { KEPT_WORDS, allowanceOf } from "@/lib/agents/low-allowance";

export type WorkClass = "design" | "hard" | "routine" | "mechanical" | "review" | "long-context";

export type PaidBy = "subscription" | "own_key" | "loki_credit" | "free_pool";

/** A quota reading for one candidate (PRD 7.9). */
export type QuotaReading = {
  /** Share of the window left, 0 to 1; null when the source gives no share. */
  remaining: number | null;
  /** When the window resets, epoch ms; null when not known. */
  resetsAt: number | null;
  /** Reported out by the tool itself or by a run that died on capacity. */
  out: boolean;
  /** Which reading this is, shown with the figure. */
  source: string;
  readAt: number;
};

export type Candidate = {
  aiTool: string;
  /** The lab is shown beside the model; it is never a step in an order. */
  lab: string;
  model: string;
  effort: string;
  /** The machine's own name: a hostname or "Loki Cloud". */
  machine: string;
  installed: boolean;
  signedIn: boolean;
  paidBy: PaidBy;
  /** Null when no reading exists at all. */
  quota: QuotaReading | null;
  /** The model's context window in tokens; null when not verified. */
  contextWindow: number | null;
  /** How capable the model is among its tool's models, 0 (lightest) to 1 (strongest). */
  strength: number;
};

/** Results recorded for one (tool, model, effort) on one class of work. */
export type Evidence = {
  aiTool: string;
  model: string;
  /** Null: the results are the model's at any effort. */
  effort: string | null;
  workClass: WorkClass;
  results: number;
  /** Share that passed its checks and merged without being reopened, 0 to 1. */
  passed: number;
};

export type OwnerRules = {
  /** AI tools never used, by name. */
  neverTools: string[];
  /** AI tools used only with a recorded yes, and whether the yes exists. */
  needsYes: Record<string, boolean>;
  /** Whether the one yes covers usage that bills a key or Loki credit. */
  paidUsageAllowed: boolean;
  /** Share of a quota the owner marked to keep, by model; the default is none. */
  reserve: Record<string, number>;
};

export const AUTO_MODE = {
  /** A reading older than this is unknown (proposal, PRD 7.9). */
  staleReadingMs: 6 * 60 * 60_000,
  /** Evidence moves the score only from this many results per class (proposal). */
  minEvidence: 5,
  /** What a limit nobody could read counts as: never plenty, never empty. */
  unknownRoom: 0.3,
  /** A reset this close counts as "would otherwise go unused". */
  resetSoonMs: 24 * 60 * 60_000,
  /** A running item changes choice only past this margin (proposal). */
  switchMargin: 0.15,
  weights: { fit: 0.4, quality: 0.2, quota: 0.2, cost: 0.1, independence: 0.05, stay: 0.05 },
  /** The strength each class of work asks for, 0 to 1 (proposal the owner can edit). */
  wantedStrength: {
    design: 1,
    hard: 1,
    "long-context": 0.75,
    review: 0.75,
    routine: 0.5,
    mechanical: 0.25,
  } satisfies Record<WorkClass, number>,
  /** Effort levels each class of work runs at, best first (proposal). */
  efforts: {
    design: ["high", "xhigh"],
    hard: ["high", "xhigh"],
    "long-context": ["high", "medium"],
    review: ["high", "medium"],
    routine: ["medium", "high"],
    mechanical: ["medium", "low"],
  } satisfies Record<WorkClass, string[]>,
} as const;

export type RouterInput = {
  itemId: string;
  workClass: WorkClass;
  candidates: Candidate[];
  rules: OwnerRules;
  evidence: Evidence[];
  /** Tokens the context packet needs. */
  contextTokens: number;
  /** The choice the item is running on, when it is running. */
  current: { aiTool: string; model: string; effort: string; machine: string } | null;
  /** For a review item: the model that wrote the change. */
  writtenBy: string | null;
  now: number;
};

export type ScoreParts = {
  fit: number;
  /** Null is "no evidence yet": the part is neutral and says so. */
  quality: number | null;
  quota: number;
  cost: number;
  independence: number;
  stay: number;
};

export type Considered = {
  candidate: Candidate;
  /** Set when a hard filter removed it; the score is then not computed. */
  excluded: string | null;
  parts: ScoreParts | null;
  score: number | null;
  /** The quota reading as the router understood it. */
  quotaSays: string;
};

export type RouterDecision = {
  itemId: string;
  /** Null when nothing is allowed and has quota. */
  chosen: Candidate | null;
  /** One line, for the PRD page and Activity. */
  reason: string;
  considered: Considered[];
  /** When nothing is chosen: the earliest known reset, epoch ms; null when none is known. */
  earliestReset: number | null;
  /** Whether the choice differs from the running one. */
  switched: boolean;
};

const sameChoice = (
  a: { aiTool: string; model: string; effort: string; machine: string },
  b: { aiTool: string; model: string; effort: string; machine: string },
) =>
  a.aiTool === b.aiTool && a.model === b.model && a.effort === b.effort && a.machine === b.machine;

/** What a reading is worth now: out, a known share, or unknown. */
export function readQuota(
  quota: QuotaReading | null,
  now: number,
): { state: "out" | "known" | "unknown"; remaining: number | null; says: string } {
  if (!quota) return { state: "unknown", remaining: null, says: "quota unknown: never read" };
  const read = new Date(quota.readAt).toISOString().slice(11, 16);
  if (quota.out) {
    // A reset that has passed means the report of "out" is old news.
    if (quota.resetsAt !== null && quota.resetsAt <= now) {
      return {
        state: "unknown",
        remaining: null,
        says: `quota unknown: reset passed, not read since`,
      };
    }
    const until =
      quota.resetsAt !== null
        ? ` until ${new Date(quota.resetsAt).toISOString().slice(0, 16)}Z`
        : "";
    return { state: "out", remaining: 0, says: `out${until} · ${quota.source}, read ${read}` };
  }
  if (now - quota.readAt > AUTO_MODE.staleReadingMs) {
    return { state: "unknown", remaining: null, says: `quota unknown: last read ${read}, too old` };
  }
  if (quota.remaining === null) {
    return {
      state: "unknown",
      remaining: null,
      says: `quota unknown · ${quota.source}, read ${read}`,
    };
  }
  if (quota.remaining <= 0) {
    return { state: "out", remaining: 0, says: `out · ${quota.source}, read ${read}` };
  }
  return {
    state: "known",
    remaining: quota.remaining,
    says: `${Math.round(quota.remaining * 100)}% left · ${quota.source}, read ${read}`,
  };
}

function exclusion(c: Candidate, input: RouterInput): string | null {
  if (!c.installed) return "not installed on this machine";
  if (!c.signedIn) return "not signed in on this machine";
  if (input.rules.neverTools.includes(c.aiTool)) return "the owner's rule: never used";
  if (c.aiTool in input.rules.needsYes && !input.rules.needsYes[c.aiTool]) {
    return "the owner's rule: only with a recorded yes, and there is none";
  }
  if ((c.paidBy === "own_key" || c.paidBy === "loki_credit") && !input.rules.paidUsageAllowed) {
    return "it bills, and the approval does not cover paid usage";
  }
  const quota = readQuota(c.quota, input.now);
  if (quota.state === "out") return "out of quota";
  // Work already running there may go on; nothing new begins (R905).
  if (
    quota.state === "known" &&
    allowanceOf(quota.remaining) === "kept" &&
    !(input.current && sameChoice(c, input.current))
  )
    return KEPT_WORDS;
  if (c.contextWindow !== null && input.contextTokens > c.contextWindow) {
    return "the context does not fit its window";
  }
  return null;
}

function score(c: Candidate, input: RouterInput): ScoreParts {
  const wanted = AUTO_MODE.wantedStrength[input.workClass];
  // Too weak for the work costs more than too strong for it.
  const gap = c.strength - wanted;
  const strengthFit = gap >= 0 ? 1 - gap * 0.5 : 1 + gap * 1.5;
  const efforts: readonly string[] = AUTO_MODE.efforts[input.workClass];
  const effortRank = efforts.indexOf(c.effort);
  const effortFit = effortRank === 0 ? 1 : effortRank === 1 ? 0.8 : 0.4;
  const fit = Math.max(0, Math.min(1, strengthFit * effortFit));

  const seen = input.evidence.find(
    (e) =>
      e.aiTool === c.aiTool &&
      e.model === c.model &&
      (e.effort === null || e.effort === c.effort) &&
      e.workClass === input.workClass,
  );
  const quality = seen && seen.results >= AUTO_MODE.minEvidence ? seen.passed : null;

  const q = readQuota(c.quota, input.now);
  let quota: number;
  if (q.state === "unknown" || q.remaining === null) {
    // Unknown is never plenty: it scores below any known share above a third.
    quota = AUTO_MODE.unknownRoom;
  } else {
    const reserve = input.rules.reserve[c.model] ?? 0;
    const usable = Math.max(0, q.remaining - reserve);
    const soon = c.quota?.resetsAt != null && c.quota.resetsAt - input.now <= AUTO_MODE.resetSoonMs;
    // Quota that resets soon would go unused: spend it first. A scarce quota
    // with a distant reset is kept for work that needs it.
    quota = soon ? Math.min(1, usable + 0.3) : usable;
    if (!soon && usable < 0.25 && wanted < 1) quota *= 0.5;
  }

  const cost = c.paidBy === "subscription" || c.paidBy === "free_pool" ? 1 : 0;
  const independence =
    input.workClass === "review" && input.writtenBy !== null
      ? c.model === input.writtenBy
        ? 0
        : 1
      : 0.5;
  const stay = input.current && sameChoice(c, input.current) ? 1 : 0;
  return { fit, quality, quota, cost, independence, stay };
}

function total(parts: ScoreParts): number {
  const w = AUTO_MODE.weights;
  // No evidence yet is neutral, not zero and not a guess.
  const quality = parts.quality ?? 0.5;
  return (
    parts.fit * w.fit +
    quality * w.quality +
    parts.quota * w.quota +
    parts.cost * w.cost +
    parts.independence * w.independence +
    parts.stay * w.stay
  );
}

const name = (c: Candidate) => `${c.model} · ${c.effort}`;
const CLASS_WORDS: Record<WorkClass, string> = {
  design: "design item",
  hard: "hard item",
  routine: "routine item",
  mechanical: "mechanical item",
  review: "review item",
  "long-context": "long reading",
};

export function chooseForItem(input: RouterInput): RouterDecision {
  const considered: Considered[] = input.candidates.map((candidate) => {
    const excluded = exclusion(candidate, input);
    const parts = excluded ? null : score(candidate, input);
    return {
      candidate,
      excluded,
      parts,
      score: parts ? total(parts) : null,
      quotaSays: readQuota(candidate.quota, input.now).says,
    };
  });

  // Highest score first; ties fall to a fixed, readable order so the same
  // input always gives the same choice.
  const ranked = considered
    .filter((c): c is Considered & { score: number } => c.score !== null)
    .sort(
      (a, b) =>
        b.score - a.score ||
        `${a.candidate.aiTool} ${name(a.candidate)} ${a.candidate.machine}`.localeCompare(
          `${b.candidate.aiTool} ${name(b.candidate)} ${b.candidate.machine}`,
        ),
    );

  if (ranked.length === 0) {
    const nearly = input.candidates.some((c) => exclusion(c, input) === KEPT_WORDS);
    const resets = input.candidates
      .filter((c) => ["out of quota", KEPT_WORDS].includes(exclusion(c, input) ?? ""))
      .map((c) => c.quota?.resetsAt ?? null)
      .filter((at): at is number => at !== null && at > input.now);
    const earliestReset = resets.length > 0 ? Math.min(...resets) : null;
    return {
      itemId: input.itemId,
      chosen: null,
      reason:
        earliestReset !== null
          ? `Paused: every allowed AI tool is out${nearly ? " or nearly out" : ""} · earliest reset ${new Date(earliestReset).toISOString().slice(0, 16)}Z`
          : "Paused: no allowed AI tool can take this item, and none reports a reset time",
      considered,
      earliestReset,
      switched: false,
    };
  }

  let best = ranked[0];
  // Do not flap: a running item keeps its choice unless something is clearly
  // better. If the running choice was excluded it is not in `ranked` at all.
  const running = input.current
    ? ranked.find((c) => sameChoice(c.candidate, input.current!))
    : undefined;
  if (running && best !== running && best.score - running.score < AUTO_MODE.switchMargin) {
    best = running;
  }

  const c = best.candidate;
  const evidence =
    best.parts?.quality === null
      ? "no evidence yet"
      : `${Math.round((best.parts?.quality ?? 0) * 100)}% passed before`;
  return {
    itemId: input.itemId,
    chosen: c,
    reason: `${c.aiTool} · ${name(c)} on ${c.machine}: ${CLASS_WORDS[input.workClass]}, ${best.quotaSays}, ${evidence}`,
    considered,
    earliestReset: null,
    switched: input.current !== null && !sameChoice(c, input.current),
  };
}
