import type { UserProject } from "@/db/schema";
import { projectTitle } from "@/lib/project-display";
import { canonicalSlug, repoFromGitUrl } from "./build";
import { projectWhat } from "./map";
import { publicText, publicUrl } from "./public-copy";

export type ProfileProject = {
  id: string;
  title: string;
  /** Its reviewed line (FLEET_SITE_COPY), or null. Never the stored description. */
  what: string | null;
  repo: string | null;
  stack: string[];
};

/**
 * One project as /u/<username> may print it. An allowlist, as publicFleetMap
 * is for the fleet map: the page draws from this and never from the row, whose
 * description is the owner's own brief. Which projects are shown at all is
 * getPublicProjects' question.
 */
export function profileProject(
  p: Pick<UserProject, "id" | "name" | "title" | "slug" | "gitUrl" | "stack">,
): ProfileProject {
  const slug = canonicalSlug(p.slug || repoFromGitUrl(p.gitUrl) || p.name);
  return {
    id: p.id,
    title: publicText(projectTitle({ name: p.name, title: p.title })) ?? slug,
    what: projectWhat(slug),
    repo: publicUrl(p.gitUrl),
    stack: (publicText(p.stack) ?? "").split(/[,·\s]+/).filter(Boolean),
  };
}
