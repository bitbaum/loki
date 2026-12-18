import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { walkthroughRevisions, type WalkthroughRevisionRow } from "@/db/schema";

type Where = { userId: string; repoPath: string; slug: string };

const scope = (w: Where) =>
  and(
    eq(walkthroughRevisions.userId, w.userId),
    eq(walkthroughRevisions.repoPath, w.repoPath),
    eq(walkthroughRevisions.slug, w.slug),
  );

/** Every kept change to this walkthrough by this account, newest first. */
export async function listWalkthroughRevisions(w: Where): Promise<WalkthroughRevisionRow[]> {
  return db
    .select()
    .from(walkthroughRevisions)
    .where(scope(w))
    .orderBy(desc(walkthroughRevisions.createdAt))
    .limit(500);
}

export async function addWalkthroughRevision(
  w: Where & { pathId: string; comment: string; path: unknown },
): Promise<WalkthroughRevisionRow> {
  const [row] = await db.insert(walkthroughRevisions).values(w).returning();
  return row!;
}

/** Undo: remove the newest change to one path. Answers whether there was one. */
export async function undoWalkthroughRevision(w: Where & { pathId: string }): Promise<boolean> {
  const [newest] = await db
    .select({ id: walkthroughRevisions.id })
    .from(walkthroughRevisions)
    .where(and(scope(w), eq(walkthroughRevisions.pathId, w.pathId)))
    .orderBy(desc(walkthroughRevisions.createdAt))
    .limit(1);
  if (!newest) return false;
  await db.delete(walkthroughRevisions).where(eq(walkthroughRevisions.id, newest.id));
  return true;
}

/** Every kept change by this account in a repository, across its PRDs, newest first. */
export async function listRepoWalkthroughRevisions(w: {
  userId: string;
  repoPath: string;
}): Promise<WalkthroughRevisionRow[]> {
  return db
    .select()
    .from(walkthroughRevisions)
    .where(
      and(eq(walkthroughRevisions.userId, w.userId), eq(walkthroughRevisions.repoPath, w.repoPath)),
    )
    .orderBy(desc(walkthroughRevisions.createdAt))
    .limit(500);
}

/** A plan drawn again is a new plan: the changes kept over the old one go with it. */
export async function clearWalkthroughRevisions(w: Where): Promise<void> {
  await db.delete(walkthroughRevisions).where(scope(w));
}
