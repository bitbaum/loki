/**
 * The rotorelief's geometry: one ring per phase, read from the centre
 * outwards, and on each ring one arc per item (redesign PRD 9A). Pure, so the
 * drawing is the same on the server, in the browser and in a test.
 */
import type { PrdStatus } from "./status";

export type RotoreliefArc = {
  id: string;
  status: PrdStatus;
  /** SVG path of the arc's centre line. */
  d: string;
};

export type RotoreliefRing = { key: string; radius: number; arcs: RotoreliefArc[] };

export type Rotorelief = {
  /** The side of the square view box. */
  size: number;
  rings: RotoreliefRing[];
  /** Stroke width that leaves a gap between rings. */
  stroke: number;
  /** Radius left free in the centre for the count. */
  hole: number;
  /** SVG path of the centre spiral. */
  spiral: string;
};

const point = (cx: number, cy: number, r: number, angle: number) =>
  `${(cx + r * Math.cos(angle)).toFixed(2)} ${(cy + r * Math.sin(angle)).toFixed(2)}`;

/** More rings than this are too thin to tell apart. */
const RINGS_MAX = 9;

type RingPhase = { key: string; items: Array<{ id: string; status: PrdStatus }> };

/** A ring per numbered phase, Now, Next and Later; the rest share the last ring. */
function ringsOf(phases: readonly RingPhase[]): RingPhase[] {
  const filled = phases.filter((p) => p.items.length > 0);
  if (filled.length <= RINGS_MAX) return filled;
  const own = filled.filter((p) => /^(?:\d+|now|next|later)$/.test(p.key)).slice(0, RINGS_MAX - 1);
  const rest = filled.filter((p) => !own.includes(p)).flatMap((p) => p.items);
  return [...own, { key: "others", items: rest }];
}

/** The faint line from the centre to the first ring that makes the disc turn. */
function spiral(c: number, hole: number): string {
  const turns = 2.25;
  const steps = 54;
  // From half the hole outwards: the count stands in the middle.
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const r = hole * (0.78 + 0.2 * t);
    return `${i === 0 ? "M" : "L"} ${point(c, c, r, -Math.PI / 2 + t * turns * Math.PI * 2)}`;
  }).join(" ");
}

export function rotorelief(
  phases: readonly RingPhase[],
  options: { size?: number; hole?: number } = {},
): Rotorelief {
  const size = options.size ?? 280;
  const hole = options.hole ?? size * 0.2;
  const outer = size / 2 - 2;
  const rings = ringsOf(phases);
  const band = rings.length > 0 ? (outer - hole) / rings.length : 0;
  const stroke = Math.max(2, band * 0.62);
  const c = size / 2;

  return {
    size,
    stroke,
    hole,
    spiral: spiral(c, hole),
    rings: rings.map((phase, ringIndex) => {
      const radius = hole + band * (ringIndex + 0.5);
      const n = phase.items.length;
      // The gap is a fixed length along the ring, so inner arcs are not
      // swallowed by it and outer gaps do not grow wide.
      const gap = n === 1 ? 0 : Math.min((Math.PI * 2) / n / 3, 5 / radius);
      const sweep = (Math.PI * 2) / n - gap;
      // Each ring starts a little further round than the one inside it: the
      // offset is what makes the disc read as a spiral and not as a target.
      const start = -Math.PI / 2 + ringIndex * 0.35;
      return {
        key: phase.key,
        radius,
        arcs: phase.items.map((item, i) => {
          const a0 = start + i * (sweep + gap) + gap / 2;
          // A full circle cannot be drawn as one arc: stop just short of it.
          const a1 = a0 + (n === 1 ? Math.PI * 2 - 0.001 : sweep);
          const large = a1 - a0 > Math.PI ? 1 : 0;
          return {
            id: item.id,
            status: item.status,
            d: `M ${point(c, c, radius, a0)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${large} 1 ${point(c, c, radius, a1)}`,
          };
        }),
      };
    }),
  };
}
