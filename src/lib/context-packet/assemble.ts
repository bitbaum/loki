/**
 * The session context packet: what an AI session receives, whichever AI tool
 * it is and however the work was started (redesign PRD 9B, item R21).
 *
 * One assembler for every dispatch kind. Parts come in a fixed priority order
 * and the packet has a budget. When it does not fit, whole parts are dropped
 * from the bottom of the list, never half a line, and the packet ends by
 * naming what was left out so the agent can ask for it. Today's dossier is
 * cut with `slice(0, 9000)`, which can end mid-sentence and has no priority.
 *
 * Pure: it is given the parts and returns text and a report. The caller reads
 * the project, the PRD and the handoff, and writes the report to the run.
 *
 * Text that did not come from the owner (visitor feedback, an OrangeCat
 * description, a conversation excerpt, a web page) goes in through
 * `untrusted`, which fences it; a model's guess goes in as `proposed`.
 */
import { fenceUntrusted, UNTRUSTED_PREAMBLE } from "@/lib/feedback/untrusted";

export type PacketPartKind =
  | "instructions"
  | "mission"
  | "prd-item"
  | "handoff"
  | "changes"
  | "profile"
  | "resources"
  | "runs"
  | "conversation";

/** Priority order: the first is kept last when space runs out (PRD 9B.1). */
export const PACKET_ORDER: PacketPartKind[] = [
  "instructions",
  "mission",
  "prd-item",
  "handoff",
  "changes",
  "profile",
  "resources",
  "runs",
  "conversation",
];

/** What a part is called in the "not included" line. */
const PART_NAME: Record<PacketPartKind, string> = {
  instructions: "standing instructions",
  mission: "mission and goals",
  "prd-item": "the PRD item",
  handoff: "the last handoff",
  changes: "what changed since the last session",
  profile: "project profile",
  resources: "resources",
  runs: "recent runs",
  conversation: "the end of the conversation",
};

export type PacketLine =
  | { type: "text"; text: string }
  /** Text from outside the owner's account: fenced. */
  | { type: "untrusted"; label: string; text: string }
  /** A model's guess the owner has not confirmed (PRD 9B.7). */
  | { type: "proposed"; field: string; text: string };

export type PacketPart = {
  kind: PacketPartKind;
  heading: string;
  lines: PacketLine[];
  /** When this part's source was read, epoch ms. */
  readAt: number;
  /** Shown to the agent as "may be stale" with this reason. */
  staleBecause?: string;
};

export type DispatchKind =
  "kickoff" | "next-step" | "fix-signal" | "custom" | "switch" | "continue";

/**
 * A custom prompt gets the compact header: parts 1 to 4 only, and a small
 * fixed share of the budget (proposal, PRD 9B.3). The task stays the main text.
 */
export const COMPACT_PARTS: PacketPartKind[] = ["instructions", "mission", "prd-item", "handoff"];
export const COMPACT_SHARE = 0.25;

/** A handoff older than this may be stale (proposal, PRD 9B.2). */
export const HANDOFF_STALE_MS = 14 * 24 * 60 * 60_000;

/**
 * Tokens in a text, estimated. Loki has no tokenizer for every AI tool, so
 * this is characters over four, rounded up: an estimate, and the report says
 * so. It errs high for plain English.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export type PacketReport = {
  kind: DispatchKind;
  /** Estimated tokens of the packet as sent. */
  tokens: number;
  budget: number;
  /** Always "estimate": characters over four, not a tokenizer's count. */
  tokensAre: "estimate";
  included: Array<{ kind: PacketPartKind; tokens: number; readAt: number; stale: boolean }>;
  /** Parts dropped whole for size, in the order they were dropped. */
  leftOut: PacketPartKind[];
  /** True when even the first part did not fit and was sent anyway. */
  overBudget: boolean;
  hasUntrusted: boolean;
};

function renderLine(line: PacketLine): string {
  if (line.type === "text") return line.text;
  if (line.type === "untrusted") return fenceUntrusted(line.label, line.text);
  return `${line.field} (proposed, not confirmed by the owner): ${line.text}`;
}

function renderPart(part: PacketPart): string {
  const stale = part.staleBecause ? ` (may be stale: ${part.staleBecause})` : "";
  return [`## ${part.heading}${stale}`, ...part.lines.map(renderLine)].join("\n");
}

/** Marks a handoff that is old, or that names a commit the repository does not have. */
export function handoffStaleness(input: {
  writtenAt: number | null;
  commitKnown: boolean | null;
  now: number;
}): string | undefined {
  if (input.commitKnown === false) return "it names a commit that is not in the repository";
  if (input.writtenAt !== null && input.now - input.writtenAt > HANDOFF_STALE_MS) {
    return `it was written ${Math.floor((input.now - input.writtenAt) / 86_400_000)} days ago`;
  }
  return undefined;
}

export function assemblePacket(input: {
  kind: DispatchKind;
  parts: PacketPart[];
  /** Tokens the packet may use for this AI tool. */
  budget: number;
}): { text: string; report: PacketReport } {
  const compact = input.kind === "custom";
  const budget = compact ? Math.floor(input.budget * COMPACT_SHARE) : input.budget;
  const wanted = PACKET_ORDER.flatMap((kind) =>
    input.parts.filter((p) => p.kind === kind && p.lines.length > 0),
  ).filter((p) => !compact || COMPACT_PARTS.includes(p.kind));

  const hasUntrusted = (parts: PacketPart[]) =>
    parts.some((p) => p.lines.some((l) => l.type === "untrusted"));
  const build = (parts: PacketPart[], leftOut: PacketPartKind[]) => {
    const blocks = parts.map(renderPart);
    // The standing sentence about fenced text precedes any fence.
    if (hasUntrusted(parts)) blocks.unshift(UNTRUSTED_PREAMBLE);
    if (leftOut.length > 0) {
      const names = [...new Set(leftOut)].map((k) => PART_NAME[k]);
      blocks.push(`Not included for size: ${names.join(", ")}. Ask if you need one.`);
    }
    return blocks.join("\n\n");
  };

  // Drop whole parts from the bottom until it fits. The first part is never
  // dropped: a packet with no instructions is not a packet.
  const kept = [...wanted];
  const leftOut: PacketPartKind[] = [];
  let text = build(kept, leftOut);
  while (estimateTokens(text) > budget && kept.length > 1) {
    const dropped = kept.pop()!;
    leftOut.unshift(dropped.kind);
    text = build(kept, leftOut);
  }

  const tokens = estimateTokens(text);
  return {
    text,
    report: {
      kind: input.kind,
      tokens,
      budget,
      tokensAre: "estimate",
      included: kept.map((p) => ({
        kind: p.kind,
        tokens: estimateTokens(renderPart(p)),
        readAt: p.readAt,
        stale: Boolean(p.staleBecause),
      })),
      leftOut,
      overBudget: tokens > budget,
      hasUntrusted: hasUntrusted(kept),
    },
  };
}

/** What the Terminal says was carried to a new AI tool (PRD 9B.5). */
export function carriedOverLine(report: PacketReport): string {
  const names = report.included
    .filter((p) => p.kind !== "instructions")
    .map((p) => PART_NAME[p.kind]);
  return names.length > 0 ? `Carried over: ${names.join(", ")}` : "Nothing was carried over.";
}
