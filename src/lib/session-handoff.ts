import { agentLabel } from "@/lib/agent-resolution";
import type { ProjectState } from "@/lib/control-types";

export const SWITCH_REASONS = [
  "manual",
  "capacity_limit",
  "context_exhausted",
  "runner_unavailable",
] as const;

export type SwitchReason = (typeof SWITCH_REASONS)[number];

export const SWITCH_REASON_LABELS: Record<SwitchReason, string> = {
  manual: "Manual handoff",
  capacity_limit: "Usage or rate limit reached",
  context_exhausted: "Context window exhausted",
  runner_unavailable: "Previous runner unavailable",
};

export type HandoffSummaryData = {
  next: string[];
  inProgress: string[];
  completed: string[];
  facts: string[];
};

export type HandoffEnvelope = {
  project?: string;
  machine?: "cloud" | "local";
  branch?: string;
  latestCommit?: string;
  dirtyCount?: number;
  fromAgent?: string | null;
  toAgent?: string | null;
  reason?: SwitchReason;
  prdRef?: string | null;
  activeItem?: string | null;
};

/**
 * Format a structured continuation brief that separates observed repo/machine
 * facts from agent-reported progress so another model can take over cleanly
 * without reading the predecessor's raw transcript.
 */
export function formatContinuationBrief(
  data: HandoffSummaryData,
  envelope?: HandoffEnvelope,
): string {
  const lines: string[] = ["# Continuation handoff"];

  const meta: string[] = [];
  if (envelope?.project) meta.push(`Project: ${envelope.project}`);
  if (envelope?.machine) {
    meta.push(`Machine: ${envelope.machine === "cloud" ? "Cloud builder" : "Local machine"}`);
  }
  if (envelope?.fromAgent || envelope?.toAgent) {
    const from = envelope.fromAgent ? agentLabel(envelope.fromAgent) : "Previous runner";
    const to = envelope.toAgent ? agentLabel(envelope.toAgent) : "Next runner";
    meta.push(`Handoff: ${from} -> ${to}`);
  }
  if (envelope?.reason) meta.push(`Reason: ${SWITCH_REASON_LABELS[envelope.reason]}`);
  if (envelope?.prdRef) meta.push(`PRD: ${envelope.prdRef}`);
  if (envelope?.activeItem) meta.push(`Active item: ${envelope.activeItem}`);

  if (meta.length > 0) {
    lines.push("", ...meta);
  }

  const observed: string[] = [];
  if (envelope?.branch) observed.push(`Branch: ${envelope.branch}`);
  if (envelope?.latestCommit) observed.push(`Latest observed commit: ${envelope.latestCommit}`);
  if (typeof envelope?.dirtyCount === "number" && envelope.dirtyCount > 0) {
    observed.push(`Uncommitted changes: ${envelope.dirtyCount} file(s)`);
  }
  if (observed.length > 0) {
    lines.push("", "## Observed repository state", "", ...observed.map((row) => `- ${row}`));
  }

  const sections: ReadonlyArray<readonly [string, string[]]> = [
    ["Next step (agent-reported)", data.next],
    ["In progress (agent-reported)", data.inProgress],
    ["Completed (agent-reported)", data.completed],
    ["Checks and notes", data.facts],
  ];

  for (const [heading, rows] of sections) {
    if (rows.length > 0) {
      lines.push("", `## ${heading}`, "", ...rows.map((row) => `- ${row}`));
    }
  }

  return lines.join("\n");
}

/** Build a HandoffEnvelope from a ProjectState snapshot. */
export function envelopeFromProject(
  project: Pick<ProjectState, "tab" | "git" | "builderChannel">,
  extra?: Partial<HandoffEnvelope>,
): HandoffEnvelope {
  return {
    project: project.tab,
    machine: project.builderChannel,
    branch: project.git?.branch,
    latestCommit: project.git?.recentCommits[0],
    dirtyCount: project.git?.dirty ? project.git.dirtyCount : 0,
    ...extra,
  };
}

/**
 * What the incoming engine is given first: the handoff, then the one line
 * that tells it to keep going. An empty brief is still that line.
 */
export function incomingEnginePrompt(brief: string | null | undefined): string {
  const body = brief?.trim();
  if (!body) return "Continue the active item.";
  return `${body}\n\nContinue the active item.`;
}
