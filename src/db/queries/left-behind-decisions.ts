import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { leftBehindDecisions, type LeftBehindDecisionRow } from "@/db/schema";

type Where = { userId: string; repoPath: string };
type Thing = Where & { kind: string; ref: string; mark: string };

export async function listLeftBehindDecisions(w: Where): Promise<LeftBehindDecisionRow[]> {
  return db
    .select()
    .from(leftBehindDecisions)
    .where(
      and(eq(leftBehindDecisions.userId, w.userId), eq(leftBehindDecisions.repoPath, w.repoPath)),
    )
    .limit(1000);
}

const one = (t: Thing) =>
  and(
    eq(leftBehindDecisions.userId, t.userId),
    eq(leftBehindDecisions.repoPath, t.repoPath),
    eq(leftBehindDecisions.kind, t.kind),
    eq(leftBehindDecisions.ref, t.ref),
    eq(leftBehindDecisions.mark, t.mark),
  );

/** Park or drop: the newest decision about a thing in this state replaces the old one. */
export async function decideLeftBehind(
  t: Thing & { decision: "parked" | "dropped"; reason: string | null },
): Promise<void> {
  await db
    .insert(leftBehindDecisions)
    .values(t)
    .onConflictDoUpdate({
      target: [
        leftBehindDecisions.userId,
        leftBehindDecisions.repoPath,
        leftBehindDecisions.kind,
        leftBehindDecisions.ref,
        leftBehindDecisions.mark,
      ],
      set: { decision: t.decision, reason: t.reason, createdAt: new Date() },
    });
}

/** Bring it back: the thing is on the open list again. */
export async function reopenLeftBehind(t: Thing): Promise<void> {
  await db.delete(leftBehindDecisions).where(one(t));
}
