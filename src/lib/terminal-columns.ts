/**
 * How wide the Terminal's three columns are in the room there is. The terminal
 * in the middle is drawn at no fewer than TERMINAL_MIN_COLS columns, so a
 * middle narrower than that cuts it off: at 1280 px with the session list and
 * the side pane open, both edges were missing (2 Jan 2027). The widths a
 * person dragged hold while there is room; then the side pane gives way, then
 * the list, and last the list leaves while the side pane is open. Pure.
 */
import { TERMINAL_MIN_COLS, TERMINAL_MIN_FONT } from "@/lib/terminal-viewport";

/** The grid's gap between two columns. */
export const COLUMN_GAP = 12;
/** A character is 0.6 of its size in the terminal's font, rounded up, and the
 *  grid keeps room for its own scrollbar. */
export const TERMINAL_MIN_WIDTH = Math.ceil(TERMINAL_MIN_COLS * TERMINAL_MIN_FONT * 0.61) + 16;
/** Narrower than these the list and the side pane are no use. */
const SIDE_LEAST = 240;
const PANE_LEAST = 280;

export function shellColumns({
  width,
  side,
  pane,
  paneShown,
}: {
  /** The room for all columns; null while it is not measured. */
  width: number | null;
  side: number;
  pane: number;
  paneShown: boolean;
}): { side: number; pane: number; sideShown: boolean } {
  if (width === null) return { side, pane, sideShown: true };
  const gaps = COLUMN_GAP * (paneShown ? 2 : 1);
  let over = side + (paneShown ? pane : 0) + gaps + TERMINAL_MIN_WIDTH - width;
  const give = (have: number, least: number) => {
    const given = Math.min(Math.max(0, over), Math.max(0, have - least));
    over -= given;
    return have - given;
  };
  const nextPane = paneShown ? give(pane, PANE_LEAST) : pane;
  const nextSide = give(side, SIDE_LEAST);
  if (over <= 0 || !paneShown) return { side: nextSide, pane: nextPane, sideShown: true };
  const alone = width - COLUMN_GAP - TERMINAL_MIN_WIDTH;
  return { side: 0, pane: Math.max(PANE_LEAST, Math.min(pane, alone)), sideShown: false };
}
