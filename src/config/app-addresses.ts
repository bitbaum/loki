/**
 * The first part of every address Loki has. A signed-out visitor on any other
 * address gets the page-not-found page instead of the sign-in form, which
 * reads as "you were refused" (redesign PRD R134-13.11).
 *
 * This list decides only that. It never opens a page: an address missing from
 * it answers 404 to everyone, so a mistake here hides a page and cannot expose
 * one. scripts/test/app-addresses.ts compares it with src/app.
 */
export const APP_ADDRESSES: readonly string[] = [
  "a",
  "activity",
  "add-computer",
  "admin",
  "api",
  "atlas",
  "blog",
  "build",
  "change",
  "changelog",
  "claim-feedback",
  "commission",
  "compare",
  "compute",
  "control",
  "crew",
  "docs",
  "download",
  "events",
  "f",
  "feedback",
  "fill",
  "fleet",
  "forgot-password",
  "frontier",
  "fund",
  "goals",
  "habits",
  "how-it-works",
  "inbox",
  "integrations",
  "investors",
  "invite",
  "license",
  "loki",
  "memory",
  "mission",
  "models",
  "money",
  "no-screen",
  "onboarding",
  "p",
  "packages",
  "people",
  "philosophy",
  "pricing",
  "privacy",
  "private",
  "projects",
  "prompts",
  "releases",
  "reset-password",
  "roadmap",
  "robots",
  "s",
  "settings",
  "setup",
  "share",
  "sign-in",
  "sign-out",
  "sign-up",
  "signed-out",
  "site-preview",
  "sites",
  "studio",
  "studio-private",
  "support",
  "take",
  "terminal",
  "terms",
  "thoughts",
  "u",
  "unlock",
  "unsubscribe",
  "verify-email",
  "voice",
  "w",
  "waitlist",
  "whitepaper",
  "why",
  "x-login",
];

const KNOWN = new Set(APP_ADDRESSES);

/** /share holds only these: any other address under it is not a page. */
const SHARED = new Set(["project", "task", "deck"]);

/**
 * How the proxy says "this address is nothing" to Next's own routing, which
 * then shows the page-not-found page (next.config.ts, `beforeFiles`). The
 * proxy cannot rewrite there itself: Next runs on 127.0.0.1 behind Caddy's
 * https, takes a rewrite to its own https address for another site, fetches it
 * and answers every unknown address with a 500 (live on 23 December 2026).
 * Whoever sends this header by hand gets a 404, nothing more.
 */
export const UNKNOWN_ADDRESS_HEADER = "x-loki-unknown-address";

/** True for an address no page, handler or file answers. */
export function isUnknownAddress(pathname: string): boolean {
  const [first, second] = pathname.split("/").filter(Boolean);
  if (!first) return false;
  // Files (/sw.js, /.well-known/…) are the server's to answer.
  if (pathname.includes(".")) return false;
  if (!KNOWN.has(first)) return true;
  return first === "share" && !SHARED.has(second ?? "");
}
