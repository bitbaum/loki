import { getDefaultUser } from "@/db/queries/users";
import { refreshOrInsertActiveAlert } from "@/db/queries/alerts";
import { EXECUTION_STATUS } from "@/lib/execution-status";

export function queuedBuildTitle(names: readonly string[]): string {
  return names.length === 1
    ? `${names[0]} is waiting for Loki to start it`
    : `${names.join(", ")} are waiting for Loki to start them`;
}

/**
 * An account with no builder of its own asked for work (execution-access):
 * the person is told somebody at Loki starts it, so the operator must actually
 * hear about it, whether it came from a first build, the chat, MCP or another
 * app. One alert at the top of the operator's list. A request that names
 * several projects is one call: the alert keeps one wording, so a call per
 * project would leave only the last name on it. Never throws: the person's
 * own request is already saved either way.
 */
export async function tellOwnerQueuedForLoki(
  requesterId: string,
  projects: readonly { id: string | null; name: string }[],
): Promise<void> {
  if (projects.length === 0) return;
  try {
    const operator = await getDefaultUser();
    if (!operator || operator.id === requesterId) return;
    await refreshOrInsertActiveAlert(
      {
        userId: operator.id,
        type: "queued_build",
        severity: "warning",
        title: queuedBuildTitle(projects.map((p) => p.name)),
        description: EXECUTION_STATUS["queued-for-loki"].ownerDetail,
        actionUrl: "/inbox/approvals#queued-builds",
        metadata: { projectId: projects[0].id, requesterId },
      },
      { renew: () => true },
    );
  } catch (e) {
    console.error("[kickoff] queued-for-loki alert failed:", e instanceof Error ? e.message : e);
  }
}
