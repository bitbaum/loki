/**
 * Reporter rows for /my-feedback: honest phase in, operator internals out.
 *
 * Deliberately NOT attachFeedbackWork. That function is the operator's path
 * and does far more than read: it refreshes fix ledgers against GitHub, sends
 * "your fix shipped" notifications, reads builder presence and queue blockers,
 * and scopes every one of those to the owner's user id. Running it for a
 * reporter would be wrong twice over — it would return nothing (the runs
 * belong to the project's owner, not the reporter) and it would fire the
 * owner's side effects on a stranger's page load.
 *
 * So this is the narrow read: the run rows behind the reporter's own reports,
 * the phase derived from them, and a reporter-safe view of that phase. No
 * presence lookup, no ledger refresh, no notifications, no writes.
 *
 * One consequence worth keeping on purpose: without applyRunContext the
 * snapshot carries no `builderOffline` or `builderChannel`, so the phase layer
 * cannot produce a builder ask ("Open Loki Desktop on This computer") even by
 * accident. The reporter gets the phase; the machine stays the operator's.
 */
import { getRunsByIdsForReporter } from "@/db/queries/orchestration-runs";
import { runToFeedbackSnapshot } from "@/lib/feedback/attach-work";
import { deriveFeedbackWork, FEEDBACK_WORK_PHASE } from "@/lib/feedback/work-phase";
import { livePageHref } from "@/lib/feedback/fix-shipping";
import { reporterStatusFor, type ReporterStatus } from "@/lib/feedback/reporter-view";
import { createTourToken, tourSiteUrl } from "@/lib/feedback/tour-token";
import { detectLang, type FeedbackLang, type FeedbackStage } from "@/config/feedback-status";
import { parseDeclined, type DeclineReason } from "@/lib/feedback/decision-link";
import { senderStage } from "@/lib/feedback/sender-stage";
import type { ReporterFeedbackListItem } from "@/db/queries/site-feedback";

export type ReporterFeedbackRow = {
  id: string;
  /** The project's entity id — a handle, so the page can ask whether the
   *  viewer happens to own it (an owner reading their own report gets a way
   *  forward that a stranger does not). */
  projectId: string;
  /** No run has been started for it yet: an owner may start one from here. */
  canStart: boolean;
  projectName: string;
  suggestion: string;
  createdAt: Date;
  status: ReporterStatus;
  /** Where it stands, in the shared stages (config/feedback-status.ts). */
  stage: FeedbackStage;
  /** The sender's language, read from their own note. */
  lang: FeedbackLang;
  /** The reason chip the owner tapped when declining, if any. */
  declineReason: DeclineReason | null;
};

/**
 * Narrow the rows to what the page renders. The full list item carries the
 * owner's fields (dispatchedRunId, userId, contentHash, selectedElements…);
 * mapping to an explicit shape here means a column added to site_feedback
 * cannot reach a reporter's browser just because the page spread the row.
 */
export async function attachReporterView(
  items: ReporterFeedbackListItem[],
): Promise<ReporterFeedbackRow[]> {
  const runIds = [
    ...new Set(items.map((i) => i.dispatchedRunId).filter((id): id is string => !!id)),
  ];
  const runs = await getRunsByIdsForReporter(runIds);

  return items.map((item) => {
    const run = item.dispatchedRunId ? runs.get(item.dispatchedRunId) : null;
    const work = deriveFeedbackWork(item.status, runToFeedbackSnapshot(run));
    const liveHref = livePageHref(item.liveUrl, item.url, item.page);
    // Minted for every row with a live page and a run behind it; the status
    // only offers it once the fix is actually live. A signature, not a write.
    const tourHref =
      liveHref && run
        ? tourSiteUrl(liveHref, createTourToken(item.id, Date.now(), "reporter"))
        : null;
    return {
      id: item.id,
      projectId: item.projectId,
      canStart: work.phase === FEEDBACK_WORK_PHASE.NOT_STARTED,
      projectName: item.projectName,
      suggestion: item.suggestion,
      createdAt: item.createdAt,
      stage: senderStage({
        phase: work.phase,
        shipState: work.ship?.state ?? null,
        archiveReason: item.archiveReason ?? null,
      }),
      lang: detectLang(item.suggestion),
      declineReason: parseDeclined(item.archiveReason ?? null).reason,
      status: reporterStatusFor(work, {
        liveHref,
        tourHref,
        now: new Date(),
        client: {
          previewFirst: item.previewFirst,
          liveApprovedAt: item.liveApprovedAt,
          ownerMerges: item.projectAutoShip === false,
        },
      }),
    };
  });
}
