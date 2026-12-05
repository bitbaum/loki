/**
 * Version 1 of a site nobody has written yet.
 *
 * It says only what is true: the name it was given, and that the site is
 * being written. No invented tagline, address, hours or claims — the Site
 * Factory's rule is that a generated site fabricates nothing, and an empty
 * page that says so is honest where a plausible one is not.
 */
import type { SiteSpec } from "@bitbaum/sitekit";

export function skeletonSpec(title: string): SiteSpec {
  const name = title.trim() || "New site";
  return {
    chrome: { name, tagline: name, footerNote: name },
    pages: [
      {
        path: "",
        title: name,
        sections: [{ kind: "hero", statement: name, lead: ["This site is being written."] }],
      },
    ],
  };
}
