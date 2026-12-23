"use server";

import type { LinkOutcome } from "@/components/auth/LinkDecision";
import { approveAction, getActionById, rejectAction } from "@/db/queries/actions";
import { recordActionAuditEvent } from "@/db/queries/control-audit-events";
import { verifyActionLinkToken } from "@/lib/actions/action-link";
import { finalizeApproved } from "@/lib/actions/finalize-approved";
import { ACTION_TYPE } from "@/lib/constants/statuses";
import { INBOX_WAY } from "./words";

/**
 * Approve or decline the ONE action the link names. The token is checked
 * again here: this is an endpoint of its own, and what the page once showed
 * proves nothing about who is posting to it.
 */
export async function decideActionLink(
  token: string,
  _last: LinkOutcome | null,
  form: FormData,
): Promise<LinkOutcome> {
  const claim = verifyActionLinkToken(token);
  const decision = form.get("decision");
  if (!claim || (decision !== "approve" && decision !== "decline"))
    return {
      title: "This link is no longer valid",
      body: "Nothing was changed. Open the Inbox to decide it there.",
      main: INBOX_WAY,
    };

  const action = await getActionById(claim.userId, claim.actionId);
  if (!action) return { title: "That item is gone", body: "Nothing was changed.", main: INBOX_WAY };
  // Both writes move a row only out of `draft`, so of two presses one wins.
  const lost: LinkOutcome = {
    title: "Someone got there first",
    body: `“${action.title}” was already decided somewhere else. Nothing was changed here.`,
    main: INBOX_WAY,
  };

  if (decision === "decline") {
    const [rejected] = await rejectAction(claim.actionId, claim.userId);
    if (!rejected) return lost;
    await recordActionAuditEvent(claim.userId, rejected, "rejected", {
      meta: { via: "message-link" },
    });
    return {
      title: "Declined",
      body: `“${action.title}” will not happen. Nothing was sent or booked.`,
      main: INBOX_WAY,
    };
  }

  const [approved] = await approveAction(claim.actionId, claim.userId);
  if (!approved) return lost;
  const execution = await finalizeApproved(claim.userId, approved, { via: "operator" });
  // A calendar event approved in the cloud is handed to the box drain, so it is
  // not booked yet and must not be reported as if it were. The real
  // confirmation arrives as a message when the calendar has it.
  const pendingBooking = action.type === ACTION_TYPE.CREATE_EVENT && !execution.executed;
  return {
    title: "Approved",
    body: pendingBooking
      ? `“${action.title}” is approved. It goes into your calendar within a minute. You get a message when it's really there.`
      : execution.executed
        ? `“${action.title}” is done.`
        : `“${action.title}” is approved and queued to run.`,
    main: INBOX_WAY,
  };
}
