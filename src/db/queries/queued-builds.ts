import { and, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { orchestrationRuns } from "@/db/schema/orchestration-runs";
import { promptHistory } from "@/db/schema/prompt-history";
import { userProjects } from "@/db/schema/user-projects";
import { users } from "@/db/schema/users";
import { EXECUTION_STATUS } from "@/lib/execution-status";

export type QueuedBuild = {
  projectId: string;
  projectName: string;
  requester: { id: string; username: string | null; name: string | null };
  prompt: string | null;
  runId: string;
  at: string;
};

const WINDOW_DAYS = 14;

/**
 * Projects whose owner's first build was saved for Loki to start
 * (execution-status "queued-for-loki") and that no one has taken over yet: the
 * run ended with the status's own line, and the project still belongs to the
 * account that asked. Newest attempt per project, with the prompt it saved.
 * No table of its own — the run IS the record.
 */
export async function listQueuedBuilds(): Promise<QueuedBuild[]> {
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);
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
      and(
        eq(userProjects.entityProjectId, orchestrationRuns.projectId),
        eq(userProjects.userId, orchestrationRuns.userId),
        eq(userProjects.isActive, true),
      ),
    )
    .where(
      and(
        isNotNull(orchestrationRuns.projectId),
        gte(orchestrationRuns.startedAt, since),
        eq(orchestrationRuns.state, "error"),
        sql`${users.isDefault} IS NOT TRUE`,
        sql`${orchestrationRuns.payload}->>'error' LIKE ${`%${EXECUTION_STATUS["queued-for-loki"].line}%`}`,
      ),
    )
    .orderBy(desc(orchestrationRuns.startedAt))
    .limit(50);

  const seen = new Set<string>();
  const out: QueuedBuild[] = [];
  for (const r of rows) {
    if (!r.projectId || seen.has(r.projectId)) continue;
    seen.add(r.projectId);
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
