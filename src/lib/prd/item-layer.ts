/**
 * An account's own changes to a PRD's item list, laid over PRD.md (R47): an
 * item reworded, added, removed or moved. Each is a timed version of the list,
 * shown at once and undone one at a time. They reach the file through a pull
 * request, like every change to a PRD (PRD 9A.1), or with the item's build.
 *
 * Pure: laying changes over items, the next free ID, and the words that ask a
 * session to write them into the file.
 */
import { phaseGroup } from "./phases";
import { WORDS_ID_FROM } from "./item-limits";
import { doneMark } from "./own-plan";
import { linkedEvidence, SAID_BUILT, saidNow, type PrdItem } from "./parse";
import { isOrderChoice, type OrderChoice } from "./queue";
import { withItemChanges, type KeptItemChange } from "./revise-item";

export const ITEM_CHANGE_KINDS = ["reword", "add", "remove", "move"] as const;
export type ListChangeKind = (typeof ITEM_CHANGE_KINDS)[number];
/** A change to the list, or the person's choice of when it is built (queue.ts).
 *  A choice never goes into the file and is not one of the changes to undo. */
export type ItemChangeKind = ListChangeKind | OrderChoice;

/** Where an added or moved item stands: its phase, and the item before it
 *  (null: first of its phase). */
export type ItemPlace = { phase: string; after: string | null };

export type KeptChange = KeptItemChange & { kind: ItemChangeKind; place: ItemPlace | null };

/** One change as the page lists it. */
export type OwnChange = {
  item: string;
  kind: ListChangeKind;
  text: string;
  /** ISO. */
  at: string;
  /** The newest change of its item: the one Undo takes back. */
  undoable: boolean;
};

/** The changes to the list itself. */
const listChanges = (kept: readonly KeptChange[]) =>
  kept.filter((c): c is KeptChange & { kind: ListChangeKind } => !isOrderChoice(c.kind));

/** Shown under one heading, whatever each cell adds in brackets. */
const samePhase = (a: string, b: string) => phaseGroup(a).key === phaseGroup(b).key;

const oldestFirst = <T extends KeptChange>(kept: readonly T[]) =>
  [...kept].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

function put(items: PrdItem[], item: PrdItem, place: ItemPlace): PrdItem[] {
  const rest = items.filter((i) => i.id !== item.id);
  const moved = { ...item, phase: place.phase };
  const before = place.after === null ? -1 : rest.findIndex((i) => i.id === place.after);
  const inPhase = rest.flatMap((i, n) => (samePhase(i.phase, place.phase) ? [n] : []));
  const at =
    before >= 0
      ? before + 1
      : // The item it stood after is gone: the end of the phase. First: its start.
        place.after === null
        ? (inPhase[0] ?? rest.length)
        : (inPhase.at(-1) ?? rest.length - 1) + 1;
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}

/**
 * The file's items with the kept changes laid over them. An item the file has
 * by now is the file's: an "add" that was written into it does nothing more.
 */
export function layItemChanges(items: readonly PrdItem[], kept: readonly KeptChange[]): PrdItem[] {
  if (kept.length === 0) return [...items];
  const inFile = new Set(items.flatMap((i) => [i.id, ...i.alsoKnownAs]));
  let out: PrdItem[] = [...items];
  for (const c of oldestFirst(kept)) {
    if (c.kind === "add") {
      if (inFile.has(c.itemId) || !c.place) continue;
      const fresh: PrdItem = {
        id: c.itemId,
        alsoKnownAs: [],
        phase: c.place.phase,
        title: c.title,
        sections: [],
        mockups: null,
        tests: null,
        stop: null,
        body: c.body,
        order: 0,
        track: "build",
        added: true,
      };
      out = put(out, fresh, c.place);
    } else if (c.kind === "remove") {
      out = out.filter((i) => i.id !== c.itemId);
    } else if (c.kind === "move" && c.place) {
      const item = out.find((i) => i.id === c.itemId);
      if (item) out = put(out, item, c.place);
    }
  }
  return withItemChanges(
    out,
    kept.filter((c) => c.kind === "reword"),
  ).map((item, order) => {
    // The changed text may link other evidence than the file's.
    const linked = linkedEvidence(item.body);
    const laid: typeof item = { ...item, order, linked };
    if (linked.length === 0) delete laid.linked;
    // What a changed or added item says of itself is read from the text that
    // shows: its Done mark (only this layer carries one), else its `- Now:`
    // line, which counts as it does in a file. A line the change took out
    // counts no more. A roadmap's tick is the file's own word, and stays.
    if (item.yourChanges || item.added) {
      const now = saidNow(item.body);
      const done = doneMark(item.body) ?? now.doneBy;
      if (done) laid.doneBy = done;
      else if (laid.doneBy === SAID_BUILT) delete laid.doneBy;
      if (now.says) laid.says = now.says;
      else delete laid.says;
    }
    return laid;
  });
}

