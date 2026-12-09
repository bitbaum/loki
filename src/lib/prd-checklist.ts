export type PrdItemStatus = "done" | "in_progress" | "pending" | "blocked";

export type PrdChecklistItem = {
  id: string;
  title: string;
  status: PrdItemStatus;
  /** Runner/agent that owns or completed this item (e.g. "codex", "claude", "gemini"). */
  ownerAgent?: string | null;
  /** Machine channel where work ran ("cloud" | "local"). */
  machine?: "cloud" | "local" | null;
  /** Optional PR, commit, or receipt label (e.g. "PR #513" or "b8cab05"). */
  evidence?: string | null;
};

export type PrdChecklistSummary = {
  total: number;
  done: number;
  inProgress: number;
  blocked: number;
  pending: number;
  percent: number;
  activeItem: PrdChecklistItem | null;
  nextItem: PrdChecklistItem | null;
};

const CHECKBOX_RE = /^[-*]\s+\[([ xX~!-])\]\s+(.+)$/;
const ITEM_ID_PREFIX_RE = /^([A-Z]{1,4}\d{1,3})\s*[:\-–—]\s*(.+)$/;
const AGENT_TAG_RE = /\[agent:([a-z0-9_-]+)\]/i;
const MACHINE_TAG_RE = /\[machine:(cloud|local)\]/i;
const EVIDENCE_TAG_RE = /\[(?:pr|commit|ref):([^\]]+)\]/i;

function parseCheckboxStatus(marker: string): PrdItemStatus {
  if (marker === "x" || marker === "X") return "done";
  if (marker === "~") return "in_progress";
  if (marker === "!") return "blocked";
  return "pending";
}

function extractTags(raw: string): {
  clean: string;
  ownerAgent: string | null;
  machine: "cloud" | "local" | null;
  evidence: string | null;
} {
  let clean = raw;
  const agentMatch = AGENT_TAG_RE.exec(clean);
  const ownerAgent = agentMatch ? agentMatch[1]!.toLowerCase() : null;
  if (agentMatch) clean = clean.replace(agentMatch[0], "");

  const machineMatch = MACHINE_TAG_RE.exec(clean);
  const machine = machineMatch ? (machineMatch[1]!.toLowerCase() as "cloud" | "local") : null;
  if (machineMatch) clean = clean.replace(machineMatch[0], "");

  const evidenceMatch = EVIDENCE_TAG_RE.exec(clean);
  const evidence = evidenceMatch ? evidenceMatch[1]!.trim() : null;
  if (evidenceMatch) clean = clean.replace(evidenceMatch[0], "");

  return {
    clean: clean.replace(/\s+/g, " ").trim(),
    ownerAgent,
    machine,
    evidence,
  };
}

/**
 * Parse a Markdown checklist (e.g. `- [x] C04: Keep correspondence actions focused [agent:codex] [machine:cloud] [pr:#513]`)
 * into structured PRD items with runner and machine attribution.
 */
export function parsePrdChecklist(markdown: string): PrdChecklistItem[] {
  const items: PrdChecklistItem[] = [];
  let autoIndex = 1;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    const match = CHECKBOX_RE.exec(line);
    if (!match) continue;

    const status = parseCheckboxStatus(match[1]!);
    const { clean, ownerAgent, machine, evidence } = extractTags(match[2]!);
    if (!clean) continue;

    const idMatch = ITEM_ID_PREFIX_RE.exec(clean);
    const id = idMatch ? idMatch[1]! : `P${String(autoIndex).padStart(2, "0")}`;
    const title = idMatch ? idMatch[2]!.trim() : clean;
    autoIndex += 1;

    items.push({
      id,
      title,
      status,
      ownerAgent,
      machine,
      evidence,
    });
  }

  return items;
}

export function summarizePrdChecklist(items: readonly PrdChecklistItem[]): PrdChecklistSummary {
  let done = 0;
  let inProgress = 0;
  let blocked = 0;
  let pending = 0;

  for (const item of items) {
    if (item.status === "done") done += 1;
    else if (item.status === "in_progress") inProgress += 1;
    else if (item.status === "blocked") blocked += 1;
    else pending += 1;
  }

  const total = items.length;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  const activeItem = items.find((item) => item.status === "in_progress") ?? null;
  const nextItem = items.find((item) => item.status === "pending") ?? null;

  return {
    total,
    done,
    inProgress,
    blocked,
    pending,
    percent,
    activeItem,
    nextItem,
  };
}
