/**
 * What this product is called and where it lives — written once, when the
 * product was created from bitbaum/fleet templates/app, and nowhere else.
 *
 * `brand` is the fleet's brand contract (@bitbaum/design-tokens/brand): the
 * header, footer, titles and mail sender read it, so renaming the product is
 * an edit to this file. `design-tokens-brand-check` (in `verify`) fails if
 * the name is typed anywhere else; the baseline in package.json starts at 0.
 *
 * Problem, solution, mission, vision, roadmap and changelog are NOT here: they
 * have one producer, the Loki project profile (fleet AGENTS.md, "The identity
 * contract"), and the roadmap and changelog pages render it.
 */
import { defineBrand } from "@bitbaum/design-tokens/brand";

export const brand = defineBrand({
  name: "__TITLE__",
  slug: "__SLUG__",
  domain: "__HOST__",
  /** The one sentence the product claims. Replace it before launch. */
  promise: "__TITLE__ is in beta.",
  /** The public origin. The box env may override it (NEXT_PUBLIC_APP_URL). */
  url: process.env.NEXT_PUBLIC_APP_URL || undefined,
  sourceUrl: "https://github.com/__WORKFLOW_OWNER__/__SLUG__",
});

/** The older shape, derived from `brand`, for code that reads SITE. */
export const SITE = {
  slug: brand.slug,
  title: brand.name,
  url: brand.url,
  repo: brand.sourceUrl ?? "",
} as const;

/** The fleet map: Loki's published profile of every product, roadmap included. */
export const FLEET_MAP_URL = "https://loki.orangecat.ch/api/fleet/map";
export const FLEET_PROFILE_URL = `https://loki.orangecat.ch/fleet/${SITE.slug}`;
