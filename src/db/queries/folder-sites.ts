/**
 * What is recorded about a folder site (lib/previews/standing.ts), kept on
 * the project's own row: entities.metadata.folderSite. Written by the server
 * only, one key at a time inside the database, so two things happening at once
 * (they open it while the owner closes it) never undo each other.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { entities, siteFeedback } from "@/db/schema";
import { SPAM_PREFIX } from "@/lib/feedback/spam-guard";
import { readFolderSiteFacts, type FolderSiteFacts } from "@/lib/previews/standing";

const merged = (patch: Partial<FolderSiteFacts>) => sql`
  coalesce(${entities.metadata}, '{}'::jsonb) || jsonb_build_object(
    'folderSite',
    coalesce(${entities.metadata}->'folderSite', '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb
  )`;

export async function getFolderSiteFacts(entityId: string): Promise<FolderSiteFacts> {
  const [row] = await db
    .select({ metadata: entities.metadata })
    .from(entities)
    .where(eq(entities.id, entityId))
    .limit(1);
  return readFolderSiteFacts(row?.metadata);
}

/** Change what is recorded; a key set to null is forgotten. */
export async function recordFolderSite(
  userId: string,
  entityId: string,
  patch: Partial<FolderSiteFacts>,
): Promise<void> {
  await db
    .update(entities)
    .set({ metadata: merged(patch), updatedAt: new Date() })
    .where(and(eq(entities.id, entityId), eq(entities.userId, userId)));
}

/** Something that happens once and keeps its first time: sent, opened. */
export async function markFolderSiteOnce(
  entityId: string,
  fact: "sentAt" | "openedAt",
  at = new Date(),
): Promise<void> {
  await db
    .update(entities)
    .set({ metadata: merged({ [fact]: at.toISOString() }) })
    .where(
      and(
        eq(entities.id, entityId),
        sql`${entities.metadata}->'folderSite'->>${fact}::text is null`,
      ),
    );
}

/** Notes people other than the owner left, open or done, per project. */
export async function countFolderSiteNotes(
  ownerId: string,
  entityIds: readonly string[],
): Promise<Record<string, number>> {
  if (entityIds.length === 0) return {};
  const rows = await db
    .select({ id: siteFeedback.projectId, n: sql<number>`count(*)::int` })
    .from(siteFeedback)
    .where(
      and(
        inArray(siteFeedback.projectId, [...entityIds]),
        sql`(${siteFeedback.source} is null or ${siteFeedback.source} in ('visitor','client','member'))`,
        sql`${siteFeedback.reporterUserId} is distinct from ${ownerId}`,
        // A bot's note is stored too, archived with its reason; it is nobody's opinion.
        sql`coalesce(${siteFeedback.archiveReason}, '') not like ${`${SPAM_PREFIX}%`}`,
      ),
    )
    .groupBy(siteFeedback.projectId);
  return Object.fromEntries(rows.flatMap((r) => (r.id ? [[r.id, r.n]] : [])));
}

/** The project whose folder site is on this domain (its www. included). */
export async function folderSiteOnDomain(host: string): Promise<string | null> {
  const apex = host.replace(/^www\./, "");
  const [row] = await db
    .select({ id: entities.id })
    .from(entities)
    .where(
      sql`${entities.metadata}->'folderSite'->>'domain' in (${host}::text, ${apex}::text, ${`www.${apex}`}::text)`,
    )
    .limit(1);
  return row?.id ?? null;
}
