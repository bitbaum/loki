"use server";

import type { LinkOutcome } from "@/components/auth/LinkDecision";
import {
  alreadyWords,
  approveFeedback,
  declineFeedback,
  readFeedbackForLink,
  setDeclineReason,
  type DecideOutcome,
} from "@/lib/feedback/decide";
import {
  feedbackEditUrl,
  isDeclineReason,
  verifyFeedbackLinkToken,
} from "@/lib/feedback/decision-link";
import { declinedOutcome, REPORTS_WAY } from "./words";

const GONE: LinkOutcome = {
  title: "That report is gone",
  body: "It was removed. Nothing was changed.",
  main: REPORTS_WAY,
};

const already = (r: Extract<DecideOutcome, { kind: "already" }>): LinkOutcome => ({
  title: alreadyWords(r),
  body: "Nothing was changed here.",
  main: REPORTS_WAY,
});

/**
 * Approve or decline the ONE report the link names, or say why it was
 * declined. The token is checked again here: this is an endpoint of its own,
 * and what the page once showed proves nothing about who is posting to it.
 */
export async function decideFeedbackLink(
  token: string,
  _last: LinkOutcome | null,
  form: FormData,
): Promise<LinkOutcome> {
  const claim = verifyFeedbackLinkToken(token);
  const decision = form.get("decision");
  const reason = form.get("reason");
  if (!claim || (decision !== "approve" && decision !== "decline" && !isDeclineReason(reason)))
    return {
      title: "This link is no longer valid",
      body: "Nothing was changed. Open the Inbox to decide it there.",
      main: REPORTS_WAY,
    };

  // A reason labels a report that is already declined; it decides nothing.
  if (isDeclineReason(reason)) {
    const labelled = await setDeclineReason(claim.userId, claim.feedbackId, reason);
    return labelled
      ? declinedOutcome("Declined", reason)
      : {
          title: "The reason was not added",
          body: "This report has a reason already, or it is no longer declined.",
          main: REPORTS_WAY,
        };
  }

  if (decision === "decline") {
    const r = await declineFeedback(claim.userId, claim.feedbackId, null);
    if (r.kind === "declined") return declinedOutcome("Declined", null);
    return r.kind === "already" ? already(r) : GONE;
  }

  const r = await approveFeedback(claim.userId, claim.feedbackId);
  if (r.kind === "approved")
    return {
      title: "The build has started",
      body: "You get a card when there is something to look at. The live site is not touched until you publish.",
      main: REPORTS_WAY,
    };
  if (r.kind === "already") return already(r);
  if (r.kind === "refused") {
    const report = await readFeedbackForLink(claim.userId, claim.feedbackId).catch(() => null);
    return {
      title: "It could not be started",
      body: r.message,
      main: {
        href: feedbackEditUrl(report?.projectName ?? "", claim.feedbackId),
        label: "Open the report",
      },
      other: REPORTS_WAY,
    };
  }
  return GONE;
}
