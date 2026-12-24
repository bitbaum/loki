/**
 * One plan, two views (PRD compute-continuity R955).
 *
 * A piece on the plan page and an item on the PRD page are the same thing
 * seen twice. So a piece that names its item takes its state from that item's
 * evidence (src/lib/prd/status.ts), never from the word typed in the file,
 * and a PRD item nobody has drawn is listed so it can be drawn.
 *
 * One thing evidence cannot see is a switch: "built, switched off" stays as
 * the file has it, and only once the evidence says the piece is built.
 *
 * Pure: the caller reads the walkthrough and the PRD.
 */
import type { PrdPageData } from "@/lib/prd/page-data";
import type { BuiltPictures, PrdStatus } from "@/lib/prd/status";
import type { PathStatus, WalkPath, Walkthrough } from "./model";

/** What the page needs from a PRD item. */
export type PlanItem = {
  id: string;
  title: string;
  status: PrdStatus;
  reason: string;
  /** Pictures of the built page, from the item's walk. */
  pictures?: BuiltPictures;
};

export function planItemsOf(phases: PrdPageData["phases"]): PlanItem[] {
  return phases.flatMap((phase) =>
    phase.items.map(({ id, title, status, reason, pictures }) => ({
      id,
      title,
      status,
      reason,
      pictures,
    })),
  );
}

/** Where a piece's state came from, for the one line under its name. */
export type PieceFrom =
  | {
      from: "evidence";
      item: string;
      /** The PRD page's own sentence for why the item has its status. */
      reason: string;
      /** What the file says, when it says something else. */
      fileSays?: PathStatus;
      /** The built page, to lay beside the drawing (R954). */
      pictures?: BuiltPictures;
    }
  /** No item is named, the item is not in the PRD, or the PRD could not be read. */
  | { from: "file"; why: "no-item" | "item-not-in-prd" | "prd-unread" };

export function stateFromEvidence(file: PathStatus, prd: PrdStatus): PathStatus {
  if (prd === "not-started") return "proposal";
  if (prd === "in-progress" || prd === "held") return "building";
  // Built at least: a switch that is off is still off.
  if (file === "built-off") return "built-off";
  return prd === "live" ? "live" : "built";
}

export type Planned = {
  walkthrough: Walkthrough;
  from: Record<string, PieceFrom>;
  /** PRD items no piece delivers, in the PRD's order. */
  undrawn: Array<{ id: string; title: string }>;
};

/**
 * Lay the PRD's evidence over the pieces. `items` is null when the PRD could
 * not be read: every piece then keeps the file's word and says so.
 */
export function withEvidence(w: Walkthrough, items: readonly PlanItem[] | null): Planned {
  const byId = new Map((items ?? []).map((i) => [i.id, i]));
  const from: Record<string, PieceFrom> = {};
  const paths = w.paths.map((p): WalkPath => {
    if (!p.item) {
      from[p.id] = { from: "file", why: "no-item" };
      return p;
    }
    if (!items) {
      from[p.id] = { from: "file", why: "prd-unread" };
      return p;
    }
    const item = byId.get(p.item);
    if (!item) {
      from[p.id] = { from: "file", why: "item-not-in-prd" };
      return p;
    }
    const status = stateFromEvidence(p.status, item.status);
    from[p.id] = {
      from: "evidence",
      item: item.id,
      reason: item.reason,
      // "Not built" is also what a file that says nothing reads as: no disagreement.
      ...(status !== p.status && p.status !== "proposal" ? { fileSays: p.status } : {}),
      ...(item.pictures && status !== "proposal" ? { pictures: item.pictures } : {}),
    };
    return status === p.status ? p : { ...p, status };
  });
  const drawn = new Set(w.paths.map((p) => p.item).filter(Boolean));
  const undrawn = (items ?? [])
    .filter((i) => !drawn.has(i.id))
    .map((i) => ({ id: i.id, title: i.title }));
  return { walkthrough: { ...w, paths }, from, undrawn };
}
