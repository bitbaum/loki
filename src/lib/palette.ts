import { WIDGET_THEME, WIDGET_THEMES } from "./widget-theme.generated";

// JS mirrors of globals.css design tokens for contexts that cannot read CSS
// vars (satori OG images, email HTML, Next metadata themeColor, xterm).
// The look itself is in src/app/globals.css: change a colour there first, then
// the one here that names it. The zinc/gray groups are Tailwind-scale
// greys used only on these framework surfaces (they have no globals.css
// counterpart). Every hex value in this file appears exactly once; consumers
// import the constant instead of re-declaring the literal.

export const PALETTE = {
  light: {
    /** --surface-page (light) = oklch(0.965 0 0): the browser bar beside a light page */
    surfacePage: "#f3f3f3",
    /** --status-negative (light) ≈ oklch(0.50 0.18 25) — digest-email alert stat */
    statusNegative: "#b32228",
    /** --status-positive (light) ≈ oklch(0.44 0.16 145) — digest-email shipped stat */
    statusPositive: "#006700",
  },
  dark: {
    /** Exactly --surface-terminal, and next to --surface-page (dark): share pictures,
     *  the browser bar, the terminal's ground */
    surfacePage: "#0a0a0a",
    /** The brand mark's own off-white (also in public/icon.svg) and the words on share pictures;
     *  a little softer than --text-primary (dark), which is for text on a screen. */
    textPrimary: "#ededed",
    /** Quiet words in an e-mail, which has a white ground: not --text-tertiary (dark). */
    textTertiary: "#666666",
  },
  /** Tailwind zinc-scale mirrors — OG-card greys and xterm. Email chrome
   *  lives in EMAIL_THEME (src/config/comms.ts) and maps to brand tokens. */
  zinc: {
    /** zinc-100 — email body background */
    100: "#f4f4f5",
    /** zinc-200 — terminal foreground + cursor */
    200: "#e4e4e7",
    /** zinc-400 — OG secondary text */
    400: "#a1a1aa",
    /** zinc-500 — email footer text */
    500: "#71717a",
    /** zinc-600 — OG separator dots */
    600: "#52525b",
    /** zinc-700 — OG tag border, terminal selection background */
    700: "#3f3f46",
    /** zinc-950 — email header background, headings, strong text */
    950: "#09090b",
  },
  /** Tailwind gray-scale mirrors — email body copy + OG avatar fill. */
  gray: {
    /** gray-400 — email small print */
    400: "#9ca3af",
    /** gray-500 — email fallback links */
    500: "#6b7280",
    /** gray-700 — email paragraphs */
    700: "#374151",
    /** gray-800 — OG initials-avatar background */
    800: "#1f2937",
  },
  /** Plain white — email card surface + button/header text on dark fills. */
  white: "#ffffff",
  /**
   * The feedback widget's themes, light and dark — DERIVED from Loki's own
   * tokens (src/app/globals.css) by scripts/generate-widget-theme.ts, never
   * typed here. scripts/test/widget-theme-from-tokens.ts fails on drift.
   * `widget` is the dark one, for surfaces that are always dark (the preview
   * gate) and for a widget bundle cached from before there were two.
   */
  widget: WIDGET_THEME,
  widgetThemes: WIDGET_THEMES,
} as const;

/**
 * The browser-chrome colour for the theme actually rendered. The page is dark
 * unless the reader picked light (next-themes `defaultTheme="dark"`), so the
 * chrome follows the resolved theme, not the OS: a light-mode phone used to
 * get a light status bar over a black page (2026-11-12).
 */
export function themeColorFor(resolvedTheme: string | undefined): string {
  return resolvedTheme === "light" ? PALETTE.light.surfacePage : PALETTE.dark.surfacePage;
}
