/**
 * The PRD page's data: a parsed PRD with each item's status from evidence,
 * grouped by phase (redesign PRD 9A). Pure; `load.ts` gathers the inputs.
 */
import type { ParsedPrd, PrdItem } from "./parse";
import type { PrdSessionReport } from "./sessions";
import {
  countStatuses,
  nextItem,
  statusOf,
  verifiedCount,
  type PrdCounts,
  type PrdEvidence,
  type PrdItemStatus,
} from "./status";

export type PrdPageItem = PrdItem & PrdItemStatus;

export type PrdPagePhase = {
  key: string;
  /** "Phase 0 · capacity and repair", "Before the build", "After the release". */
  label: string;
  items: PrdPageItem[];
  verified: number;
};

export type PrdPageData = {
  slug: string;
  title: string | null;
  version: string | null;
  versionDate: string | null;
  /** Where the file was read from, for the line under the title. */
  file: string;
  phases: PrdPagePhase[];
  counts: PrdCounts;
  verified: number;
  /** The next item nothing links to yet, or null when there is none. */
  nextItemId: string | null;
  decisions: ParsedPrd["decisions"];
  stopPoints: ParsedPrd["stopPoints"];
  /** What is wrong with the file, and which evidence could not be read. */
  problems: string[];
  batchBranch: string;
  /** When the evidence was read, ISO. */
  readAt: string;
  /** What the project's sessions say about the build, newest first. Claims. */
  reports: PrdSessionReport[];
};

export function phaseLabel(key: string, title: string | undefined): string {
  if (/^\d+$/.test(key)) return title ? `Phase ${key} · ${title}` : `Phase ${key}`;
  if (/^before/i.test(key)) return "Before the build";
  if (/^after/i.test(key)) return "After the release";
  return `Part ${key}`;
}

export function buildPrdPage(input: {
  slug: string;
  file: string;
  prd: ParsedPrd;
  evidence: PrdEvidence;
  /** Evidence that could not be read, in words; added to the problems. */
  unread?: string[];
  reports?: PrdSessionReport[];
  now: Date;
}): PrdPageData {
  const { prd, evidence } = input;
  const titles = new Map(prd.phases.map((p) => [p.key, p.title]));
  const statuses = new Map<string, PrdItemStatus>();
  const phases: PrdPagePhase[] = [];
  const byKey = new Map<string, PrdPagePhase>();

  for (const item of prd.items) {
    const status = statusOf(item, evidence);
    statuses.set(item.id, status);
    let phase = byKey.get(item.phase);
    if (!phase) {
      phase = {
        key: item.phase,
        label: phaseLabel(item.phase, titles.get(item.phase)),
        items: [],
        verified: 0,
      };
      byKey.set(item.phase, phase);
      phases.push(phase);
    }
    phase.items.push({ ...item, ...status });
    if (status.status === "verified" || status.status === "live") phase.verified++;
  }

  // The index lists items in the order they were written; the page reads in
  // the order they are built: before, the numbered phases, after, other tracks.
  const rank = (key: string) =>
    /^before/i.test(key) ? -1 : /^\d+$/.test(key) ? Number(key) : /^after/i.test(key) ? 1e6 : 1e7;
  phases.sort((a, b) => rank(a.key) - rank(b.key));

  const counts = countStatuses([...statuses.values()].map((s) => s.status));
  return {
    slug: input.slug,
    title: prd.title,
    version: prd.version,
    versionDate: prd.versionDate,
    file: input.file,
    phases,
    counts,
    verified: verifiedCount(counts),
    nextItemId: nextItem(prd.items, statuses)?.id ?? null,
    decisions: prd.decisions,
    stopPoints: prd.stopPoints,
    problems: [...prd.problems, ...(input.unread ?? [])],
    batchBranch: evidence.batchBranch,
    readAt: input.now.toISOString(),
    reports: input.reports ?? [],
  };
}
