import { getDefaultUser } from "@/db/queries/users";
import { refreshOrInsertActiveAlert } from "@/db/queries/alerts";
import { EXECUTION_STATUS } from "@/lib/execution-status";

/**
 * A new account's first build has no builder of its own (execution-access):
 * the person is told Loki will start it, so the operator must actually hear
 * about it. One alert at the top of the operator's list, pointing at the
 * project, whose People tab adds the person as co-developer. Never throws —
 * the person's own request is already saved either way.
 */
export async function tellOwnerQueuedForLoki(
  requesterId: string,
  projectId: string,
  projectName: string,
): Promise<void> {
  try {
    const operator = await getDefaultUser();
    if (!operator || operator.id === requesterId) return;
    await refreshOrInsertActiveAlert(
      {
        userId: operator.id,
        type: "queued_build",
        severity: "warning",
        title: `${projectName} is waiting for Loki to start it`,
        description: EXECUTION_STATUS["queued-for-loki"].ownerDetail,
        actionUrl: "/inbox/approvals#queued-builds",
        metadata: { projectId, requesterId },
      },
      { renew: () => true },
    );
  } catch (e) {
    console.error("[kickoff] queued-for-loki alert failed:", e instanceof Error ? e.message : e);
  }
}
