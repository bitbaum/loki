/**
 * The PRD page's data: a parsed PRD with each item's status from evidence,
 * grouped by phase (redesign PRD 9A). Pure; `load.ts` gathers the inputs.
 */
import { staleNowEntries } from "./now-block";
import { PRD_WORDS_MAX } from "./create";
import { openContradiction } from "./finding";
import { changesForFile, ownChanges, type KeptChange, type OwnChange } from "./item-layer";
import { nextInQueue, orderQueue, type QueueEntry } from "./queue";
import type { PrdSuggestion } from "./suggestions";
import { buildVersionLine, type PrdChange } from "./changes";
import { versionWhen } from "./parse";
import type { ParsedPrd, PrdItem } from "./parse";
import type { PrdSessionReport } from "./sessions";
import {
  countStatuses,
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
  /** "10 Dec 2026, 23:32": the version's date with its time. */
  versionWhen: string | null;
  /** Where the file was read from, for the line under the title. */
  file: string;
  phases: PrdPagePhase[];
  counts: PrdCounts;
  verified: number;
  /** The next item to build, the first of the queue that may start. */
  nextItemId: string | null;
  /** Every item nothing links to yet, in the order they are built (R53). */
  queue: QueueEntry[];
  decisions: ParsedPrd["decisions"];
  stopPoints: ParsedPrd["stopPoints"];
  /** Items the file dropped: kept in sight with the reason, never built. */
  dropped?: Array<{ id: string; title: string; when: string | null; reason: string }>;
  /** What is wrong with the file, and which evidence could not be read. */
  problems: string[];
  batchBranch: string;
  /** When the evidence was read, ISO. */
  readAt: string;
  /** What the project's sessions say about the build, newest first. Claims. */
  reports: PrdSessionReport[];
  /**
   * The status lists the build keeps on its unmerged branch: its own account
   * of what is done and not done. Claims, shown as such.
   */
  statusLists: PrdStatusList[];
  /** The PRD's versions, newest first, from the change list beside it. */
  changes: PrdChange[];
  /**
   * Whether the build has read the PRD's current version, by its own status
   * list. Null when there is no build list to compare with.
   */
  buildVersion: { caughtUp: boolean; text: string } | null;
  /** The document's sections, for "Read the full PRD". */
  sections: Array<{ index: number; title: string; level: number }>;
  /** This account's own changes to the items, newest first (R47). */
  own?: OwnChange[];
  /** The words that ask a session to write them into the file, as many as fit. */
  ownForFile?: { words: string; count: number; of: number };
};

export type PrdStatusList = {
  /** The branch it was read from. */
  branch: string;
  /** The folder under docs/walks it is kept in. */
  set: string;
  /** Its text, as written. */
  text: string;
  url: string | null;
  /** What the build suggests the PRD should say (9A.3); empty when nothing. */
  suggestions?: PrdSuggestion[];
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
  statusLists?: PrdStatusList[];
  changes?: PrdChange[];
  sections?: PrdPageData["sections"];
  /** What the file lists under "Now" (now-block). */
  nowList?: string[];
  own?: KeptChange[];
  now: Date;
}): PrdPageData {
  const { prd, evidence } = input;
  const titles = new Map(prd.phases.map((p) => [p.key, p.title]));
  const statuses = new Map<string, PrdItemStatus>();
  const phases: PrdPagePhase[] = [];
  const byKey = new Map<string, PrdPagePhase>();

  for (const item of prd.items) {
    const read = statusOf(item, evidence);
    // Two requirements that disagree wait for a decision, not for a session.
    const clash = read.status === "not-started" ? openContradiction(item.body) : null;
    const status: PrdItemStatus = clash ? { ...read, status: "held", reason: clash } : read;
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

  const pageItems = phases.flatMap((p) => p.items);
  const queue = orderQueue(pageItems, input.own);
  const counts = countStatuses([...statuses.values()].map((s) => s.status));
  return {
    slug: input.slug,
    title: prd.title,
    version: prd.version,
    versionDate: prd.versionDate,
    versionWhen: versionWhen(prd.versionDate),
    file: input.file,
    phases,
    counts,
    verified: verifiedCount(counts),
    nextItemId: nextInQueue(queue)?.id ?? null,
    queue,
    decisions: prd.decisions,
    stopPoints: prd.stopPoints,
    ...(prd.dropped?.length
      ? {
          dropped: prd.dropped.map((d) => ({
            id: d.id,
            title: d.title,
            when: d.dropped?.when ?? null,
            reason: d.dropped?.reason ?? "",
          })),
        }
      : {}),
    problems: [
      ...prd.problems,
      ...staleNowEntries(input.nowList ?? [], [
        ...evidence.pullRequests,
        ...(evidence.mergedPulls ?? []).map((number) => ({ number, state: "merged" as const })),
      ]),
      ...(input.unread ?? []),
    ],
    batchBranch: evidence.batchBranch,
    readAt: input.now.toISOString(),
    reports: input.reports ?? [],
    statusLists: input.statusLists ?? [],
    changes: input.changes ?? [],
    buildVersion: buildVersionLine({
      current: prd.version,
      changes: input.changes ?? [],
      statusList: input.statusLists?.[0]?.text ?? null,
    }),
    sections: input.sections ?? [],
    ...(input.own?.length
      ? { own: ownChanges(input.own), ownForFile: changesForFile(input.own, PRD_WORDS_MAX) }
      : {}),
  };
}
