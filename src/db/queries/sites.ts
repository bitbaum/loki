/**
 * Creating a data site: one transaction, two rows, nothing served yet.
 *
 * The site and its version 1 are written together so no reader can ever see
 * a site with nothing to render. Both checks run first, outside the
 * transaction: the address against the register (lib/sites/address.ts) and
 * the content against sitekit (lib/sites/version.ts). A refusal says which
 * field was wrong; it is never "repaired" into something else.
 */
import type { SiteSpec } from "@bitbaum/sitekit";
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  siteDomains,
  sites,
  siteVersions,
  userProjects,
  type Site,
  type SiteState,
  type SiteVersion,
} from "@/db/schema";
import { isUniqueViolation } from "@/lib/api/route-helpers";
import { readAppsConf, type HostedApp } from "@/lib/register/apps-conf";
import { sitesBaseDomain } from "@/lib/site-cd";
import { checkSiteSlug } from "@/lib/sites/address";
import { publicSiteUrl } from "@/lib/sites/served";
import { isUnwritten } from "@/lib/sites/skeleton";
import {
  SITEKIT_VERSION,
  checkSiteSpec,
  checkSiteTheme,
  type SpecIssue,
} from "@/lib/sites/version";
import type { DataSiteSummary } from "@/lib/sites/summary";

export type { DataSiteSummary };

export type CreateSiteInput = {
  slug: string;
  projectId: string;
  spec: unknown;
  /** The person creating it; null when an agent run does (then pass runId). */
  createdBy: string | null;
  runId?: string | null;
  note?: string;
};

export type CreateSiteResult =
  | { ok: true; site: Site; version: SiteVersion }
  | { ok: false; reason: "slug"; message: string }
  | { ok: false; reason: "taken"; message: string }
  | { ok: false; reason: "spec"; issues: SpecIssue[] };

