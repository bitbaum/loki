/**
 * Where a report stands, for the person who sent it — ONE mapping from the
 * work phase (work-phase.ts) and the fix's shipping state (fix-shipping.ts)
 * to the stages of config/feedback-status.ts. Pure.
 *
 * A failed build is never shown as failed: it is `delayed` ("taking longer
 * than expected, the person who runs the site has been told"). A declined
 * report is one the owner archived with `declined:<reason>`.
 */
import type { FeedbackStage } from "@/config/feedback-status";
import { FEEDBACK_WORK_PHASE, type FeedbackWorkPhase } from "@/lib/feedback/work-phase";
import { FIX_SHIP_STATE } from "@/lib/feedback/fix-shipping";
import { parseDeclined } from "@/lib/feedback/decision-link";

export function senderStage(input: {
  phase: FeedbackWorkPhase;
  shipState: string | null;
  archiveReason: string | null;
}): FeedbackStage {
  if (parseDeclined(input.archiveReason).declined) return "declined";
  switch (input.phase) {
    case FEEDBACK_WORK_PHASE.NOT_STARTED:
      return "received";
    case FEEDBACK_WORK_PHASE.QUEUED:
      return "approved";
    case FEEDBACK_WORK_PHASE.WORKING:
      return "building";
    case FEEDBACK_WORK_PHASE.STUCK:
    case FEEDBACK_WORK_PHASE.FAILED:
      return "delayed";
    case FEEDBACK_WORK_PHASE.NEEDS_VERIFY:
      if (input.shipState === FIX_SHIP_STATE.DEPLOYED) return "live";
      if (input.shipState === FIX_SHIP_STATE.PR_OPEN || input.shipState === FIX_SHIP_STATE.PUSHED)
        return "ready";
      return "building";
    case FEEDBACK_WORK_PHASE.DONE:
      return "live";
    case FEEDBACK_WORK_PHASE.ARCHIVED:
      return "declined";
    default:
      return "received";
  }
}

/** The stages after which nothing more will change: the page stops refreshing. */
export function isFinalStage(stage: FeedbackStage): boolean {
  return stage === "live" || stage === "declined";
}
