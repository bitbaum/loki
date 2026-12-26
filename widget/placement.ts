/**
 * Where the feedback tab sits. Pure arithmetic, no DOM.
 *
 * One shape, one home, for everybody on every site: a slim tab flush against a
 * side edge, vertically centred. It is moved by three things only, strongest
 * first, and never by measuring what happens to be under it:
 *
 *   1. the person, who dragged it (or used the arrow keys);
 *   2. the page, with `data-fc-place="left|right"` and `data-fc-avoid`;
 *   3. the operator, whose saved corner says which side.
 *
 * It used to look for a free slot on each page, in several shapes, so it was a
 * different thing in a different place on every site and nobody could say where
 * it would be. A fixed place can be learned, and a wrong one can be dragged.
 */

export type Side = "left" | "right";

/** The tab's size in CSS px, the same for visitor and owner. theme.ts draws it
 *  from these numbers. 44 is the touch minimum; the handle you see is its
 *  outer 32px. */
export const TAB_WIDTH = 44;
export const TAB_HEIGHT = 112;

/** Kept clear at the bottom of the screen: that corner is where a site's own
 *  chat, its bars and the phone's home indicator are. */
export const BOTTOM_CLEAR = 120;
/** Kept clear at the top, and around anything marked `data-fc-avoid`. */
export const EDGE_GAP = 16;

/** Which side a placement asks for. Loki still stores the four corners an
 *  operator could once choose; only the side of them counts now. Total: a bad
 *  value must never stop the widget rendering. Mirrors widgetSide in
 *  src/config/widget-placement.ts, which the widget cannot import. */
export function sideOf(placement: unknown): Side {
  const corner = (placement as { corner?: unknown } | null | undefined)?.corner;
  return corner === "bottom-left" || corner === "top-left" ? "left" : "right";
}

/** Where a person put the tab: which edge, and how far down the allowed band
 *  (0 top, 1 bottom). A fraction, so the spot survives a rotated phone. */
export type TabPosition = { side: Side; y: number };

/** The heights the tab's top may have, in px. */
export type Band = { min: number; max: number };

export function tabBand(
  viewportHeight: number,
  insets: { top: number; bottom: number } = { top: 0, bottom: 0 },
): Band {
  const min = EDGE_GAP + insets.top;
  const max = viewportHeight - TAB_HEIGHT - BOTTOM_CLEAR - insets.bottom;
  // A screen too short for both margins gives one position, near the top.
  return { min, max: Math.max(min, max) };
}

const clamp = (value: number, { min, max }: Band) => Math.min(max, Math.max(min, value));

/** The tab's own home: the middle of the edge. */
export const centredTop = (viewportHeight: number, band: Band): number =>
  Math.round(clamp((viewportHeight - TAB_HEIGHT) / 2, band));

export const topFor = (y: number, band: Band): number =>
  Math.round(band.min + Math.min(1, Math.max(0, y)) * (band.max - band.min));

export const fractionFor = (top: number, band: Band): number =>
  band.max === band.min ? 0 : (clamp(top, band) - band.min) / (band.max - band.min);

/**
 * The height nearest to `want` that is inside the band and clear of every
 * `avoid` stretch (the parts of this edge the page marked `data-fc-avoid`).
 * With no clear height at all it stays where it was wanted: the tab is never
 * missing.
 */
export function clearTop(
  want: number,
  band: Band,
  avoid: ReadonlyArray<{ top: number; bottom: number }> = [],
): number {
  const start = Math.round(clamp(want, band));
  const isClear = (top: number) =>
    top >= band.min &&
    top <= band.max &&
    avoid.every((a) => top >= a.bottom + EDGE_GAP || top + TAB_HEIGHT <= a.top - EDGE_GAP);
  // The nearest clear height is the start itself or flush against a stretch.
  const candidates = avoid.flatMap((a) => [
    Math.floor(a.top - EDGE_GAP - TAB_HEIGHT),
    Math.ceil(a.bottom + EDGE_GAP),
  ]);
  return (
    [start, ...candidates]
      .filter(isClear)
      .sort((a, b) => Math.abs(a - start) - Math.abs(b - start))[0] ?? start
  );
}

/** One arrow-key press from `from`: at least `step` further in `direction`, and
 *  past a marked stretch rather than stuck in front of it. */
export function nudgeTop(
  from: number,
  direction: -1 | 1,
  step: number,
  band: Band,
  avoid: ReadonlyArray<{ top: number; bottom: number }> = [],
): number {
  const end = direction === 1 ? band.max : band.min;
  for (let want = from + direction * step; ; want += direction * step) {
    const top = clearTop(want, band, avoid);
    if ((top - from) * direction > 0) return top;
    if ((want - end) * direction >= 0) return from;
  }
}

// ---- rectangles and verdicts, shared with host-scan.ts ----

/** Gap kept between something of ours and any control or layer of the page. */
export const AVOID_GAP = 12;

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Copy anything rect-shaped into a plain Rect.
 *
 * Never spread a DOMRect: left/top/right/bottom are GETTERS ON THE PROTOTYPE,
 * so `{...rect}` is `{}`, every comparison becomes `undefined < number`, and
 * nothing is ever in the way. Silently. Tests with object literals pass.
 */
export function toRect(r: Rect | DOMRect): Rect {
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

/** Do two rectangles overlap at all? Touching edges do not count. */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/**
 * What a rectangle of ours would cover, best to worst.
 *
 * - `free`: nothing of the host's that matters: background, margin.
 * - `text`: in-flow words. Nothing to click, but someone is reading them.
 * - `surface`: part of a control far bigger than us: a pannable map, a canvas,
 *   a card that is one big link. The rest of it still works.
 * - `layer`: a host layer's content: a fixed or sticky bar, a bottom sheet, an
 *   inner scroll panel, which scrolls small targets under us.
 * - `blocked`: an ordinary control, or anything marked `data-fc-avoid`.
 */
export const SLOT_VERDICTS = ["free", "text", "surface", "layer", "blocked"] as const;
export type SlotVerdict = (typeof SLOT_VERDICTS)[number];

/**
 * What a page asked for with `data-fc-place`.
 *
 * - `left` / `right`: the tab's side.
 * - `hidden`: no tab while the region is rendered, for a checkout or an open
 *   dialog; the page then offers its own control that calls `Loki.report()`.
 * - `host`: the page draws the button itself and this region IS it (Loki's own
 *   top bar): it calls `Loki.open()` and shows `Loki.status`. When the region
 *   goes, the tab comes back on its own.
 */
export type PlaceDirective = Side | "hidden" | "host";

/**
 * Resolve `data-fc-place` declarations, given outermost (<html>) first and
 * then the page's regions in document order. The last valid one wins, so a
 * page region overrides a site-wide default on <html>. Except: a REGION saying
 * "hidden" (an open dialog) always wins, and a rendered "host" outranks every
 * side. `tab` asked for today's only shape back when there were others: it is
 * still accepted, and like any region it lifts a "hidden" set on <html>, but
 * it keeps the side. Unknown values are ignored rather than guessed at.
 */
export function resolvePlaceDirective(
  values: Array<string | null | undefined>,
): PlaceDirective | null {
  let out: Side | "hidden" | null = null;
  let regionHidden = false;
  let host = false;
  values.forEach((raw, i) => {
    const v = (raw ?? "").trim().toLowerCase();
    if (v === "left" || v === "right" || v === "hidden") out = v;
    if (v === "tab" && out === "hidden") out = null;
    if (v === "hidden" && i > 0) regionHidden = true;
    if (v === "host") host = true;
  });
  return regionHidden ? "hidden" : host ? "host" : out;
}
