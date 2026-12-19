/**
 * What may be stored as a site version: a sitekit SiteSpec that parses.
 *
 * Nothing invalid is ever written. A generator that emits a bad spec gets
 * sitekit's path-addressed issues back ("pages.0.sections.2.items: …") and
 * can fix exactly that field; the engine then never meets a row it cannot
 * render. Pure, so the unit suite runs it with no database.
 */
import { siteSpecSchema, siteThemeSchema, type SiteSpec, type SiteTheme } from "@bitbaum/sitekit";
import packageJson from "../../../package.json";

/**
 * The sitekit version every version row records: the EXACT pin in
 * package.json, read from it rather than typed again. It used to be a literal
 * that had to move by hand with every sitekit bump; the fleet's currency bot
 * raises the pin, and twice in a day (0.12.0 → 0.13.5 → 0.13.6) the bump went
 * red until a person edited this line. scripts/test/sites-version.ts still
 * holds the pin exact and equal to what is installed.
 */
export const SITEKIT_VERSION: string = packageJson.dependencies["@bitbaum/sitekit"];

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
