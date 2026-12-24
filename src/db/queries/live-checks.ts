import { and, desc, eq, gt, isNotNull, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { liveChecks, orchestrationRuns } from "@/db/schema";
import type { LiveCheck } from "@/lib/live-check/rules";

/** An item shows when it last worked, and how it looked the times before. */
const PICTURES_KEPT = 10;

/** A row without its pictures: they are read one at a time. */
const LIGHT = {
  id: liveChecks.id,
  item: liveChecks.item,
  ok: liveChecks.ok,
  seenBy: liveChecks.seenBy,
  notes: liveChecks.notes,
  commit: liveChecks.commit,
  phone: sql<boolean>`${liveChecks.phonePicture} is not null`,
  computer: sql<boolean>`${liveChecks.computerPicture} is not null`,
  createdAt: liveChecks.createdAt,
};
type Light = Omit<LiveCheck, "pictures" | "at"> & {
  phone: boolean;
  computer: boolean;
  createdAt: Date;
};
const toCheck = ({ phone, computer, createdAt, ...r }: Light): LiveCheck => ({
  ...r,
  pictures: [...(phone ? (["phone"] as const) : []), ...(computer ? (["computer"] as const) : [])],
  at: createdAt.toISOString(),
});

/** Every check of a plan's items, newest first. */
export async function listLiveChecks(projectId: string, slug: string): Promise<LiveCheck[]> {
  const rows = await db
    .select(LIGHT)
    .from(liveChecks)
    .where(and(eq(liveChecks.projectId, projectId), eq(liveChecks.slug, slug)))
    .orderBy(desc(liveChecks.createdAt))
    .limit(1000);
  return rows.map(toCheck);
}

export async function insertLiveCheck(
  row: Omit<typeof liveChecks.$inferInsert, "id" | "createdAt">,
): Promise<LiveCheck> {
  const [made] = await db.insert(liveChecks).values(row).returning(LIGHT);
  // The words of every check stay; pictures only of an item's newest few.
  const ofItem = and(
    eq(liveChecks.projectId, row.projectId),
    eq(liveChecks.slug, row.slug),
    eq(liveChecks.item, row.item),
  );
  const newest = db
    .select({ id: liveChecks.id })
    .from(liveChecks)
    .where(ofItem)
    .orderBy(desc(liveChecks.createdAt))
    .limit(PICTURES_KEPT);
  await db
    .update(liveChecks)
    .set({ phonePicture: null, computerPicture: null })
    .where(and(ofItem, notInArray(liveChecks.id, newest)));
  return toCheck(made!);
}

export async function liveCheckPicture(
  projectId: string,
  id: string,
  which: "phone" | "computer",
): Promise<string | null> {
  const [row] = await db
    .select({
      picture: which === "phone" ? liveChecks.phonePicture : liveChecks.computerPicture,
    })
    .from(liveChecks)
    .where(and(eq(liveChecks.id, id), eq(liveChecks.projectId, projectId)))
    .limit(1);
  return row?.picture ?? null;
}

/** The plans something was built for lately: whose items are looked at. */
export async function plansBuiltSince(
  since: Date,
): Promise<{ userId: string; projectKey: string; slug: string }[]> {
  const slug = sql<string>`${orchestrationRuns.payload}->'prdBuild'->>'slug'`;
  const rows = await db
    .selectDistinct({
      userId: orchestrationRuns.userId,
      projectKey: orchestrationRuns.projectKey,
      slug,
    })
    .from(orchestrationRuns)
    .where(
      and(
        gt(orchestrationRuns.startedAt, since),
        isNotNull(orchestrationRuns.projectKey),
        sql`${slug} is not null`,
      ),
    )
    .limit(50);
  return rows.flatMap((r) =>
    r.userId && r.projectKey ? [{ userId: r.userId, projectKey: r.projectKey, slug: r.slug }] : [],
  );
}