/** The item a person or an AI tool means by "r12". */
export const itemNamed = <T extends Pick<PrdItem, "id" | "alsoKnownAs">>(
  items: readonly T[],
  id: string,
): T | undefined => {
  const same = (other: string) => other.toLowerCase() === id.toLowerCase();
  return items.find((i) => same(i.id)) ?? items.find((i) => i.alsoKnownAs.some(same));
};

/** Where an item goes for one step up or down in its phase; null at the end. */
export function placeAfterStep(
  items: readonly PrdItem[],
  id: string,
  dir: "up" | "down",
): ItemPlace | null {
  const item = items.find((i) => i.id === id);
  if (!item) return null;
  const phase = items.filter((i) => samePhase(i.phase, item.phase));
  const at = phase.findIndex((i) => i.id === id);
  if (dir === "down") {
    const next = phase[at + 1];
    return next ? { phase: item.phase, after: next.id } : null;
  }
  return at > 0 ? { phase: item.phase, after: phase[at - 2]?.id ?? null } : null;
}

/** "R139": past the highest number used by the file or a kept change, so a
 *  removed item's ID is never given to another. `named`: the IDs merged work
 *  already carries, for an item an older plan had: with its number, a new item
 *  would stand there as built (R121, 26 Dec 2026). */
export function nextItemId(
  items: ReadonlyArray<Pick<PrdItem, "id" | "alsoKnownAs">>,
  kept: readonly KeptChange[],
  named: readonly string[] = [],
): string {
  const ids = [...items.flatMap((i) => [i.id, ...i.alsoKnownAs]), ...kept.map((k) => k.itemId)];
  const highest = Math.max(
    0,
    ...ids.map((id) => Number(/^R(\d+)/.exec(id)?.[1] ?? 0)).filter((n) => n < WORDS_ID_FROM),
  );
  const taken = new Set(named.map((id) => Number(/^R(\d+)/.exec(id)?.[1] ?? 0)));
  let free = highest + 1;
  while (taken.has(free)) free++;
  return `R${free}`;
}

/** The changes as the page lists them, newest first. */
export function ownChanges(kept: readonly KeptChange[]): OwnChange[] {
  const seen = new Set<string>();
  return oldestFirst(listChanges(kept))
    .reverse()
    .map((c) => {
      const undoable = !seen.has(c.itemId);
      seen.add(c.itemId);
      return {
        item: c.itemId,
        kind: c.kind,
        text: c.kind === "reword" ? c.comment : c.title,
        at: c.createdAt.toISOString(),
        undoable,
      };
    });
}

/**
 * The owner's words that ask a session to write these changes into PRD.md:
 * oldest first, as many as fit whole. `count` says how many that is.
 */
export function changesForFile(
  kept: readonly KeptChange[],
  max: number,
): { words: string; count: number; of: number } {
  const lines: string[] = [];
  let size = 0;
  const all = oldestFirst(listChanges(kept));
  for (const c of all) {
    const line =
      c.kind === "add"
        ? `- Add ${c.itemId} to phase ${c.place?.phase ?? "?"}: "${c.title}". ${c.body}`
        : c.kind === "remove"
          ? `- Remove ${c.itemId} (${c.title}).`
          : c.kind === "move"
            ? `- Move ${c.itemId} ${c.place?.after ? `to after ${c.place.after}` : "to the start of its phase"}.`
            : `- Change ${c.itemId}: ${c.comment}`;
    if (size + line.length + 1 > max) break;
    lines.push(line);
    size += line.length + 1;
  }
  return { words: lines.join("\n"), count: lines.length, of: all.length };
}
