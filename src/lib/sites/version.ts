/**
 * What may be stored as a site version: a sitekit SiteSpec that parses.
 *
 * Nothing invalid is ever written. A generator that emits a bad spec gets
 * sitekit's path-addressed issues back ("pages.0.sections.2.items: …") and
 * can fix exactly that field; the engine then never meets a row it cannot
 * render. Pure, so the unit suite runs it with no database.
 */
import {
  siteSettingsSchema,
  siteSpecSchema,
  siteThemeSchema,
  type SiteSettings,
  type SiteSpec,
  type SiteTheme,
} from "@bitbaum/sitekit";

/**
 * The sitekit version every version row records. Must equal the EXACT pin in
 * package.json — scripts/test/sites-version.ts fails the build when the two
 * drift, so a sitekit upgrade cannot land without this line moving with it.
 */
export const SITEKIT_VERSION = "0.8.0";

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

export type LookCheck =
  | { ok: true; theme: SiteTheme | null; settings: SiteSettings }
  | { ok: false; issues: SpecIssue[] };

/**
 * A version's look: a sitekit SiteTheme (or null for sitekit's default) and
 * its SiteSettings (`{}` for the defaults). Checked like the spec, so the
 * engine never meets a theme it would refuse — sitekit's theme schema also
 * refuses text colours below WCAG AA. Issue paths start `theme.`/`settings.`.
 */
export function checkSiteLook(input: { theme?: unknown; settings?: unknown }): LookCheck {
  const issues: SpecIssue[] = [];
  let theme: SiteTheme | null = null;
  if (input.theme !== undefined && input.theme !== null) {
    const t = siteThemeSchema.safeParse(input.theme);
    if (t.success) theme = t.data;
    else issues.push(...t.error.issues.map((i) => issue("theme", i)));
  }
  const s = siteSettingsSchema.safeParse(input.settings ?? {});
  if (!s.success) issues.push(...s.error.issues.map((i) => issue("settings", i)));
  if (issues.length > 0 || !s.success) return { ok: false, issues };
  return { ok: true, theme, settings: s.data };
}

function issue(root: string, i: { path: PropertyKey[]; message: string }): SpecIssue {
  return { path: [root, ...i.path.map(String)].join("."), message: i.message };
}
