import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { prdItemRevisions, type PrdItemRevisionRow } from "@/db/schema";

type Where = { userId: string; repoPath: string; slug: string };

const scope = (w: Where) =>
  and(
    eq(prdItemRevisions.userId, w.userId),
    eq(prdItemRevisions.repoPath, w.repoPath),
    eq(prdItemRevisions.slug, w.slug),
  );

/** Every kept change to this PRD's items by this account, newest first. */
export async function listPrdItemRevisions(w: Where): Promise<PrdItemRevisionRow[]> {
  return db
    .select()
    .from(prdItemRevisions)
    .where(scope(w))
    .orderBy(desc(prdItemRevisions.createdAt))
    .limit(500);
}

export async function addPrdItemRevision(
  w: Where &
    Pick<PrdItemRevisionRow, "itemId" | "comment" | "title" | "body"> &
    Partial<Pick<PrdItemRevisionRow, "kind" | "place">>,
): Promise<void> {
  await db.insert(prdItemRevisions).values(w);
}

/** Forget an item's kept changes: the file has the item by now. */
export async function dropPrdItemRevisions(w: Where & { itemId: string }): Promise<void> {
  await db.delete(prdItemRevisions).where(and(scope(w), eq(prdItemRevisions.itemId, w.itemId)));
}

/** Undo: remove the newest change to one item. */
export async function undoPrdItemRevision(w: Where & { itemId: string }): Promise<boolean> {
  const [newest] = await db
    .select({ id: prdItemRevisions.id })
    .from(prdItemRevisions)
    .where(and(scope(w), eq(prdItemRevisions.itemId, w.itemId)))
    .orderBy(desc(prdItemRevisions.createdAt))
    .limit(1);
  if (!newest) return false;
  await db.delete(prdItemRevisions).where(eq(prdItemRevisions.id, newest.id));
  return true;
}
