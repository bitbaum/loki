/**
 * Is an in-app link a page that exists? Read from the route list the
 * "must keep working" test keeps (scripts/test/fixtures/route-snapshot.json),
 * so a link built by hand to an address shaped like a page cannot pass for
 * one. Written after the Inbox's list linked every report to
 * `/feedback/<id>`, which no page answers (11 Dec 2026).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

let pages: RegExp[] | null = null;

function pagePatterns(): RegExp[] {
  if (pages) return pages;
  const snapshot = JSON.parse(
    readFileSync(join(__dirname, "../fixtures/route-snapshot.json"), "utf8"),
  ) as { routes: string[] };
  pages = snapshot.routes
    .filter((route) => route.endsWith(" page"))
    .map((route) => route.slice(0, -" page".length))
    .map(
      (path) =>
        new RegExp(
          `^${path
            .split("/")
            .slice(1)
            .map((segment) =>
              // An optional catch-all answers its own address too: /admin.
              /^\[\[\.\.\..+\]\]$/.test(segment)
                ? "(?:/.+)?"
                : /^\[\.\.\..+\]$/.test(segment)
                  ? "/.+"
                  : /^\[.+\]$/.test(segment)
                    ? "/[^/]+"
                    : `/${segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
            )
            .join("")}/?$`,
        ),
    );
  return pages;
}

/** The path of an in-app link, without its query and its hash. */
export function pathOfLink(href: string): string {
  return href.split(/[?#]/)[0] || "/";
}

export function isRealPage(href: string): boolean {
  if (!href.startsWith("/") || href.startsWith("//")) return false;
  const path = pathOfLink(href);
  return pagePatterns().some((pattern) => pattern.test(path));
}
