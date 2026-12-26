/**
 * Which side of a customer's page the feedback tab sits on.
 *
 * The tab is the same on every site: slim, flush with a side edge, in the
 * middle of it (widget/placement.ts). The operator chooses the side; each
 * person can drag it further for themselves. The choice travels with the TOKEN
 * and is served by /api/widget-boot, so changing it is one tap in Loki and
 * nothing in the customer's code.
 *
 * What is stored is older than that: one of four corners, two offsets and
 * whether to step aside, from when the button looked for a free corner on each
 * page. The shape stays (old rows, and widget copies still cached in a
 * browser), and only the side of the corner counts.
 */

/** The corners a stored placement may name. */
export const WIDGET_CORNERS = ["bottom-right", "bottom-left", "top-right", "top-left"] as const;
export type WidgetCorner = (typeof WIDGET_CORNERS)[number];

export type WidgetSide = "left" | "right";

/** Bounds and default of the stored offsets, in CSS px. */
export const WIDGET_OFFSET_MIN = 0;
export const WIDGET_OFFSET_MAX = 240;
export const WIDGET_OFFSET_DEFAULT = 16;

export interface WidgetPlacement {
  corner: WidgetCorner;
  offsetX: number;
  offsetY: number;
  autoAvoid: boolean;
}

export const WIDGET_PLACEMENT_DEFAULT: WidgetPlacement = {
  corner: "bottom-right",
  offsetX: WIDGET_OFFSET_DEFAULT,
  offsetY: WIDGET_OFFSET_DEFAULT,
  autoAvoid: true,
};

function clampOffset(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return WIDGET_OFFSET_DEFAULT;
  return Math.min(WIDGET_OFFSET_MAX, Math.max(WIDGET_OFFSET_MIN, Math.round(n)));
}

/**
 * Coerce anything into a usable placement.
 *
 * Total by design: this runs on the boot path, which every page load of every
 * customer site hits. A malformed or half-migrated row must degrade to the
 * default placement, never to a thrown error that stops the widget rendering
 * at all. Validation that can refuse to answer is the wrong shape here.
 */
export function normalizeWidgetPlacement(input: unknown): WidgetPlacement {
  if (!input || typeof input !== "object") return { ...WIDGET_PLACEMENT_DEFAULT };
  const raw = input as Partial<Record<keyof WidgetPlacement, unknown>>;
  const corner = WIDGET_CORNERS.includes(raw.corner as WidgetCorner)
    ? (raw.corner as WidgetCorner)
    : WIDGET_PLACEMENT_DEFAULT.corner;
  return {
    corner,
    offsetX: clampOffset(raw.offsetX),
    offsetY: clampOffset(raw.offsetY),
    autoAvoid: raw.autoAvoid === undefined ? true : Boolean(raw.autoAvoid),
  };
}

/** The side a stored placement means. Mirrored by sideOf in
 *  widget/placement.ts, which cannot import from here. */
export function widgetSide(placement: unknown): WidgetSide {
  return normalizeWidgetPlacement(placement).corner.endsWith("left") ? "left" : "right";
}

/** What is stored when an operator chooses a side. */
export function placementForSide(side: WidgetSide): WidgetPlacement {
  return { ...WIDGET_PLACEMENT_DEFAULT, corner: side === "left" ? "bottom-left" : "bottom-right" };
}
