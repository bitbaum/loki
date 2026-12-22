/**
 * Old addresses and where they go (PRD section 4). An address is redirected
 * only once the place it points at does everything the old page did; until
 * then `waitsFor` names the build item that makes that true, and the old page
 * stays. next.config.ts wires the rows that wait for nothing.
 */
export type RedirectRow = {
  from: string;
  to: string;
  /** Kept for good: an address that mail and bookmarks carry. */
  permanent: boolean;
  waitsFor?: string;
};

export const REDIRECTS: RedirectRow[] = [
  { from: "/control", to: "/inbox", permanent: false },
  { from: "/home", to: "/inbox", permanent: false },
  { from: "/agents", to: "/inbox", permanent: true },
  { from: "/duet", to: "/inbox", permanent: false },
  { from: "/today", to: "/inbox", permanent: false },
  { from: "/approvals", to: "/inbox/approvals", permanent: false },
  { from: "/suggestions", to: "/inbox/suggestions", permanent: false },
  { from: "/my-feedback", to: "/inbox/sent", permanent: false },
  // Only these two addresses: /feedback/:id/watch-fix is in sent mail and is
  // its own route.
  { from: "/feedback", to: "/inbox/reports", permanent: false },
  { from: "/feedback/studio", to: "/inbox/studio", permanent: false },
  { from: "/in-flight", to: "/activity/in-flight", permanent: false },
  { from: "/atlas", to: "/projects", permanent: true },
  // Missions is folded into Projects (PRD section 4). Its two lenses, "Needs a
  // plan" and "Reported done", are filters on the Projects list; a mission's
  // page is the project's page. Wired 14 Dec.
  { from: "/missions", to: "/projects", permanent: false },
  { from: "/missions/:id", to: "/projects/:id", permanent: false },
  // These four were page files holding one redirect each; the table serves
  // them now. A query on the old address is carried over (/digests?window=…).
  { from: "/decisions", to: "/activity", permanent: false },
  { from: "/history", to: "/activity", permanent: false },
  { from: "/digests", to: "/activity", permanent: false },
  { from: "/screen", to: "/terminal?view=browser", permanent: false },
  { from: "/control/workspace", to: "/terminal", permanent: false, waitsFor: "R10" },
  { from: "/system", to: "/compute/health", permanent: false },
  // Machines was renamed Compute on 15 Dec 2026 (computers, servers, graphics
  // cards); robots got their own place. The old address is in mail and
  // bookmarks.
  { from: "/machines", to: "/compute", permanent: true },
  // Old spellings a person still types or has bookmarked (PRD 6.1.1, "Found
  // live" item 3). None of them is a page of its own.
  { from: "/chat", to: "/loki", permanent: true },
  { from: "/login", to: "/sign-in", permanent: true },
  { from: "/signin", to: "/sign-in", permanent: true },
  { from: "/signup", to: "/sign-up", permanent: true },
  { from: "/register", to: "/sign-up", permanent: true },
  { from: "/welcome", to: "/onboarding", permanent: true },
  // A plan's page carries its own last step: reserve now, pay once payments
  // open (app/pricing/[plan]). The invoice itself is OrangeCat's.
  { from: "/checkout/:plan", to: "/pricing/:plan", permanent: false },
  // The fleet map's old name. It had no page, so it answered 404 signed in and
  // /sign-in signed out (the proxy guards unknown paths); the map is /fleet.
  // next.config redirects run before the proxy, so both audiences land there.
  { from: "/ecosystem", to: "/fleet", permanent: true },
];

/** The rows next.config.ts serves today. */
export const WIRED_REDIRECTS: RedirectRow[] = REDIRECTS.filter((row) => !row.waitsFor);
