import { StateCard } from "@/components/auth/StateCard";
import { LinkDecision, type LinkAsk } from "@/components/auth/LinkDecision";
import { verifyActionLinkToken } from "@/lib/actions/action-link";
import { getActionById } from "@/db/queries/actions";
import { getActiveTimezone, getUserPreferences } from "@/db/queries/user-preferences";
import { actionAsk } from "@/lib/actions/link-ask";
import { ACTION_STATUS } from "@/lib/constants/statuses";
import { decideActionLink } from "./actions";
import { INBOX_WAY } from "./words";

export const metadata = { title: "Decision" };
// What it says is the state right now. Nothing here may be cached or prerendered.
export const dynamic = "force-dynamic";

/**
 * The other end of the Approve / Reject buttons on an approval message.
 *
 * The token carries the authorisation (see lib/actions/action-link.ts), so this
 * page works on a phone that has never signed into Loki. It shows ONE action
 * and asks; opening it changes nothing, because the program that carried the
 * message may open the link by itself. The press is decided in ./actions.ts.
 *
 * Every dead end is a real answer, not an error: a link opened twice, a draft
 * someone already decided in the app, a link that outlived its draft.
 *
 * ON THE PRIVATE-ZONE LOCK, which /approvals honours and this page does not.
 * That page hides the queue behind the PIN because proposals can name private
 * people, and it is reachable by anyone holding a session. This page is
 * reachable only by holding a link that was sent to one chat and names one
 * action, and it shows only what the message already said (lib/actions/
 * link-ask.ts): no queue, no other rows, no navigation into the app's data. If
 * this page ever grows a list, it needs the lock.
 */
export default async function ActionLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const claim = verifyActionLinkToken(token);

  if (!claim) {
    return (
      <StateCard
        title="This link is no longer valid"
        body="Approval links expire, and each one works for a single decision. Open the Inbox to decide it there."
        main={INBOX_WAY}
      />
    );
  }

  const action = await getActionById(claim.userId, claim.actionId);
  if (!action) {
    return (
      <StateCard
        title="That item is gone"
        body="It was expired or removed from the queue. Nothing was changed."
        main={INBOX_WAY}
      />
    );
  }

  const open = action.status === ACTION_STATUS.DRAFT;
  const ask: LinkAsk | null = open
    ? actionAsk(action, getActiveTimezone(await getUserPreferences(claim.userId).catch(() => null)))
    : null;
  return (
    <LinkDecision
      decide={decideActionLink.bind(null, token)}
      ask={ask}
      outcome={
        open
          ? null
          : {
              title: `Already ${action.status === ACTION_STATUS.REJECTED ? "declined" : action.status}`,
              body: `“${action.title}” was decided before. This link changed nothing.`,
              main: INBOX_WAY,
            }
      }
    />
  );
}
