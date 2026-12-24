/**
 * The order a handed-over PRD is built in (redesign PRD 0A, item R5.2): what
 * starts next, what is set aside for the owner, and what waits on that.
 *
 * The PRD's rule (0A.2, step 5): a question the build cannot answer from the
 * PRD parks its item as "needs G", "and the session moves to the next item
 * that does not depend on it". So an item that is held does not stop the
 * build; the items that name it wait, and everything else goes on.
 *
 * Pure. It decides; nothing here starts a session. Whether a PRD is handed
 * over at all (the one yes, 0A.1) needs a record that does not exist yet, so
 * today this only says what WOULD start next, and the page shows what is set
 * aside.
 */
import type { PrdPageItem } from "./page-data";
import { phaseGroup } from "./phases";
import { itemIdsIn } from "./sessions";

type Item = Pick<
  PrdPageItem,
  "id" | "title" | "status" | "session" | "reason" | "body" | "stop" | "track" | "phase"
>;

export type HandoverPlan = {
  /** The item to start now, or null when none should. */
  start: { id: string; title: string } | null;
  /** Items a session is on. */
  running: string[];
  /** Items set aside until the owner answers, each with what it waits for. */
  parked: Array<{ id: string; why: string }>;
  /** Items that have not started and name a parked item, with which. */
  waiting: Array<{ id: string; on: string[] }>;
  /** Items that can still start after `start`. */
  left: number;
  /** Nothing can start and nothing is running: only the owner can move it on. */
  stopped: boolean;
  /** What happens next, in a sentence. */
  next: string;
  /** What is set aside and what waits on it, in a sentence; null when nothing is. */
  aside: string | null;
};

const list = (ids: string[]) =>
  ids.length <= 3 ? ids.join(", ") : `${ids.slice(0, 3).join(", ")} and ${ids.length - 3} more`;

export function handoverPlan(
  items: readonly Item[],
  /** Sessions at once. One, until capacity says more (7.3). */
  maxAtOnce = 1,
): HandoverPlan {
  // The items of this build, in the order of the index: not the sign-up
  // track, not what runs before or after the build (the same set as "Next").
  const build = items.filter((i) => i.track === "build" && phaseGroup(i.phase).queued);
  const known = new Set(items.map((i) => i.id));

  const running = build.filter((i) => i.status === "in-progress").map((i) => i.id);
  const parked = build
    .filter((i) => i.status === "held")
    .map((i) => ({ id: i.id, why: i.session?.heldReason ?? i.reason }));
  const parkedIds = new Set(parked.map((p) => p.id));

  const waiting: HandoverPlan["waiting"] = [];
  const free: Item[] = [];
  for (const item of build) {
    if (item.status !== "not-started") continue;
    const on = itemIdsIn([item.body, item.stop].filter(Boolean).join("\n"), known).filter(
      (id) => id !== item.id && parkedIds.has(id),
    );
    if (on.length > 0) waiting.push({ id: item.id, on });
    else free.push(item);
  }

  const room = running.length < maxAtOnce;
  const first = free[0] ?? null;
  const start = room && first ? { id: first.id, title: first.title } : null;
  const stopped = running.length === 0 && free.length === 0;

  const next = start
    ? `${start.id} starts next.`
    : running.length > 0
      ? first
        ? `${list(running)} ${running.length === 1 ? "is" : "are"} being built; ${first.id} starts when ${running.length === 1 ? "it is" : "one is"} built.`
        : `${list(running)} ${running.length === 1 ? "is" : "are"} being built; nothing else can start.`
      : parked.length > 0 || waiting.length > 0
        ? "Nothing can start until you answer what is set aside."
        : "Every item of this build has work linked to it.";

  const aside =
    parked.length === 0
      ? null
      : [
          `Set aside for you: ${parked.map((p) => `${p.id} (${p.why.replace(/[.\s]+$/, "")})`).join("; ")}.`,
          waiting.length > 0
            ? `${list(waiting.map((w) => w.id))} ${waiting.length === 1 ? "waits" : "wait"} on ${waiting.length === 1 ? "it" : "that"}; the rest goes on.`
            : "The rest goes on.",
        ].join(" ");

  return {
    start,
    running,
    parked,
    waiting,
    left: Math.max(0, free.length - (start ? 1 : 0)),
    stopped,
    next,
    aside,
  };
}
