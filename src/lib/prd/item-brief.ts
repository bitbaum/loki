import { ROADMAP_FILE, ROADMAP_SLUG } from "./item-limits";
import { OWN_PLAN_SLUG } from "./own-plan";

/** Added to the build's brief when the item was changed on the page (revise-item.ts). */
export const CHANGED_ITEM_BRIEF =
  "The owner changed this item's title and text on the PRD page. The version above is the agreed one: write it into the PRD file in place of the old wording, in the same change.";

/** The same, for an item the owner added on the page (item-layer.ts). */
export const ADDED_ITEM_BRIEF =
  "The owner added this item on the PRD page; the PRD file does not have it yet. Write it into the PRD file as it stands above, with its ID, in the item index and the build plan, in the same change.";

/** An item of a ROADMAP.md: the tick is how that plan says it is done. */
export const ROADMAP_ITEM_BRIEF = `This plan is the repository's ${ROADMAP_FILE}. Tick the item's line there in the same pull request, and only when it is true for the people who use the product. If the line is not there yet or the owner changed its words, write it as it stands above.`;

/** The item was begun by a session whose machine is not connected (R5.3). */
export const ELSEWHERE_BRIEF =
  "Another session began this item on a machine that is not connected now. Look for its pushed branch or pull request first and go on from there; do not start over beside it.";

/**
 * What a session is told about an item beside the PRD's own words. A PRD kept
 * outside the repository is never written into it, so nothing asks for that.
 */
export function itemBrief(
  item: {
    added?: unknown;
    yourChanges?: readonly unknown[];
    session?: { disconnected?: boolean } | null;
  },
  keptPrivate = false,
  slug = "",
): string {
  return [
    keptPrivate || slug === OWN_PLAN_SLUG
      ? ""
      : slug === ROADMAP_SLUG
        ? ROADMAP_ITEM_BRIEF
        : item.added
          ? ADDED_ITEM_BRIEF
          : item.yourChanges?.length
            ? CHANGED_ITEM_BRIEF
            : "",
    item.session?.disconnected ? ELSEWHERE_BRIEF : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
