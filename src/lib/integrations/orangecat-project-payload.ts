import { projectHeadline } from "@/lib/project-display";
import type { ProfileSide } from "./orangecat-profile";

export type OrangeCatProjectPayload = {
  title: string;
  description: string;
  status: "active";
  website_url?: string;
  work_status?: string;
  source_url?: string;
};

/**
 * The public projection of a Loki project.
 *
 * Deliberately lossy (bridge spec Part C): OC gets what the public should see;
 * dirPath and agent prefs stay Loki-private.
 *
 * `website_url` used to be hardcoded to Loki's own dashboard, so every
 * project ever published claimed loki.orangecat.ch/projects as its
 * website — a visitor clicking "Bitbaum"'s website link landed on a Loki
 * page they cannot even read. The field is now omitted unless we know the
 * project's real site: no website is a true statement, someone else's website
 * is not.
 *
 * `side` is what Loki says of the project in the fields of an OrangeCat page
 * (lokiProfileSide): the line and the Story as its description, where it
 * stands, and where its source is. Until 2026-12-31 only the name, one line
 * and the live URL went over, so a project with a full Story here had a page
 * of one sentence there, and the page could not say where its facts come
 * from. Without `side` (a caller that could not read the Story) the old,
 * shorter page is still made rather than none.
 *
 * Pure so this mapping is testable — the bug it replaces was invisible for as
 * long as it was buried in a fetch body.
 */
export function buildOrangeCatProjectPayload(
  project: {
    name: string;
    description: string | null;
    liveUrl: string | null;
  },
  side?: ProfileSide | null,
): OrangeCatProjectPayload {
  const website = side?.website_url ?? project.liveUrl;
  return {
    title: project.name,
    description:
      side?.description ?? projectHeadline(project.description) ?? "Built in public with Loki.",
    status: "active",
    ...(website ? { website_url: website } : {}),
    ...(side?.work_status ? { work_status: side.work_status } : {}),
    ...(side?.source_url ? { source_url: side.source_url } : {}),
  };
}
