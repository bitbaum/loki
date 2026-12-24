import { and, desc, eq, gt, gte, isNotNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { configuredOperatorUserId } from "@/lib/auth/operator";
import { orchestrationRuns } from "@/db/schema/orchestration-runs";
import { promptHistory } from "@/db/schema/prompt-history";
import { userProjects } from "@/db/schema/user-projects";
import { users } from "@/db/schema/users";
import { executionFailureLikes, isQueuedForLoki } from "@/lib/execution-status";

export type QueuedBuild = {
  projectId: string;
  projectName: string;
  requester: { id: string; username: string | null; name: string | null };
  prompt: string | null;
  runId: string;
  at: string;
};

/** A saved request does not expire after two weeks of nobody starting it. */
const WINDOW_DAYS = 45;
const QUEUED_LIKES = executionFailureLikes(["queued-for-loki", "cloud-builder-private"]);

/**
 * Projects with work saved for Loki to start (execution-status
 * "queued-for-loki") that nobody has started yet: the run ended with one of the
 * status's own wordings, and nothing else has run on the project since. Newest
 * attempt per project, with the prompt it saved.
 * No table of its own — the run IS the record.
 *
 * With `userId`, only that account's own: what its Home says is queued
 * (/api/me/queued-work). Without, every account's, for the owner's take-over
 * list.
 */
export async function listQueuedBuilds(opts: { userId?: string } = {}): Promise<QueuedBuild[]> {
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);
  const operatorId = configuredOperatorUserId();
  const rows = await db
    .select({
      runId: orchestrationRuns.id,
      projectId: orchestrationRuns.projectId,
      projectName: orchestrationRuns.projectKey,
      at: orchestrationRuns.startedAt,
      userId: users.id,
      username: users.username,
      name: users.name,
    })
    .from(orchestrationRuns)
    .innerJoin(users, eq(users.id, orchestrationRuns.userId))
    .innerJoin(
      userProjects,
      // Whoever owns it: a co-developer asks for work on a project that is not
      // theirs, and was told "saved" while this list left the request out.
      and(
        eq(userProjects.entityProjectId, orchestrationRuns.projectId),
        eq(userProjects.isActive, true),
      ),
    )
    .where(
      and(
        isNotNull(orchestrationRuns.projectId),
        opts.userId ? eq(orchestrationRuns.userId, opts.userId) : undefined,
        gte(orchestrationRuns.startedAt, since),
        eq(orchestrationRuns.state, "error"),
        // Not the operator's own runs: the take-over list is everyone else's.
        ...(operatorId ? [sql`${users.id} <> ${operatorId}`] : []),
        // Every wording the refusal has been stored under (the status model
        // owns the list): runs refused before the line changed are the same
        // queue state and were never offered here.
        or(...QUEUED_LIKES.map((like) => sql`${orchestrationRuns.payload}->>'error' LIKE ${like}`)),
      ),
    )
    .orderBy(desc(orchestrationRuns.startedAt))
    .limit(50);

  const seen = new Set<string>();
  const out: QueuedBuild[] = [];
  for (const r of rows) {
    if (!r.projectId || seen.has(r.projectId)) continue;
    seen.add(r.projectId);
    // Still waiting only while nothing has run for the project since: a later
    // run that was not itself queued means someone already started it.
    const later = await db
      .select({ error: sql<string | null>`${orchestrationRuns.payload}->>'error'` })
      .from(orchestrationRuns)
      .where(
        and(eq(orchestrationRuns.projectId, r.projectId), gt(orchestrationRuns.startedAt, r.at)),
      )
      .limit(20);
    if (later.some((l) => !isQueuedForLoki(l.error))) continue;
    const [p] = await db
      .select({ prompt: promptHistory.customPrompt })
      .from(promptHistory)
      .where(and(eq(promptHistory.userId, r.userId), eq(promptHistory.runId, r.runId)))
      .orderBy(desc(promptHistory.dispatchedAt))
      .limit(1);
    out.push({
      projectId: r.projectId,
      projectName: r.projectName,
      requester: { id: r.userId, username: r.username, name: r.name },
      prompt: p?.prompt?.trim() || null,
      runId: r.runId,
      at: r.at.toISOString(),
    });
  }
  return out;
}
