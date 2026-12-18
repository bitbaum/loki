/**
 * What may be stored as a site version: a sitekit SiteSpec that parses.
 *
 * Nothing invalid is ever written. A generator that emits a bad spec gets
 * sitekit's path-addressed issues back ("pages.0.sections.2.items: …") and
 * can fix exactly that field; the engine then never meets a row it cannot
 * render. Pure, so the unit suite runs it with no database.
 */
import { siteSpecSchema, siteThemeSchema, type SiteSpec, type SiteTheme } from "@bitbaum/sitekit";

/**
 * The sitekit version every version row records. Must equal the EXACT pin in
 * package.json — scripts/test/sites-version.ts fails the build when the two
 * drift, so a sitekit upgrade cannot land without this line moving with it.
 */
export const SITEKIT_VERSION = "0.11.0";

export type SpecIssue = { path: string; message: string };

export type SpecCheck = { ok: true; spec: SiteSpec } | { ok: false; issues: SpecIssue[] };

export function checkSiteSpec(input: unknown): SpecCheck {
  const parsed = siteSpecSchema.safeParse(input);
  if (parsed.success) return { ok: true, spec: parsed.data };
  return {
    ok: false,
    issues: parsed.error.issues.map((i) => ({
      path: i.path.map(String).join("."),
      message: i.message,
    })),
  };
}

export type ThemeCheck = { ok: true; theme: SiteTheme } | { ok: false; issues: SpecIssue[] };

/**
 * A site's look: palette, faces, radius. sitekit refuses text below WCAG AA
 * and any face it cannot self-host, so a refusal here is a real one, with the
 * field's path under `theme.`.
 */
export function checkSiteTheme(input: unknown): ThemeCheck {
  const parsed = siteThemeSchema.safeParse(input);
  if (parsed.success) return { ok: true, theme: parsed.data };
  return {
    ok: false,
    issues: parsed.error.issues.map((i) => ({
      path: ["theme", ...i.path.map(String)].join("."),
      message: i.message,
    })),
  };
}
