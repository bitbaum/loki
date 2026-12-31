/**
 * What Loki says of one project, gathered for its page on OrangeCat.
 *
 * The reading half of orangecat-profile.ts. Each value is taken from where the
 * public map already takes it, so the map and the OrangeCat page cannot come
 * to say two different things about one project:
 *
 *   - the line: the reviewed public line (config/fleet-site-copy.ts) for the
 *     studio's own products, else the headline of the owner's description;
 *   - the Story: the four public attributes and the stage, on the entity;
 *   - where it is served and where its code is: the register join, the same
 *     row /api/fleet/map prints.
 *
 * Nothing here is sent anywhere. The owner sees it next to OrangeCat's words
 * and says yes before any of it leaves.
 */

import { and, eq, or } from "drizzle-orm";
import { db } from "@/db";
import { userProjects } from "@/db/schema";
import type { UserProject } from "@/db/schema/user-projects";
import { getSelfImprovementTarget } from "@/db/queries/frontier";
import { fetchAttributesByEntityIds } from "@/db/queries/utils";
import { APP_URL } from "@/config/brand";
import { PROJECT_ATTR } from "@/config/project-attrs";
import { answer, projectHeadline } from "@/lib/project-display";
import { readAppsConf } from "@/lib/register/apps-conf";
import { buildFleetRegister, repoForProjectRecords } from "@/lib/register/build";
import { projectWhat, publicProfilePath } from "@/lib/register/map";
import { registerInput } from "@/lib/register/project-input";
import { githubRepoPath } from "@/lib/register/repo-records";
import { lokiProfileSide, type LokiProfileSource, type ProfileSide } from "./orangecat-profile";
import { githubRepoIsPublic } from "./orangecat-profile-read";

/** A person's project by the id of its row or of its entity: the page knows the second. */
export async function findOwnProject(userId: string, ref: string): Promise<UserProject | null> {
  const row = await db.query.userProjects.findFirst({
    where: and(
      eq(userProjects.userId, userId),
      or(eq(userProjects.id, ref), eq(userProjects.entityProjectId, ref)),
    ),
  });
  return row ?? null;
}

async function lokiProfileSourceFor(project: UserProject): Promise<LokiProfileSource> {
  const entityId = project.entityProjectId;
  const attrs: Record<string, string | undefined> = entityId
    ? ((await fetchAttributesByEntityIds([entityId])).get(entityId) ?? {})
    : {};

  const apps = readAppsConf();
  const input = [registerInput(project)];
  const rows = buildFleetRegister(input, apps, undefined, {
    audience: "operator",
    includeUnlinkedSites: false,
  });
  const row = rows.find((r) => r.loki?.id === project.id) ?? null;
  // The public register drops client work the client has not agreed to show:
  // a project with no row there has no public page on Loki to point at.
  const shownPublicly =
    project.listedPublicly &&
    buildFleetRegister(input, apps, undefined, { includeUnlinkedSites: false }).some(
      (r) => r.loki?.id === project.id,
    );

  // The register's own slug: the address the public map and /fleet/<slug> use.
  const slug = row?.slug ?? null;
  // The reviewed line is the studio's word about its OWN products. Another
  // account's project that happens to share a name must not inherit it.
  const studio = await getSelfImprovementTarget().catch(() => null);
  const reviewed = slug && studio?.userId === project.userId ? projectWhat(slug) : null;

  const repoPath = githubRepoPath(repoForProjectRecords(project, rows));
  const open = repoPath ? await githubRepoIsPublic(repoPath) : false;
  // GitHub could not be asked: the source is not known this time, and saying
  // nothing proposes nothing. Falling back to the Loki page here would ask the
  // owner to replace a true repository link because of one slow request.
  const sourceKnown = open !== null;

  return {
    line: reviewed ?? projectHeadline(project.description),
    problem: answer(attrs[PROJECT_ATTR.PROBLEM]),
    solution: answer(attrs[PROJECT_ATTR.SOLUTION]),
    mission: answer(attrs[PROJECT_ATTR.MISSION]),
    vision: answer(attrs[PROJECT_ATTR.VISION]),
    stage: answer(attrs[PROJECT_ATTR.STATUS]),
    liveUrl: row?.site?.url ?? project.liveUrl,
    repoUrl: repoPath && open ? `https://github.com/${repoPath}` : null,
    lokiUrl: sourceKnown && shownPublicly && slug ? `${APP_URL}${publicProfilePath(slug)}` : null,
  };
}

/** What Loki says of the project, in the fields of an OrangeCat page. */
export async function lokiProfileSideFor(project: UserProject): Promise<ProfileSide> {
  return lokiProfileSide(await lokiProfileSourceFor(project));
}
