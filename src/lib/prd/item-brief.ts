/** Added to the build's brief when the item was changed on the page (revise-item.ts). */
export const CHANGED_ITEM_BRIEF =
  "The owner changed this item's title and text on the PRD page. The version above is the agreed one: write it into the PRD file in place of the old wording, in the same change.";

/** The same, for an item the owner added on the page (item-layer.ts). */
export const ADDED_ITEM_BRIEF =
  "The owner added this item on the PRD page; the PRD file does not have it yet. Write it into the PRD file as it stands above, with its ID, in the item index and the build plan, in the same change.";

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
): string {
  return [
    keptPrivate
      ? ""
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
