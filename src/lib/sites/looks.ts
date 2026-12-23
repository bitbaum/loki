/**
 * The looks a site Loki writes can have.
 *
 * A model asked for twelve colours picks some that cannot be read on each
 * other, and sitekit (rightly) refuses those. So the model picks a LOOK by
 * name, and each look here is a whole sitekit theme that passes the contrast
 * check (scripts/test/site-looks.ts holds every look to it). Faces are the
 * system ones only: a site Loki writes loads nothing from another server.
 */
import type { SiteThemeInput } from "@bitbaum/sitekit";

type Look = {
  label: string;
  mood: string;
  theme: SiteThemeInput;
  /** The shape its opening is drawn with (a CSS border-radius), and its tilt in degrees. */
  shape: string;
  tilt?: number;
};

const status = { statusPositive: "#2e7d32", statusWarning: "#8a6d00", statusNegative: "#b3261e" };
const statusDark = {
  statusPositive: "#7ccf83",
  statusWarning: "#e3c15a",
  statusNegative: "#ff8a80",
};

export const SITE_LOOKS = {
  paper: {
    label: "Paper",
    shape: "100% 0 0 0",
    mood: "warm off-white, ink text, terracotta accent; calm, crafted (bakeries, studios, makers)",
    theme: {
      palette: {
        surfacePage: "#faf7f2",
        surfaceRaised: "#f1ebe1",
        fgPrimary: "#1f1a14",
        fgSecondary: "#3d352b",
        fgTertiary: "#5a5045",
        fgMuted: "#6b6054",
        borderSubtle: "#e4dccf",
        borderStrong: "#b9ab97",
        accent: "#a4442a",
        ...status,
      },
      type: { heading: "system-serif", body: "system-sans", headingWeight: 600 },
      radius: "soft",
    },
  },
  night: {
    label: "Night",
    shape: "999px",
    mood: "near-black, warm light text, amber accent; bars, music, nightlife, events",
    theme: {
      palette: {
        surfacePage: "#111014",
        surfaceRaised: "#1c1a21",
        fgPrimary: "#f4efe6",
        fgSecondary: "#ddd6ca",
        fgTertiary: "#bdb5a8",
        fgMuted: "#a39b8f",
        borderSubtle: "#2c2932",
        borderStrong: "#4a4552",
        accent: "#f0b44c",
        ...statusDark,
      },
      type: {
        heading: "helvetica",
        body: "system-sans",
        headingWeight: 700,
        trackingDisplay: "-0.02em",
      },
      radius: "none",
    },
  },
  studio: {
    label: "Studio",
    shape: "0",
    mood: "pure white, black type, no colour but one blue; precise, modern (consultants, tech, architects)",
    theme: {
      palette: {
        surfacePage: "#ffffff",
        surfaceRaised: "#f4f4f5",
        fgPrimary: "#0a0a0a",
        fgSecondary: "#27272a",
        fgTertiary: "#52525b",
        fgMuted: "#5f5f68",
        borderSubtle: "#e4e4e7",
        borderStrong: "#a1a1aa",
        accent: "#1d4ed8",
        ...status,
      },
      type: {
        heading: "helvetica",
        body: "helvetica",
        headingWeight: 700,
        trackingDisplay: "-0.03em",
      },
      radius: "none",
    },
  },
  garden: {
    label: "Garden",
    shape: "100% 0 100% 0",
    mood: "soft green-white, deep green accent; fresh, natural (food, health, gardening, wellbeing)",
    theme: {
      palette: {
        surfacePage: "#f6faf5",
        surfaceRaised: "#e9f2e6",
        fgPrimary: "#14231a",
        fgSecondary: "#2b3d31",
        fgTertiary: "#46594c",
        fgMuted: "#56695c",
        borderSubtle: "#d5e3d1",
        borderStrong: "#9fb59a",
        accent: "#2f6b3a",
        ...status,
      },
      type: { heading: "system-sans", body: "system-sans", headingWeight: 700 },
      radius: "round",
    },
  },
  harbour: {
    label: "Harbour",
    shape: "0 100% 0 0",
    mood: "cool white, navy text, sea-blue accent; trustworthy, clear (services, clinics, schools)",
    theme: {
      palette: {
        surfacePage: "#f7f9fc",
        surfaceRaised: "#eaf0f7",
        fgPrimary: "#0f1e33",
        fgSecondary: "#24364f",
        fgTertiary: "#3e5169",
        fgMuted: "#4d6078",
        borderSubtle: "#d7e0eb",
        borderStrong: "#98a9bf",
        accent: "#0b5c99",
        ...status,
      },
      type: { heading: "system-sans", body: "system-sans", headingWeight: 600 },
      radius: "soft",
    },
  },
  rose: {
    label: "Rose",
    shape: "62% 38% 54% 46% / 48% 58% 42% 52%",
    mood: "blush white, plum text, rose accent; gentle, personal (salons, beauty, weddings, florists)",
    theme: {
      palette: {
        surfacePage: "#fdf7f8",
        surfaceRaised: "#f7e9ec",
        fgPrimary: "#2a1520",
        fgSecondary: "#432a36",
        fgTertiary: "#5e4350",
        fgMuted: "#6d5260",
        borderSubtle: "#efdbe0",
        borderStrong: "#c9a5b0",
        accent: "#a3294f",
        ...status,
      },
      type: { heading: "system-serif", body: "system-sans", headingWeight: 500 },
      radius: "round",
    },
  },
  bistro: {
    label: "Bistro",
    shape: "999px 999px 0 0",
    mood: "cream, near-black serif type, wine-red accent; classic, hospitable (restaurants, wine, hotels)",
    theme: {
      palette: {
        surfacePage: "#fbf6ec",
        surfaceRaised: "#f2e9d8",
        fgPrimary: "#1d1712",
        fgSecondary: "#3a2f26",
        fgTertiary: "#574a3e",
        fgMuted: "#66584b",
        borderSubtle: "#e6dac4",
        borderStrong: "#bba88a",
        accent: "#7d1f2b",
        ...status,
      },
      type: { heading: "system-serif", body: "system-serif", headingWeight: 600 },
      radius: "none",
    },
  },
  slate: {
    label: "Slate",
    shape: "2.5rem",
    tilt: 24,
    mood: "dark blue-grey, light text, mint accent; technical, focused (software, games, creators)",
    theme: {
      palette: {
        surfacePage: "#0f1720",
        surfaceRaised: "#17222e",
        fgPrimary: "#e8eef4",
        fgSecondary: "#cbd5df",
        fgTertiary: "#a9b6c3",
        fgMuted: "#93a1af",
        borderSubtle: "#223140",
        borderStrong: "#3b4e61",
        accent: "#5fd3b3",
        ...statusDark,
      },
      type: {
        heading: "system-sans",
        body: "system-sans",
        headingWeight: 700,
        trackingDisplay: "-0.02em",
      },
      radius: "soft",
    },
  },
} as const satisfies Record<string, Look>;

