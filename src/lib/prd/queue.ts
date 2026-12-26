/**
 * The order a PRD's open items are built in, with a reason for each (R53).
 * What the person chose comes first and stays: an item pinned to the top, put
 * off, or not to be built. Then, inside the PRD's own phases (Now and Next before
 * the numbered ones, Later last): an item that can
 * start goes before one that waits, one already started before a new one, one
 * that others wait for goes before one
 * that stands alone, then what the PRD marks high, then what needs no stop.
 *
 * An item waits for another only where the PRD says so in words ("needs R5",
 * "depends on R5", "blocked by R5"; or R5 "blocks R7"). A mere mention is not
 * a dependency. Pure: the same PRD and choices always give the same order.
 */
import type { KeptChange } from "./item-layer";
import type { PrdPageItem } from "./page-data";
import { phaseGroup, phaseWaitsFor } from "./phases";

export const ORDER_CHOICES = ["pin", "defer", "skip"] as const;
export type OrderChoice = (typeof ORDER_CHOICES)[number];

export const isOrderChoice = (kind: string): kind is OrderChoice =>
  (ORDER_CHOICES as readonly string[]).includes(kind);

export type QueueEntry = {
  id: string;
  title: string;
  /** Why it stands here, in a line. */
  reason: string;
  /** What the person chose for it, and when (ISO). */
  choice: { kind: OrderChoice; at: string } | null;
  /** Open items it waits for. */
  waitsFor: string[];
};

type Item = Pick<
  PrdPageItem,
  "id" | "title" | "status" | "body" | "stop" | "track" | "phase" | "order"
> &
  Partial<Pick<PrdPageItem, "says" | "session" | "pullRequest">>;

/** Started by the plan's word, with nobody on it and no change open: to be taken up. */
const leftOff = (i: Item) =>
  i.status === "in-progress" && i.says?.state === "in-progress" && !i.session && !i.pullRequest;

const ID = String.raw`\*{0,2}(?:R-?\d+(?:\.\d+)?[a-z]?|S\d+[a-z]?)\b\*{0,2}`;
const IDS = String.raw`(${ID}(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*)${ID})*)`;
const WAITS = new RegExp(
  String.raw`\b(?:depends on|blocked by|waits (?:for|on)|needs|requires)\s+${IDS}`,
  "gi",
);
const BLOCKS = new RegExp(String.raw`(?<!no longer |not )\bblocks\s+${IDS}`, "gi");

function idsAfter(text: string, words: RegExp): string[] {
  return [...text.matchAll(words)].flatMap((m) => m[1]!.match(new RegExp(ID, "g")) ?? []);
}

const clean = (id: string) => id.replaceAll("*", "");
const list = (ids: readonly string[]) =>
  ids.length < 2 ? ids.join("") : `${ids.slice(0, -1).join(", ")} and ${ids.at(-1)}`;

/** What the PRD marks: "HIGH" 2, unmarked or "MEDIUM" 1, "LOW" 0. */
function worth(item: Item): number {
  const mark = /\b(HIGH|MEDIUM|LOW)\b/.exec(`${item.title} ${(item.body ?? "").slice(0, 240)}`);
  return mark?.[1] === "HIGH" ? 2 : mark?.[1] === "LOW" ? 0 : 1;
}

/** The newest choice per item. */
function choicesIn(kept: readonly KeptChange[]): Map<string, QueueEntry["choice"]> {
  const out = new Map<string, QueueEntry["choice"]>();
  for (const c of [...kept].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    if (isOrderChoice(c.kind)) out.set(c.itemId, { kind: c.kind, at: c.createdAt.toISOString() });
  }
  return out;
}

