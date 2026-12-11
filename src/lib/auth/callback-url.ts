/**
 * Where a person lands after signing in (redesign PRD 6.1.1, "Found live"
 * items 2 and 3; item R17.2). Pure and client-safe.
 *
 * `callbackUrl` comes from the address bar, so it is checked here once, for
 * every form that reads it:
 *
 *  - only a place on this site: a path, never another host;
 *  - never an auth page: signing in after signing out landed back on the
 *    goodbye page;
 *  - an old address goes to today's route (config/redirects), so an old
 *    bookmark inside a sign-in link still arrives.
 */
import { ROUTES } from "@/config/auth";
import { REDIRECTS } from "@/config/redirects";

/** Pages a person is on while signed out; arriving there after signing in is a loop. */
const AUTH_PAGES: readonly string[] = [
  ROUTES.SIGN_IN,
  ROUTES.SIGN_UP,
  ROUTES.SIGN_OUT,
  ROUTES.SIGNED_OUT,
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  // Old spellings of the same pages.
  "/login",
  "/signin",
  "/signup",
  "/register",
];

const pathOf = (url: string) => url.split(/[?#]/)[0]!.replace(/\/+$/, "") || "/";

export function safeCallbackUrl(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback;
  // A path on this site: one leading slash, no scheme, no backslash a
  // browser would read as a slash.
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  const path = pathOf(raw);
  if (AUTH_PAGES.some((page) => path === page || path.startsWith(`${page}/`))) return fallback;
  // An old address that is wired to a new place: go there, keeping nothing
  // of the old one (its query meant something to the old page only).
  const moved = REDIRECTS.find((row) => !row.waitsFor && row.from === path);
  if (moved) return moved.to;
  return raw;
}
