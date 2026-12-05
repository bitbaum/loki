/**
 * Version 1 of a site made from a build request's brief.
 *
 * The brief is what a visitor typed on /change. This puts the site's name and
 * their own words on one page and nothing else: no generated copy, no invented
 * address, hours or claims (the skeleton's rule). The words are shown as the
 * visitor wrote them, so version 1 is a faithful starting page, not a finished
 * site — the owner (or an agent, through POST /api/sites/[id]/versions) writes
 * version 2 on top of it. A generator (ADR-0003) replaces this function, not
 * its callers.
 */
import type { SiteSpec } from "@bitbaum/sitekit";
import { skeletonSpec } from "@/lib/sites/skeleton";
import { checkSiteSpec } from "@/lib/sites/version";

const LEAD_MAX = 600;

export function specFromBrief(title: string, brief: { changes?: unknown }): SiteSpec {
  const words = typeof brief.changes === "string" ? brief.changes.trim().slice(0, LEAD_MAX) : "";
  const base = skeletonSpec(title);
  if (!words) return base;
  const spec: SiteSpec = {
    ...base,
    pages: [
      {
        ...base.pages[0],
        sections: [{ kind: "hero", statement: base.chrome.name, lead: [words] }],
      },
    ],
  };
  // A brief the engine's spec cannot hold (a limit sitekit enforces) falls
  // back to the skeleton: a site that opens beats one that was refused.
  return checkSiteSpec(spec).ok ? spec : base;
}
