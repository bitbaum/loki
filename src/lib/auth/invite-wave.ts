/**
 * Sending sign-up invitations: to one address, or to the people who have
 * waited longest. The operator starts either (app/api/invitations); nothing
 * here runs by itself.
 */
import { createInvitation, revokeInvitation, type InvitationView } from "@/db/queries/invitations";
import { claimLongestWaiting, putBackOnWaitlist } from "@/db/queries/waitlist";
import { hitActionRateLimit } from "@/db/queries/action-rate-limits";
import { appUrl, sendEmail, signupInviteTemplate } from "@/lib/email";
import {
  INVITE_CREATE_LIMIT,
  INVITE_RATE_WINDOW_MS,
  SIGNUP_INVITE_TTL_HOURS,
  inviteCreateRateKey,
} from "@/lib/auth/signup-invites";

export type InviteOutcome =
  { ok: true; invitation: InvitationView } | { ok: false; reason: "too-many" | "not-sent" };

/** Invite one address: the link is in the mail and nowhere else. */
export async function inviteAddress(operatorId: string, email: string): Promise<InviteOutcome> {
  if (
    !(await hitActionRateLimit(
      inviteCreateRateKey(operatorId),
      INVITE_CREATE_LIMIT,
      INVITE_RATE_WINDOW_MS,
    ))
  )
    return { ok: false, reason: "too-many" };
  const { invitation, rawToken } = await createInvitation(operatorId, email);
  try {
    const { subject, html, text } = signupInviteTemplate({
      inviteUrl: `${appUrl()}/invite/${rawToken}`,
      expiresHours: SIGNUP_INVITE_TTL_HOURS,
    });
    await sendEmail(email, subject, html, text);
  } catch {
    // Not sent: the invitation must not stay usable by a link nobody has.
    await revokeInvitation(invitation.id, operatorId).catch(() => false);
    return { ok: false, reason: "not-sent" };
  }
  return { ok: true, invitation };
}

export type WaveDeps = {
  claim: (count: number) => Promise<Array<{ id: string; email: string }>>;
  putBack: (ids: string[]) => Promise<void>;
  invite: (operatorId: string, email: string) => Promise<InviteOutcome>;
};

/**
 * Invite the `count` people who confirmed their address first and were not
 * invited yet. Each is taken off the queue before the mail goes, so two
 * presses never mail one person twice; whoever was not mailed goes back.
 */
export async function inviteFromWaitlist(
  operatorId: string,
  count: number,
  deps: WaveDeps = {
    claim: claimLongestWaiting,
    putBack: putBackOnWaitlist,
    invite: inviteAddress,
  },
): Promise<{ invited: number; notSent: number; stopped: boolean }> {
  const people = await deps.claim(count);
  const back: string[] = [];
  let stopped = false;
  for (const person of people) {
    const made: InviteOutcome = stopped
      ? { ok: false, reason: "too-many" }
      : await deps
          .invite(operatorId, person.email)
          .catch((): InviteOutcome => ({ ok: false, reason: "not-sent" }));
    if (made.ok) continue;
    back.push(person.id);
    if (made.reason === "too-many") stopped = true;
  }
  if (back.length > 0) await deps.putBack(back);
  return { invited: people.length - back.length, notSent: back.length, stopped };
}
