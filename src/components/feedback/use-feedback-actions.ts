"use client";

import { useState } from "react";
import { patchJson, postJson, throwApiError } from "@/lib/api/fetch";
import { refreshInbox } from "@/hooks/use-inbox-count";
import { FEEDBACK_STATUS, type FeedbackStatus } from "@/lib/constants/statuses";

/**
 * Row-level feedback actions, shared by the per-project inbox section and the
 * cross-project /feedback inbox. All routes are id-scoped, so the hook needs
 * no project context — the caller only supplies how to reload its list.
 */
export function useFeedbackActions(refetch: () => void) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Something the operator should know about a SUCCESSFUL action — e.g. the
   *  run was started on another provider because theirs was out of quota. */
  const [notice, setNotice] = useState<string | null>(null);

  async function act(id: string, run: () => Promise<Response>, fallback: string) {
    setBusyId(id);
    setError(null);
    try {
      const res = await run();
      if (!res.ok) await throwApiError(res, fallback);
      refetch();
      refreshInbox();
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
    } finally {
      setBusyId(null);
    }
  }

  /**
   * Queue (or re-queue) the fix. `agent` switches provider in the same tap:
   * the route records it as the project's preference before dispatching, so
   * the next run does not go back to the agent that just hit a rate limit.
   */
  const dispatchFix = (id: string, opts: { note?: string; agent?: string; ask?: string } = {}) => {
    setNotice(null);
    return act(
      id,
      async () => {
        const res = await postJson(`/api/feedback/${id}/dispatch`, {
          ...(opts.note ? { note: opts.note } : {}),
          ...(opts.ask ? { ask: opts.ask } : {}),
          ...(opts.agent ? { agent: opts.agent } : {}),
        });
        // A clone: `act` still reads the original on failure.
        if (res.ok) {
          const body = (await res
            .clone()
            .json()
            .catch(() => null)) as { notice?: unknown } | null;
          if (typeof body?.notice === "string") setNotice(body.notice);
        }
        return res;
      },
      "Could not queue the fix",
    );
  };

  /** The queued row waits for this computer, which is off: hand it to the
   *  cloud builder (POST /api/control/reroute). */
  const runInCloud = (id: string, commandId: string) =>
    act(
      id,
      () => postJson("/api/control/reroute", { commandId }),
      "Could not move this to the cloud runner",
    );

  /** `reason` rides along with an archive: the sentence written on the row
   *  (Loki's recommendation says why it filed something away). */
  const setStatus = (id: string, status: FeedbackStatus, reason?: string) =>
    act(
      id,
      () => patchJson(`/api/feedback/${id}`, { status, ...(reason ? { reason } : {}) }),
      "Update failed",
    );

  const resolve = (id: string) => setStatus(id, FEEDBACK_STATUS.RESOLVED);
  const archive = (id: string) => setStatus(id, FEEDBACK_STATUS.ARCHIVED);
  const reopen = (id: string) => setStatus(id, FEEDBACK_STATUS.NEW);

  const feature = (id: string, featured: boolean) =>
    act(id, () => patchJson(`/api/feedback/${id}`, { featured }), "Update failed");

  return {
    busyId,
    error,
    setError,
    notice,
    act,
    dispatchFix,
    runInCloud,
    setStatus,
    resolve,
    archive,
    reopen,
    feature,
  };
}
