import { markPathD } from "@/config/brand-mark";

/** More turns than any mark render: at this size the coil has room for them. */
const HORIZON_TURNS = 12;

/**
 * The homepage's one image: Loki's own mark, at the size of a horizon.
 *
 * The mark is a rotorelief (config/brand-mark.ts): a coil cut out of a disc,
 * its inner turns drifting off centre, so a plain rotation reads as a tunnel
 * that breathes. Here the same path is drawn wider than the screen and turned
 * once every few minutes, clockwise, which is the direction that pours inward.
 * The geometry comes from `markPathD`, never redrawn; only the number of
 * turns differs, the way a typeface gains detail at display sizes.
 *
 * It is one SVG path and a CSS rotation: no script, nothing fetched, drawn by
 * the server, and still under `prefers-reduced-motion` (globals.css,
 * `.ui-home-disc`). Decorative, so hidden from assistive tech.
 */
export function HomeDisc() {
  return (
    <svg viewBox="0 0 100 100" className="ui-home-disc" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="ui-home-disc-light" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
          <stop offset="55%" stopColor="currentColor" stopOpacity="0.05" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.17" />
        </radialGradient>
      </defs>
      <path
        d={markPathD({ turns: HORIZON_TURNS, samplesPerTurn: 96 })}
        fill="url(#ui-home-disc-light)"
        fillRule="evenodd"
      />
    </svg>
  );
}
