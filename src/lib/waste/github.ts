/** GitHub's list of runs as the waste rules read it (model.ts). Pure. */
import type { CheckRun } from "./model";

const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const whole = (v: unknown): number | null => (Number.isSafeInteger(v) ? (v as number) : null);

export function toCheckRuns(body: unknown): CheckRun[] {
  const list = (body as { workflow_runs?: unknown } | null)?.workflow_runs;
  if (!Array.isArray(list)) return [];
  return (list as Array<Record<string, unknown>>).flatMap((r) => {
    const id = whole(r.id);
    const workflowId = whole(r.workflow_id);
    const createdAt = text(r.created_at);
    if (id === null || workflowId === null || !createdAt) return [];
    const commit = (r.head_commit ?? {}) as { tree_id?: unknown; message?: unknown };
    const workflow = text(r.name) ?? "Check";
    return [
      {
        id,
        workflowId,
        workflow,
        event: text(r.event) ?? "",
        status: text(r.status) ?? "",
        conclusion: text(r.conclusion),
        branch: text(r.head_branch),
        headRepo: whole((r.head_repository as { id?: unknown } | null)?.id),
        tree: text(commit.tree_id),
        createdAt,
        startedAt: text(r.run_started_at) ?? createdAt,
        endedAt: r.status === "completed" ? text(r.updated_at) : null,
        title: text(r.display_title) ?? text(commit.message)?.split("\n")[0] ?? workflow,
        onPull: Array.isArray(r.pull_requests) && r.pull_requests.length > 0,
      },
    ];
  });
}