export type SiteLookName = keyof typeof SITE_LOOKS;

export const SITE_LOOK_NAMES = Object.keys(SITE_LOOKS) as SiteLookName[];

export function isSiteLook(value: unknown): value is SiteLookName {
  return typeof value === "string" && value in SITE_LOOKS;
}

/** The look a model named, or the one that offends nobody. */
export function lookTheme(name: unknown): { name: SiteLookName; theme: SiteThemeInput } {
  const pick: SiteLookName = isSiteLook(name) ? name : "paper";
  return { name: pick, theme: SITE_LOOKS[pick].theme };
}

/** Which look a stored theme is, if it is one of these (for a change request). */
export function lookOfTheme(theme: unknown): SiteLookName | null {
  const accent = (
    theme as { palette?: { accent?: string } } | null
  )?.palette?.accent?.toLowerCase();
  if (!accent) return null;
  return (
    SITE_LOOK_NAMES.find((n) => SITE_LOOKS[n].theme.palette.accent.toLowerCase() === accent) ?? null
  );
}

/** The shape of a theme's look as CSS for site.css; nothing for a theme that is no look. */
export function lookShapeCss(theme: unknown): string {
  const name = lookOfTheme(theme);
  if (!name) return "";
  const { shape, tilt = 0 }: Look = SITE_LOOKS[name];
  return `:root{--shape:${shape};--tilt:${tilt}deg}`;
}

/** The longest word of a page's opening headline, for its size in site.css. */
export function longestWordCss(page: {
  sections: readonly { kind: string; statement?: string }[];
}): string {
  const first = page.sections[0];
  if (first?.kind !== "hero" || !first.statement) return "";
  const longest = Math.max(...first.statement.split(/[\s\u00ad-]+/).map((w) => [...w].length), 8);
  return `:root{--longest:${longest}}`;
}