export function orderQueue(items: readonly Item[], kept: readonly KeptChange[] = []): QueueEntry[] {
  const unbuilt = new Set(
    items
      .filter((i) => i.status !== "built" && i.status !== "verified" && i.status !== "live")
      .map((i) => i.id),
  );
  const waits = new Map<string, Set<string>>(items.map((i) => [i.id, new Set()]));
  for (const item of items) {
    const text = [item.body, item.stop].filter(Boolean).join("\n");
    for (const id of phaseWaitsFor(item.phase)) waits.get(item.id)!.add(id);
    for (const id of idsAfter(text, WAITS)) waits.get(item.id)!.add(clean(id));
    for (const id of idsAfter(text, BLOCKS)) {
      if (unbuilt.has(item.id)) waits.get(clean(id))?.add(item.id);
    }
  }
  const choices = choicesIn(kept);
  const open = items
    // The items of this build: not the sign-up track, not what runs before or
    // after it, and nothing that has work linked to it or waits for the owner.
    .filter(
      (i) =>
        i.track === "build" &&
        phaseGroup(i.phase).queued &&
        (i.status === "not-started" || leftOff(i)),
    )
    .map((item) => ({
      item,
      rank: phaseGroup(item.phase).rank,
      choice: choices.get(item.id) ?? null,
      waitsFor: [...waits.get(item.id)!].filter((id) => id !== item.id && unbuilt.has(id)),
      blocks: items
        .filter((o) => o.id !== item.id && unbuilt.has(o.id) && waits.get(o.id)!.has(item.id))
        .map((o) => o.id),
      worth: worth(item),
    }));

  const group = (c: QueueEntry["choice"]) =>
    c?.kind === "pin" ? 0 : c === null ? 1 : c.kind === "defer" ? 2 : 3;
  open.sort(
    (a, b) =>
      group(a.choice) - group(b.choice) ||
      // The newest pin is on top: it is what the person asked for last.
      (a.choice && b.choice ? b.choice.at.localeCompare(a.choice.at) : 0) ||
      a.rank - b.rank ||
      Number(a.waitsFor.length > 0) - Number(b.waitsFor.length > 0) ||
      Number(leftOff(b.item)) - Number(leftOff(a.item)) ||
      b.blocks.length - a.blocks.length ||
      b.worth - a.worth ||
      Number(a.item.stop !== null) - Number(b.item.stop !== null) ||
      a.item.order - b.item.order,
  );

  const pins = open.some((o) => o.choice?.kind === "pin");
  const firstOwn = open.find((o) => o.choice === null);
  return open.map((o) => {
    const wait = o.waitsFor.length > 0 ? `waits for ${list(o.waitsFor)}` : null;
    const why =
      wait ??
      (leftOff(o.item)
        ? "started, and nobody is on it"
        : o.blocks.length > 0
          ? `blocks ${list(o.blocks)}`
          : o.worth === 2
            ? "marked high in the plan"
            : "next in the plan's order");
    const said =
      o.choice?.kind === "pin"
        ? ["you pinned it", wait].filter(Boolean).join("; it ")
        : o.choice?.kind === "defer"
          ? "you put it off"
          : o.choice?.kind === "skip"
            ? "you said not to build it"
            : pins && o === firstOwn
              ? `${why}, after what you pinned`
              : why;
    return {
      id: o.item.id,
      title: o.item.title,
      reason: said[0]!.toUpperCase() + said.slice(1),
      choice: o.choice,
      waitsFor: o.waitsFor,
    };
  });
}

/**
 * What to build next. Never an item the person put off or does not want, and
 * never one that waits for such an item or for work that is not finished,
 * unless the person pinned it. Items that only wait for each other would wait
 * for ever: then the first of them starts.
 */
export function nextInQueue(queue: readonly QueueEntry[]): QueueEntry | null {
  const may = queue.filter((q) => q.choice === null || q.choice.kind === "pin");
  const ready = may.find((q) => q.choice || q.waitsFor.length === 0);
  if (ready) return ready;
  const ids = new Set(may.map((q) => q.id));
  return may.find((q) => q.waitsFor.every((id) => ids.has(id))) ?? null;
}
