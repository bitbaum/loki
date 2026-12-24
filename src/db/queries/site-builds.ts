/**
 * The record of each site build Loki writes (lib/sites/build-run.ts): what was
 * asked, the steps so far, and how it ended. The watch page reads it; the
 * limits in config/first-site.ts count from it.
 */
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  siteBuilds,
  sites,
  userProjects,
  type SiteBuild,
  type SiteBuildKind,
  type SiteBuildStep,
} from "@/db/schema";

export async function startSiteBuild(input: {
  siteId: string;
  userId: string;
  kind: SiteBuildKind;
  request: string;
}): Promise<SiteBuild> {
  const [row] = await db
    .insert(siteBuilds)
    .values({ ...input, status: "running", steps: [] })
    .returning();
  return row;
}

/** Replace the steps (the runner holds the whole list; one writer per build). */
export async function saveSiteBuildSteps(id: string, steps: SiteBuildStep[]): Promise<void> {
  await db.update(siteBuilds).set({ steps }).where(eq(siteBuilds.id, id));
}

export async function finishSiteBuild(
  id: string,
  outcome: { status: "done" } | { status: "failed"; error: string },
  steps: SiteBuildStep[],
): Promise<void> {
  await db
    .update(siteBuilds)
    .set({
      status: outcome.status,
      error: outcome.status === "failed" ? outcome.error : null,
      steps,
      finishedAt: new Date(),
    })
    .where(eq(siteBuilds.id, id));
}

export async function latestSiteBuild(siteId: string): Promise<SiteBuild | null> {
  const [row] = await db
    .select()
    .from(siteBuilds)
    .where(eq(siteBuilds.siteId, siteId))
    .orderBy(desc(siteBuilds.createdAt))
    .limit(1);
  return row ?? null;
}

/** Builds of one kind on one site (the changes-per-site limit). */
export async function countSiteBuilds(siteId: string, kind: SiteBuildKind): Promise<number> {
  const [row] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(siteBuilds)
    .where(and(eq(siteBuilds.siteId, siteId), eq(siteBuilds.kind, kind)));
  return row?.c ?? 0;
}

/** Builds since `since`: every account's (the daily ceiling), or one account's.
 *  Counted by who asked, so a site deleted afterwards still counts. */
export async function countSiteBuildsSince(since: Date, userId?: string): Promise<number> {
  const [row] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(siteBuilds)
    .where(
      and(
        gte(siteBuilds.createdAt, since),
        userId === undefined ? undefined : eq(siteBuilds.userId, userId),
      ),
    );
  return row?.c ?? 0;
}

/**
 * The sites Loki wrote for this account (a first build exists for them), newest
 * first, with their project: the sites-per-account limit and "open your site".
 */
export async function sitesLokiWroteFor(
  userId: string,
): Promise<Array<{ siteId: string; slug: string; projectId: string; createdAt: Date }>> {
  return db
    .selectDistinctOn([sites.id], {
      siteId: sites.id,
      slug: sites.slug,
      projectId: sites.projectId,
      createdAt: sites.createdAt,
    })
    .from(siteBuilds)
    .innerJoin(sites, eq(sites.id, siteBuilds.siteId))
    .innerJoin(userProjects, eq(userProjects.id, sites.projectId))
    .where(
      and(
        eq(siteBuilds.kind, "first"),
        eq(userProjects.userId, userId),
        sql`${sites.state} <> 'deleted'`,
      ),
    )
    .orderBy(sites.id, desc(sites.createdAt));
}

/** What the owner has asked of Loki for this site, oldest first: the facts a change may use. */
export async function siteBuildRequests(siteId: string): Promise<string[]> {
  const rows = await db
    .select({ request: siteBuilds.request })
    .from(siteBuilds)
    .where(eq(siteBuilds.siteId, siteId))
    .orderBy(siteBuilds.createdAt);
  return rows.map((r) => r.request);
}
