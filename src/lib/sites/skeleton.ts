/**
 * Version 1 of a site nobody has written yet.
 *
 * It says only what is true: the name it was given, and that the site is
 * being written. No invented tagline, address, hours or claims — the Site
 * Factory's rule is that a generated site fabricates nothing, and an empty
 * page that says so is honest where a plausible one is not.
 */
import type { SiteSpec } from "@bitbaum/sitekit";

const BEING_WRITTEN = "This site is being written.";

export function skeletonSpec(title: string): SiteSpec {
  const name = title.trim() || "New site";
  return {
    chrome: { name, tagline: name, footerNote: name },
    pages: [
      {
        path: "",
        title: name,
        sections: [{ kind: "hero", statement: name, lead: [BEING_WRITTEN] }],
      },
    ],
  };
}

/**
 * Does this version still say nothing but its name? Contact details can be put
 * on it before it is written, so the sentence is what tells, not the shape.
 */
export function isUnwritten(spec: SiteSpec): boolean {
  return spec.pages.some((p) =>
    p.sections.some((s) => s.kind === "hero" && s.lead.includes(BEING_WRITTEN)),
  );
}
