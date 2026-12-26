/**
 * The PRD page's data: a parsed PRD with each item's status from evidence,
 * grouped by phase (redesign PRD 9A). Pure; `load.ts` gathers the inputs.
 */
import type { OpenDecision } from "./decided";
import { staleNowEntries } from "./now-block";
import { PRD_WORDS_MAX } from "./create";
import { openContradiction } from "./finding";
import { changesForFile, ownChanges, type KeptChange, type OwnChange } from "./item-layer";
import { groupByPhase } from "./phases";
import type { HandoverOnPage } from "@/lib/prd-build/handover-step";
import { outsidePlan, type OutsidePlan } from "./outside";
import { OWN_PLAN_SLUG } from "./own-plan";
import { orderProblem, type SectionIndex } from "./sections";
import { shippedSince, statesTime, versionMoment, type ShippedSince } from "./shipped";
import { withLiveCheck, type LiveCheck } from "@/lib/live-check/rules";
import type { BranchCommit } from "./mirror";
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
  type BuiltPictures,
  type PrdCounts,
  type PrdEvidence,
  type PrdItemStatus,
} from "./status";

export type PrdPageItem = PrdItem &
  PrdItemStatus & {
    /** Pictures of the built page, when its walk is saved (R954). */
    pictures?: BuiltPictures;
  };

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
  /** When the file last changed, ISO; said when its version line has no time. */
  fileChangedAt?: string | null;
  /** When the file last changed, ISO, always; null when it could not be read. */
  changedAt?: string | null;
  /** Kept outside the repository: its text must never be committed there. */
  private?: boolean;
  /** What was merged after this version was written (R119). */
  shipped?: ShippedSince | null;
  /** Changes of the last days that no plan knows of. */
  outside?: OutsidePlan | null;
  /** The folder this plan's evidence is saved in under docs/walks. */
  walkSet?: string;
  /** The IDs merged work carries, whichever plan had them: never given again. */
  namedIds?: string[];
  /** The first number no plan of this repository uses, for a new plan's items. */
  freeFrom?: number;
  /** Where the file was read from, for the line under the title. */
  file: string;
  phases: PrdPagePhase[];
  counts: PrdCounts;
  verified: number;
  /** Items whose merge is in the version people use now, tried there or not. */
  inProduction?: number;
  /** Decisions no plan holds yet, newest first (decided.ts). */
  decided?: OpenDecision[];
  /** The merged work is not read to its end yet: a built item can look unbuilt. */
  partial?: boolean;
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
  sections: SectionIndex;
  /** Earlier versions that can be read, by file name, newest first (R5.8). */
  versions?: string[];
  /** The one yes to build it all, when the page is read by its people (R5.2). */
  handover?: HandoverOnPage;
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
  versions?: string[];
  /** What the file lists under "Now" (now-block). */
  nowList?: string[];
  own?: KeptChange[];
  /** What was seen on the live site, newest first. Left out: not asked. */
  liveChecks?: readonly LiveCheck[];
  fileChangedAt?: string | null;
  private?: boolean;
  /** The branch production is built from, for what shipped since. */
  published?: readonly BranchCommit[] | null;
  /** Commits that changed the plan's own file. */
  planCommits?: readonly string[];
  walkSet?: string;
  namedIds?: string[];
  freeFrom?: number;
  partial?: boolean;
  now: Date;
}): PrdPageData {
  const { prd, evidence } = input;
  const titles = new Map(prd.phases.map((p) => [p.key, p.title]));
  const pageOrder = prd.items.map((item): PrdPageItem => {
    const proof = statusOf(item, evidence);
    const read = input.liveChecks
      ? withLiveCheck(
          proof,
          input.liveChecks.filter((c) => c.item === item.id),
        )
      : proof;
    // Two requirements that disagree wait for a decision, not for a session.
    const clash = read.status === "not-started" ? openContradiction(item.body) : null;
    const status: PrdItemStatus = clash ? { ...read, status: "held", reason: clash } : read;
    const pictures = evidence.walks[item.id]?.pictures;
    return { ...item, ...status, ...(pictures ? { pictures } : {}) };
  });

  // The index lists items in the order they were written; the page reads in
  // the order they are built (phases.ts).
  const phases: PrdPagePhase[] = groupByPhase(pageOrder, titles).map(({ key, label, items }) => ({
    key,
    label,
    items,
    verified: items.filter((i) => i.status === "verified" || i.status === "live").length,
  }));

  const pageItems = phases.flatMap((p) => p.items);
  const queue = orderQueue(pageItems, input.own);
  const noTime = prd.versionDate !== null && !statesTime(prd.versionDate);
  const counts = countStatuses(pageItems.map((i) => i.status));
  return {
    slug: input.slug,
    title: prd.title,
    version: prd.version,
    versionDate: prd.versionDate,
    versionWhen: versionWhen(prd.versionDate),
    file: input.file,
    fileChangedAt: noTime || !prd.versionDate ? (input.fileChangedAt ?? null) : null,
    changedAt: input.fileChangedAt ?? null,
    ...(input.private ? { private: true } : {}),
    shipped: input.published
      ? shippedSince(
          input.published,
          versionMoment(prd.versionDate, input.fileChangedAt ?? null),
          evidence.isLive,
        )
      : null,
    outside: outsidePlan(input.published, {
      linked: new Set(pageItems.flatMap((i) => i.linked ?? [])),
      planCommits: input.planCommits ?? [],
      now: input.now,
    }),
    walkSet: input.walkSet,
    freeFrom: input.freeFrom,
    namedIds: input.namedIds,
    phases,
    counts,
    verified: verifiedCount(counts),
    inProduction: pageItems.filter((i) => i.chips.some((c) => c.kind === "live" && c.met)).length,
    ...(input.partial ? { partial: true } : {}),
    // Nothing is "next" on half a reading: it could be built already.
    nextItemId: input.partial ? null : (nextInQueue(queue)?.id ?? null),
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
      ...(noTime ? ["The PRD's version line has a date and no time of day."] : []),
      ...[orderProblem(input.sections ?? [])].filter((p): p is string => p !== null),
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
    versions: input.versions,
    ...(input.own?.length
      ? {
          own: ownChanges(input.own),
          // A plan kept in Loki has no file to write them into.
          ...(input.slug === OWN_PLAN_SLUG
            ? {}
            : { ownForFile: changesForFile(input.own, PRD_WORDS_MAX) }),
        }
      : {}),
  };
}
