import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/db";
import { orchestrationRuns } from "@/db/schema/orchestration-runs";
import { attributes } from "@/db/schema/attributes";
import { PUBLIC_IDENTITY_ATTRS } from "@/config/project-attrs";
import { getPubliclyListedProjects, getUserProjects } from "@/db/queries/user-projects";
import { getSelfImprovementTarget } from "@/db/queries/frontier";
import { readAppsConf } from "@/lib/register/apps-conf";
import { registerInput } from "@/lib/register/project-input";
import {
  buildFleetRegister,
  type RegisterAudience,
  canonicalSlug,
  repoFromGitUrl,
  repoForProjectRecords,
} from "@/lib/register/build";
import { solonClaims } from "@/lib/register/solon";
import { keepVerifiedOrangecatLinks } from "@/lib/register/orangecat";
import { loadRepoRecords } from "@/lib/register/repo-records";
import { publicFleetMap } from "@/lib/register/public-map";
import { ORCH_STATE } from "@/lib/orchestration/contract";
import {
  buildFleetMap,
  type FleetMap,
  type MapActivity,
  type MapProfile,
} from "@/lib/register/map";

/**
 * The I/O half of the fleet map: the register join for the studio owner, the
 * profile columns only Loki holds (stack, dev log), and per-project activity
 * (open runs, last finished run). Shared by the API route and the nightly
 * knowledge reindex so the page and the assistant read the same map.
 */
