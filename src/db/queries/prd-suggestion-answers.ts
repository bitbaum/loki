import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { prdSuggestionAnswers } from "@/db/schema";

type Where = { userId: string; repoPath: string; slug: string };

/** The suggestions this account has answered for one plan, by key. */
export async function answeredSuggestions(w: Where): Promise<Set<string>> {
  const rows = await db
    .select({ key: prdSuggestionAnswers.key })
    .from(prdSuggestionAnswers)
    .where(
      and(
        eq(prdSuggestionAnswers.userId, w.userId),
        eq(prdSuggestionAnswers.repoPath, w.repoPath),
        eq(prdSuggestionAnswers.slug, w.slug),
      ),
    );
  return new Set(rows.map((r) => r.key));
}

/** Which of these keys this account answered, on whichever plan. */
export async function answeredKeys(userId: string, keys: string[]): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const rows = await db
    .select({ key: prdSuggestionAnswers.key })
    .from(prdSuggestionAnswers)
    .where(and(eq(prdSuggestionAnswers.userId, userId), inArray(prdSuggestionAnswers.key, keys)));
  return new Set(rows.map((r) => r.key));
}

export async function answerSuggestion(
  w: Where & { key: string; answer: "accepted" | "not-this" },
): Promise<void> {
  const { userId, repoPath, slug, key } = prdSuggestionAnswers;
  await db
    .insert(prdSuggestionAnswers)
    .values(w)
    .onConflictDoUpdate({
      target: [userId, repoPath, slug, key],
      set: { answer: w.answer, createdAt: new Date() },
    });
}