export async function createSite(
  input: CreateSiteInput,
  opts: { apps?: readonly HostedApp[]; base?: string; singleSiteForProject?: boolean } = {},
): Promise<CreateSiteResult> {
  const slug = checkSiteSlug(
    input.slug,
    opts.apps ?? readAppsConf(),
    opts.base ?? sitesBaseDomain(),
  );
  if (!slug.ok) return { ok: false, reason: "slug", message: slug.reason };

  const spec = checkSiteSpec(input.spec);
  if (!spec.ok) return { ok: false, reason: "spec", issues: spec.issues };

  try {
    return await db.transaction(async (tx) => {
      if (opts.singleSiteForProject) {
        await tx
          .select({ id: userProjects.id })
          .from(userProjects)
          .where(eq(userProjects.id, input.projectId))
          .for("update");
        const [existing] = await tx
          .select({ id: sites.id })
          .from(sites)
          .where(eq(sites.projectId, input.projectId))
          .limit(1);
        if (existing)
          return {
            ok: false as const,
            reason: "taken" as const,
            message: "This project already has a website.",
          };
      }
      const [site] = await tx
        .insert(sites)
        .values({ slug: slug.slug, projectId: input.projectId })
        .returning();
      const [version] = await tx
        .insert(siteVersions)
        .values({
          siteId: site.id,
          n: 1,
          spec: spec.spec,
          sitekitVersion: SITEKIT_VERSION,
          note: input.note ?? "First version",
          createdBy: input.createdBy,
          runId: input.runId ?? null,
        })
        .returning();
      const [withPreview] = await tx
        .update(sites)
        .set({ previewVersionId: version.id, updatedAt: new Date() })
        .where(eq(sites.id, site.id))
        .returning();
      return { ok: true as const, site: withPreview, version };
    });
  } catch (e) {
    if (isUniqueViolation(e)) {
      return {
        ok: false,
        reason: "taken",
        message: `"${slug.slug}" already belongs to another site`,
      };
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// After creation: versions, publish, undo, state. ADR-0001 D2 and D5.
//
// Every change to what a site shows is a NEW version or a moved pointer.
// Nothing here updates or deletes a version row.
// ---------------------------------------------------------------------------

/** The site and the user it belongs to, or null. Authorization is the caller's. */
export async function getSiteWithOwner(
  siteId: string,
): Promise<{ site: Site; ownerId: string } | null> {
  const [row] = await db
    .select({ site: sites, ownerId: userProjects.userId })
    .from(sites)
    .innerJoin(userProjects, eq(userProjects.id, sites.projectId))
    .where(eq(sites.id, siteId))
    .limit(1);
  return row ?? null;
}

/** The data site a project owns, if it has one. */
export async function getSiteForProject(projectId: string): Promise<Site | null> {
  const [row] = await db.select().from(sites).where(eq(sites.projectId, projectId)).limit(1);
  return row ?? null;
}

/**
 * One version WITH its body (spec, theme, settings): by number, by id, or the
 * site's current preview when neither is given. What a renderer and a change
 * build read.
 */
export async function getSiteVersionBody(
  siteId: string,
  which: { n?: number; id?: string | null } = {},
): Promise<SiteVersion | null> {
  if (which.n === undefined && !which.id) {
    const [row] = await db
      .select({ v: siteVersions })
      .from(siteVersions)
      .innerJoin(sites, eq(sites.previewVersionId, siteVersions.id))
      .where(eq(sites.id, siteId))
      .limit(1);
    return row?.v ?? null;
  }
  const [row] = await db
    .select()
    .from(siteVersions)
    .where(
      which.n !== undefined
        ? and(eq(siteVersions.siteId, siteId), eq(siteVersions.n, which.n))
        : and(eq(siteVersions.siteId, siteId), eq(siteVersions.id, which.id!)),
    )
    .limit(1);
  return row ?? null;
}

/** A site by its address label, or null. */
export async function getSiteBySlug(slug: string): Promise<Site | null> {
  const [row] = await db.select().from(sites).where(eq(sites.slug, slug)).limit(1);
  return row ?? null;
}

/** Every version, newest first, without the (large) spec bodies. */
export async function listSiteVersions(siteId: string) {
  return db
    .select({
      id: siteVersions.id,
      n: siteVersions.n,
      note: siteVersions.note,
      sitekitVersion: siteVersions.sitekitVersion,
      createdBy: siteVersions.createdBy,
      runId: siteVersions.runId,
      createdAt: siteVersions.createdAt,
    })
    .from(siteVersions)
    .where(eq(siteVersions.siteId, siteId))
    .orderBy(desc(siteVersions.n));
}

export type AddVersionResult =
  | { ok: true; version: SiteVersion }
  | { ok: false; reason: "spec"; issues: SpecIssue[] }
  | { ok: false; reason: "gone" };

/**
 * A new working version: validated, numbered n+1, and made the preview. The
 * published version does not move — that is Publish, a separate decision.
 */
export async function addSiteVersion(input: {
  siteId: string;
  /** The words. Left out: the current preview's words carry over (a look-only edit). */
  spec?: unknown;
  /** The look. Left out: carried over. `null`: back to sitekit's default look. */
  theme?: unknown;
  /** Settings to merge over the carried ones (e.g. the site's language). */
  settings?: Record<string, unknown>;
  createdBy: string | null;
  runId?: string | null;
  note?: string;
}): Promise<AddVersionResult> {
  if (input.spec === undefined && input.theme === undefined) {
    return {
      ok: false,
      reason: "spec",
      issues: [
        { path: "", message: "a new version changes the words (spec), the look (theme), or both" },
      ],
    };
  }
  const specCheck = input.spec === undefined ? null : checkSiteSpec(input.spec);
  if (specCheck && !specCheck.ok) return { ok: false, reason: "spec", issues: specCheck.issues };
  const themeCheck = input.theme == null ? null : checkSiteTheme(input.theme);
  if (themeCheck && !themeCheck.ok) {
    return { ok: false, reason: "spec", issues: themeCheck.issues };
  }
  const newSpec = specCheck?.ok ? specCheck.spec : null;
  const newTheme = themeCheck?.ok ? themeCheck.theme : null;
  return db.transaction(async (tx) => {
    // Lock the site row so two concurrent edits cannot both take n+1.
    const [site] = await tx
      .select({ id: sites.id, state: sites.state })
      .from(sites)
      .where(eq(sites.id, input.siteId))
      .for("update");
    if (!site || site.state === "deleted") return { ok: false as const, reason: "gone" as const };
    const [{ max }] = await tx
      .select({ max: sql<number>`coalesce(max(${siteVersions.n}), 0)::int` })
      .from(siteVersions)
      .where(eq(siteVersions.siteId, input.siteId));
    // Whatever this edit does not name carries over from the current preview:
    // an edit to the words does not reset the look, and a new look keeps the words.
    const [prev] = await tx
      .select({
        spec: siteVersions.spec,
        theme: siteVersions.theme,
        settings: siteVersions.settings,
      })
      .from(siteVersions)
      .innerJoin(sites, eq(sites.previewVersionId, siteVersions.id))
      .where(eq(sites.id, input.siteId))
      .limit(1);
    // A look-only edit needs words to keep; a site always has a preview, but
    // refuse rather than write a version with no spec.
    if (!newSpec && !prev) return { ok: false as const, reason: "gone" as const };
    const [version] = await tx
      .insert(siteVersions)
      .values({
        siteId: input.siteId,
        n: max + 1,
        spec: newSpec ?? prev.spec,
        theme: input.theme === undefined ? (prev?.theme ?? null) : newTheme,
        settings: {
          ...((prev?.settings as Record<string, unknown> | undefined) ?? {}),
          ...(input.settings ?? {}),
        },
        sitekitVersion: SITEKIT_VERSION,
        note: input.note ?? null,
        createdBy: input.createdBy,
        runId: input.runId ?? null,
      })
      .returning();
    await tx
      .update(sites)
      .set({ previewVersionId: version.id, updatedAt: new Date() })
      .where(eq(sites.id, input.siteId));
    return { ok: true as const, version };
  });
}

export type PublishResult =
  | { ok: true; site: Site; version: { id: string; n: number } }
  | { ok: false; reason: "gone" | "no-such-version" };

/**
 * Publish = point the public at a version. With no `n`, the current preview;
 * with an earlier `n`, that is Undo. One UPDATE, nothing rebuilt.
 */
export async function publishSiteVersion(siteId: string, n?: number): Promise<PublishResult> {
  return db.transaction(async (tx) => {
    const [site] = await tx.select().from(sites).where(eq(sites.id, siteId)).for("update");
    if (!site || site.state === "deleted") return { ok: false as const, reason: "gone" as const };
    const [version] = await tx
      .select({ id: siteVersions.id, n: siteVersions.n })
      .from(siteVersions)
      .where(
        n === undefined
          ? eq(siteVersions.id, site.previewVersionId ?? "00000000-0000-0000-0000-000000000000")
          : and(eq(siteVersions.siteId, siteId), eq(siteVersions.n, n)),
      )
      .limit(1);
    if (!version) return { ok: false as const, reason: "no-such-version" as const };
    const [updated] = await tx
      .update(sites)
      .set({ publishedVersionId: version.id, state: "published", updatedAt: new Date() })
      .where(eq(sites.id, siteId))
      .returning();
    // The first publish gives the project its address, so the rest of the
    // project page (status, links) knows where the site is. Never overwrites
    // an address that is already set (an own domain, say).
    await tx
      .update(userProjects)
      .set({ liveUrl: publicSiteUrl(updated.slug) })
      .where(and(eq(userProjects.id, updated.projectId), isNull(userProjects.liveUrl)));
    return { ok: true as const, site: updated, version };
  });
}

/**
 * Take a published site off the public internet, put it back, or delete it.
 * `published` needs something published; the database refuses otherwise.
 */
export async function setSiteState(siteId: string, state: SiteState): Promise<Site | null> {
  const [row] = await db
    .update(sites)
    .set({ state, updatedAt: new Date() })
    .where(eq(sites.id, siteId))
    .returning();
  return row ?? null;
}

/** Sites created for this user's projects since `since` — the daily ceiling. */
export async function countSitesCreatedSince(userId: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(sites)
    .innerJoin(userProjects, eq(userProjects.id, sites.projectId))
    .where(and(eq(userProjects.userId, userId), gte(sites.createdAt, since)));
  return row?.c ?? 0;
}

// ---------------------------------------------------------------------------
// Own domains (ADR-0001 D3). A row here is what lets Caddy's ask issue a
// certificate for the host and the engine serve it, so it is written only
// after DNS was seen pointing at the box.
// ---------------------------------------------------------------------------

export async function listSiteDomains(siteId: string) {
  return db
    .select({ host: siteDomains.host, verifiedAt: siteDomains.verifiedAt })
    .from(siteDomains)
    .where(eq(siteDomains.siteId, siteId))
    .orderBy(siteDomains.host);
}

/** Who holds this host already: another site, or nobody. */
export async function siteDomainOwner(host: string): Promise<string | null> {
  const [row] = await db
    .select({ siteId: siteDomains.siteId })
    .from(siteDomains)
    .where(eq(siteDomains.host, host))
    .limit(1);
  return row?.siteId ?? null;
}

/** Record a host as verified for this site (re-verifying refreshes the time). */
export async function verifySiteDomain(siteId: string, host: string): Promise<void> {
  await db
    .insert(siteDomains)
    .values({ host, siteId, verifiedAt: new Date() })
    .onConflictDoUpdate({
      target: siteDomains.host,
      set: { verifiedAt: new Date() },
      where: eq(siteDomains.siteId, siteId),
    });
}

export async function removeSiteDomain(siteId: string, host: string): Promise<boolean> {
  const rows = await db
    .delete(siteDomains)
    .where(and(eq(siteDomains.siteId, siteId), eq(siteDomains.host, host)))
    .returning({ host: siteDomains.host });
  return rows.length > 0;
}

export async function getDataSiteSummary(projectId: string): Promise<DataSiteSummary | null> {
  const site = await getSiteForProject(projectId);
  if (!site) return null;
  const [versions, latest] = await Promise.all([
    listSiteVersions(site.id),
    getSiteVersionBody(site.id),
  ]);
  const nOf = (id: string | null) => versions.find((v) => v.id === id)?.n ?? null;
  return {
    id: site.id,
    slug: site.slug,
    state: site.state,
    publishedN: nOf(site.publishedVersionId),
    previewN: nOf(site.previewVersionId),
    unwritten: latest ? isUnwritten(latest.spec as SiteSpec) : false,
    versions: versions.map((v) => ({
      n: v.n,
      note: v.note,
      createdAt: v.createdAt.toISOString(),
    })),
  };
}
