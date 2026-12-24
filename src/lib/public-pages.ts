import { publicChromePaths } from "@/config/public-chrome";

/** Public pages the nav does not link, but a reader (or crawler) should find. */
const PAGES_OUTSIDE_NAV = [
  "/thoughts",
  "/support",
  "/investors",
  "/releases",
  "/privacy",
  "/terms",
  "/terms/marketplace",
  "/license",
  "/docs/quickstart",
  "/docs/feedback-widget",
] as const;

/**
 * Every same-site public page path: the public nav's internal links plus the
 * pages it does not carry. Read from config/public-chrome so a page added to the nav
 * cannot be forgotten by the sitemap — it listed 5 of ~25 until 2026-10-01.
 */
export function publicPagePaths(): string[] {
  return [...new Set([...publicChromePaths(), ...PAGES_OUTSIDE_NAV])];
}
