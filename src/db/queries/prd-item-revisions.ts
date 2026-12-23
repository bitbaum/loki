import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { db } from "@/db";
import { prdItemRevisions, type PrdItemRevisionRow } from "@/db/schema";
import { githubRepoPath } from "@/lib/register/repo-records";
import { ORDER_CHOICES, type OrderChoice } from "@/lib/prd/queue";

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

/** For loadPrdPage: this account's changes and choices, so every place that
 *  names the next item names the same one. */
export function keptChangesOf(userId: string, gitUrl: string | null | undefined) {
  const repoPath = gitUrl ? githubRepoPath(gitUrl) : null;
  return async (slug: string) => (repoPath ? listPrdItemRevisions({ userId, repoPath, slug }) : []);
}

export async function addPrdItemRevision(
  w: Where &
    Pick<PrdItemRevisionRow, "itemId" | "comment" | "title" | "body"> &
    Partial<Pick<PrdItemRevisionRow, "kind" | "place">>,
): Promise<void> {
  await db.insert(prdItemRevisions).values(w);
}

const ofItem = (w: Where & { itemId: string }) =>
  and(scope(w), eq(prdItemRevisions.itemId, w.itemId));

/** When an item is built, as the person chose; null leaves it to the order.
 *  One choice per item: a new one takes the place of the old. */
export async function choosePrdItemOrder(
  w: Where & { itemId: string; title: string; choice: OrderChoice | null },
): Promise<void> {
  const { choice, title, ...where } = w;
  await db.transaction(async (tx) => {
    await tx
      .delete(prdItemRevisions)
      .where(and(ofItem(w), inArray(prdItemRevisions.kind, [...ORDER_CHOICES])));
    if (choice)
      await tx
        .insert(prdItemRevisions)
        .values({ ...where, kind: choice, title, comment: choice, body: "" });
  });
}

/** Forget an item's kept changes: the file has the item by now. When it is
 *  to be built is still the person's choice. */
export async function dropPrdItemRevisions(w: Where & { itemId: string }): Promise<void> {
  await db
    .delete(prdItemRevisions)
    .where(and(ofItem(w), notInArray(prdItemRevisions.kind, [...ORDER_CHOICES])));
}

/** Undo: remove the newest change to one item (not when it is built). */
export async function undoPrdItemRevision(w: Where & { itemId: string }): Promise<boolean> {
  const [newest] = await db
    .select({ id: prdItemRevisions.id })
    .from(prdItemRevisions)
    .where(and(ofItem(w), notInArray(prdItemRevisions.kind, [...ORDER_CHOICES])))
    .orderBy(desc(prdItemRevisions.createdAt))
    .limit(1);
  if (!newest) return false;
  await db.delete(prdItemRevisions).where(eq(prdItemRevisions.id, newest.id));
  return true;
}
