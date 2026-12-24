/**
 * What a handed-over PRD does next (redesign PRD 0A, item R5.2). Pure: from
 * the page's own data and the hand-over's record to one step. One item at a
 * time; an item set aside for the owner does not stop the others.
 *
 * Nothing here is told by a session: an item counts as built or proven by the
 * same evidence the page shows.
 */
import type { PrdHandoverRow } from "@/db/schema/prd-handovers";
import type { PrdPageData, PrdPageItem } from "@/lib/prd/page-data";
import { phaseGroup } from "@/lib/prd/phases";
import { nextInQueue } from "@/lib/prd/queue";
import { PAUSED_BY_OWNER } from "@/lib/prd/sessions";

/** An item that was started this often and left no work is set aside. */
export const TRIES_PER_ITEM = 2;
/** Finished pull requests that may wait for the owner before nothing new starts. */
export const WAITING_PULLS_MAX = 3;

type Data = Pick<PrdPageData, "phases" | "queue">;

export type HandoverNotice = { key: string; text: string };
export type HandoverStep = {
  /** The item to start now; null: nothing starts. */
  start: { id: string; title: string } | null;
  /** Every item is proven. */
  done: boolean;
  /** What it is doing or waiting for. */
  text: string;
  /** What the owner has to hear; each key is said once. */
  tell: HandoverNotice[];
};

const list = (ids: readonly string[]) =>
  ids.length <= 3 ? ids.join(", ") : `${ids.slice(0, 3).join(", ")} and ${ids.length - 3} more`;
const isAre = (ids: readonly unknown[]) => (ids.length === 1 ? "is" : "are");
const proven = (i: PrdPageItem) => i.status === "verified" || i.status === "live";
const built = (i: PrdPageItem) => i.status === "built" || proven(i);

const inBuild = (i: PrdPageItem) => i.track === "build" && phaseGroup(i.phase).queued;

/** The phases whose every item is built, as notices: said when it happens, not for the past. */
export function phasesBuilt(data: Data): HandoverNotice[] {
  return data.phases.flatMap((phase, at) => {
    const items = phase.items.filter(inBuild);
    if (items.length === 0 || !items.every(built)) return [];
    const next = data.phases
      .slice(at + 1)
      .find((p) => p.items.some((i) => inBuild(i) && !built(i)));
    const open = items.filter((i) => !proven(i)).length;
    return [
      {
        key: `phase:${phase.key}`,
        text: `${phase.label} is built: ${items.length} ${items.length === 1 ? "item" : "items"}${
          open > 0 ? `, ${open} still without proof` : ""
        }.${next ? ` Next: ${next.label}.` : ""}`,
      },
    ];
  });
}

export function handoverStep(data: Data, record: Pick<PrdHandoverRow, "attempts">): HandoverStep {
  const items = data.phases.flatMap((p) => p.items).filter(inBuild);
  const tell = phasesBuilt(data);
  const step = (text: string, more: Partial<HandoverStep> = {}): HandoverStep => ({
    start: null,
    done: false,
    text,
    tell,
    ...more,
  });

  if (items.some((i) => i.session?.heldReason === PAUSED_BY_OWNER))
    return step("Paused by you. Nothing new starts until you say go on.");
  if (items.length > 0 && items.every(proven))
    return step(`Done: all ${items.length} items are built and proven.`, { done: true });

  const working = items.filter((i) => i.status === "in-progress" && i.session);
  if (working.length > 0) {
    const away = working.filter((i) => i.session!.disconnected).map((i) => i.id);
    return step(
      away.length === working.length
        ? `${list(away)} ${isAre(away)} on a machine that is not connected. It goes on when the machine is back.`
        : `${list(working.map((i) => i.id))} ${isAre(working)} being built. The next item starts after it.`,
    );
  }
  const attempts = record.attempts;
  const pulls = items
    .filter((i) => i.status === "in-progress" && (attempts[i.id] ?? 0) > 0)
    .map((i) => i.id);
  if (pulls.length >= WAITING_PULLS_MAX) {
    const text = `${list(pulls)} are finished and wait to be merged. The next item starts when one is.`;
    return step(text, { tell: [...tell, { key: `pulls:${pulls.join(",")}`, text }] });
  }

  const gaveUp = data.queue
    .filter((q) => (attempts[q.id] ?? 0) >= TRIES_PER_ITEM && q.choice?.kind !== "skip")
    .map((q) => q.id);
  const next = nextInQueue(data.queue.filter((q) => !gaveUp.includes(q.id)));
  if (next) return step(`${next.id} starts next.`, { start: { id: next.id, title: next.title } });

  const held = items.filter((i) => i.status === "held").map((i) => i.id);
  const noProof = items.filter((i) => i.status === "built").map((i) => i.id);
  const put = data.queue.filter((q) => q.choice && q.choice.kind !== "pin").map((q) => q.id);
  const why = [
    held.length ? `${list(held)} ${held.length === 1 ? "waits" : "wait"} for your answer` : null,
    gaveUp.length
      ? `${list(gaveUp)} ${gaveUp.length === 1 ? "was" : "were"} started ${TRIES_PER_ITEM} times and left no work`
      : null,
    pulls.length ? `${list(pulls)} ${pulls.length === 1 ? "waits" : "wait"} to be merged` : null,
    put.length ? `you put off or left out ${list(put)}` : null,
    noProof.length ? `${list(noProof)} ${isAre(noProof)} built and still without proof` : null,
  ].filter((w): w is string => w !== null);
  const text = why.length
    ? `Nothing can start now: ${why.join("; ")}.`
    : "Nothing in this plan can start now.";
  // The same standstill is told once; a new one is a new message.
  return step(text, {
    tell: [...tell, { key: `stopped:${[...held, ...gaveUp, ...pulls].join(",")}`, text }],
  });
}

/** What the PRD page says about a plan's hand-over. */
export type HandoverOnPage = {
  state: "none" | "open" | "done";
  /** ISO. */
  at: string | null;
  version: string | null;
  text: string | null;
  /** This viewer may give the yes. */
  mayGive: boolean;
  /** This viewer gave it, and may take it back. */
  mine: boolean;
};

export function handoverOnPage(
  row: PrdHandoverRow | null,
  viewerId: string,
  isOwner: boolean,
): HandoverOnPage {
  const state = !row || row.withdrawnAt ? "none" : row.doneAt ? "done" : "open";
  const said = state === "none" ? null : row;
  return {
    state,
    at: (said?.doneAt ?? said?.createdAt)?.toISOString() ?? null,
    version: said?.version ?? null,
    text: said?.nowText ?? null,
    mayGive: isOwner,
    mine: said?.userId === viewerId,
  };
}
