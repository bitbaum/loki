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
};

const point = (cx: number, cy: number, r: number, angle: number) =>
  `${(cx + r * Math.cos(angle)).toFixed(2)} ${(cy + r * Math.sin(angle)).toFixed(2)}`;

export function rotorelief(
  phases: Array<{ key: string; items: Array<{ id: string; status: PrdStatus }> }>,
  options: { size?: number; hole?: number } = {},
): Rotorelief {
  const size = options.size ?? 280;
  const hole = options.hole ?? size * 0.2;
  const outer = size / 2 - 2;
  const rings = phases.filter((p) => p.items.length > 0);
  const band = rings.length > 0 ? (outer - hole) / rings.length : 0;
  const stroke = Math.max(2, band * 0.62);
  const c = size / 2;

  return {
    size,
    stroke,
    hole,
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