export async function loadFleetMap(
  /**
   * "public" (default): only projects their owner listed, client work only
   * with the client's consent, and only the fields publicFleetMap names.
   * Every public caller (the map API that bitbaum copies, /fleet/[slug], the
   * public chat) takes the default; only the operator's own tools pass
   * "operator".
   */
  audience: RegisterAudience = "public",
): Promise<FleetMap | null> {
  const owner = await getSelfImprovementTarget();
  if (!owner) return null;
  const forPublic = audience !== "operator";
  const [owned, listed, solon] = await Promise.all([
    getUserProjects(owner.userId),
    forPublic ? getPubliclyListedProjects() : null,
    solonClaims(),
  ]);
  // The same consent /fleet reads. Anything not listed is gone before a row,
  // a count or a repository read is made of it.
  const listedIds = listed && new Set(listed.map((p) => p.id));
  const projects = listedIds ? owned.filter((p) => listedIds.has(p.id)) : owned;
  const rows = buildFleetRegister(projects.map(registerInput), readAppsConf(), solon.claims, {
    audience,
    // A hosted site with no project has nobody's yes: the operator's to-do list.
    includeUnlinkedSites: !forPublic,
  });
  // The map is published for other sites to copy: only links seen to exist.
  await keepVerifiedOrangecatLinks(rows);

  // The identity half of the profile lives on the ENTITY, not on user_projects:
  // the four public attributes in `attributes`, joined by entity_project_id and
  // read in one query rather than one per project.
  const entityIds = projects
    .map((p) => p.entityProjectId)
    .filter((id): id is string => typeof id === "string");

  const identityRows = entityIds.length
    ? await db
        .select({ entityId: attributes.entityId, key: attributes.key, value: attributes.value })
        .from(attributes)
        .where(
          and(
            inArray(attributes.entityId, entityIds),
            // The allowlist is applied in the QUERY, so a key outside it is
            // never even read into a process that serves the public internet.
            inArray(attributes.key, [...PUBLIC_IDENTITY_ATTRS]),
          ),
        )
    : [];

  const identityByEntity = new Map<string, Record<string, string>>();
  for (const r of identityRows) {
    if (!r.entityId) continue;
    const bag = identityByEntity.get(r.entityId) ?? {};
    bag[r.key] = r.value;
    identityByEntity.set(r.entityId, bag);
  }

  // ROADMAP.md / CHANGELOG.md from each public repository, fetched in
  // parallel and cached ten minutes in-process (repo-records.ts). A repo
  // without them, or a private one, simply contributes nothing.
  const repoRecords = await Promise.all(
    projects.map((p) => loadRepoRecords(repoForProjectRecords(p, rows))),
  );

  const profiles = new Map<string, MapProfile>();
  const keyToSlug = new Map<string, string>();
  projects.forEach((p, i) => {
    const slug = canonicalSlug(p.slug || repoFromGitUrl(p.gitUrl) || p.name);
    const eid = p.entityProjectId;
    profiles.set(slug, {
      stack: p.stack,
      devLog: p.devLog,
      identity: eid ? (identityByEntity.get(eid) ?? null) : null,
      repo: repoRecords[i],
    });
    keyToSlug.set(p.name, slug);
    keyToSlug.set(slug, slug);
  });

  const keys = [...keyToSlug.keys()];
  const activity = new Map<string, MapActivity>();
  if (keys.length) {
    const [open, finished] = await Promise.all([
      db
        .select({ projectKey: orchestrationRuns.projectKey })
        .from(orchestrationRuns)
        .where(
          and(
            eq(orchestrationRuns.userId, owner.userId),
            inArray(orchestrationRuns.projectKey, keys),
            inArray(orchestrationRuns.state, [ORCH_STATE.WAITING, ORCH_STATE.RUNNING]),
            isNull(orchestrationRuns.finishedAt),
          ),
        ),
      db
        .selectDistinctOn([orchestrationRuns.projectKey], {
          projectKey: orchestrationRuns.projectKey,
          outcome: orchestrationRuns.outcome,
          finishedAt: orchestrationRuns.finishedAt,
        })
        .from(orchestrationRuns)
        .where(
          and(
            eq(orchestrationRuns.userId, owner.userId),
            inArray(orchestrationRuns.projectKey, keys),
            isNotNull(orchestrationRuns.outcome),
            isNotNull(orchestrationRuns.finishedAt),
          ),
        )
        .orderBy(orchestrationRuns.projectKey, desc(orchestrationRuns.finishedAt)),
    ]);
    for (const r of open) {
      const slug = keyToSlug.get(r.projectKey);
      if (!slug) continue;
      const a = activity.get(slug) ?? { openRuns: 0, lastRun: null };
      a.openRuns += 1;
      activity.set(slug, a);
    }
    for (const r of finished) {
      const slug = keyToSlug.get(r.projectKey);
      if (!slug || !r.outcome || !r.finishedAt) continue;
      const a = activity.get(slug) ?? { openRuns: 0, lastRun: null };
      if (!a.lastRun || a.lastRun.at < r.finishedAt)
        a.lastRun = { outcome: r.outcome, at: r.finishedAt };
      activity.set(slug, a);
    }
  }

  const map = buildFleetMap(rows, profiles, activity);
  return forPublic ? publicFleetMap(map) : map;
}

/**
 * The map for one signed-in person: the studio's owner gets their own, with
 * unlisted projects and notes; anyone else gets the public one. For places
 * that already answer from that person's private records, such as Loki's chat,
 * which with the public map did not know Tlonix or Skif (2026-12-26).
 */
export async function loadFleetMapFor(userId: string): Promise<FleetMap | null> {
  const owner = await getSelfImprovementTarget();
  return loadFleetMap(owner && owner.userId === userId ? "operator" : "public");
}

/**
 * The slugs a public per-project page may render.
 *
 * The map is built from OWNERSHIP — every project the studio owner has, which
 * is what the assistant and the register need. A public page may not read it
 * that way: /fleet asks `getPubliclyListedProjects` for a stored decision
 * (scripts/test/public-catalogue-consent.ts holds that line), while
 * /fleet/[slug] resolved any slug in the map. Today those agree by accident —
 * all 36 of the owner's projects are listed — so the day one is un-listed it
 * would vanish from the catalogue and keep its profile page. Consent is asked
 * here so both halves of the same surface answer to the same decision.
 */
export async function publiclyListedSlugs(): Promise<Set<string>> {
  const rows = await getPubliclyListedProjects();
  const slugs = rows
    .map((p) => canonicalSlug(p.slug || repoFromGitUrl(p.gitUrl) || p.name))
    .filter((s) => s.length > 0);
  return new Set(slugs);
}
