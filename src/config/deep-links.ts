/**
 * Every address a notification, an email or a native app may open, in one
 * file (redesign PRD 2.6, item R6). A phone app that registers these patterns
 * opens the same places the web app does; nothing else is promised to stay.
 *
 * `:name` is one path segment. A pattern is added here in the change that
 * first sends a link of that shape, and scripts/test/deep-links.ts checks
 * that each one has a page.
 */
export type DeepLink = {
  /** The path pattern, with `:name` for a segment. */
  pattern: string;
  /** What opens there, in the words the app uses. */
  opens: string;
  /** Needs a signed-in person. A link page carries its own token instead. */
  signedIn: boolean;
};

export const DEEP_LINKS: DeepLink[] = [
  { pattern: "/loki", opens: "Ask Loki", signedIn: true },
  { pattern: "/inbox", opens: "Inbox", signedIn: true },
  { pattern: "/projects", opens: "Projects", signedIn: true },
  { pattern: "/projects/:id", opens: "A project", signedIn: true },
  { pattern: "/terminal", opens: "Terminal", signedIn: true },
  { pattern: "/compute", opens: "Compute", signedIn: true },
  { pattern: "/compute/more", opens: "More power", signedIn: true },
  { pattern: "/compute/more/:id", opens: "A computer on offer", signedIn: true },
  { pattern: "/activity", opens: "Activity", signedIn: true },
  { pattern: "/settings", opens: "Settings", signedIn: true },
  { pattern: "/feedback/:id/watch-fix", opens: "A fix being made for a report", signedIn: true },
  { pattern: "/a/:token", opens: "An approval from a message", signedIn: false },
  { pattern: "/f/:token", opens: "A decision on a report", signedIn: false },
  { pattern: "/share/project/:token", opens: "A shared project", signedIn: false },
  { pattern: "/share/task/:token", opens: "A shared task", signedIn: false },
];

/** Where the installed app opens (the manifest's `start_url`). */
export const APP_START = "/loki";

/** Whether an address is one of the listed patterns. */
export function isDeepLink(pathname: string): boolean {
  const parts = pathname.split("?")[0].split("/").filter(Boolean);
  return DEEP_LINKS.some((link) => {
    const want = link.pattern.split("/").filter(Boolean);
    return (
      want.length === parts.length &&
      want.every((segment, i) => segment.startsWith(":") || segment === parts[i])
    );
  });
}
