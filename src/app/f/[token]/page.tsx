import { StateCard } from "@/components/auth/StateCard";
import { LinkDecision, type LinkOutcome } from "@/components/auth/LinkDecision";
import { stripLinks } from "@/lib/feedback/card-words";
import { alreadyWords, readFeedbackForLink } from "@/lib/feedback/decide";
import { parseDeclined, verifyFeedbackLinkToken } from "@/lib/feedback/decision-link";
import { reportTitle } from "@/lib/feedback/report-title";
import { FEEDBACK_SOURCE } from "@/lib/constants/statuses";
import { timeAgo } from "@/lib/dates";
import { projectTitle } from "@/lib/project-display";
import { decideFeedbackLink } from "./actions";
import { declinedOutcome, REPORTS_WAY } from "./words";

export const metadata = { title: "Decision" };
// What it says is the state right now. Nothing here may be cached or prerendered.
export const dynamic = "force-dynamic";

/**
 * The other end of the Approve / Decline buttons on a report's message and
 * mail. Same model as /a/[token]: the token carries the authorisation for one
 * report, so it needs no login; opening it only asks, and the press is decided
 * in ./actions.ts. It shows nothing else: no list, no navigation into the
 * app's data, no sender details (the sheet draws a name; the message says only
 * "a visitor", and so does this).
 */
export default async function FeedbackLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const claim = verifyFeedbackLinkToken(token);
  if (!claim) {
    return (
      <StateCard
        title="This link is no longer valid"
        body="These links expire after 30 days and each one does one thing. Open the Inbox to decide it there."
        main={REPORTS_WAY}
      />
    );
  }
  // A token minted for another owner never touches this row.
  const report = await readFeedbackForLink(claim.userId, claim.feedbackId);
  if (!report) {
    return (
      <StateCard
        title="That report is gone"
        body="It was removed. Nothing was changed."
        main={REPORTS_WAY}
      />
    );
  }

  const { row, projectName, decided } = report;
  let outcome: LinkOutcome | null = null;
  if (decided) {
    const reason = parseDeclined(row.archiveReason).reason;
    outcome =
      decided.what === "declined" && !reason
        ? declinedOutcome(alreadyWords(decided), null)
        : { title: alreadyWords(decided), body: "This link changed nothing.", main: REPORTS_WAY };
  }
  const from = row.source === FEEDBACK_SOURCE.CLIENT ? "Client report" : "Visitor report";
  return (
    <LinkDecision
      decide={decideFeedbackLink.bind(null, token)}
      ask={
        decided
          ? null
          : {
              title: stripLinks(reportTitle(row.suggestion)),
              body: [
                from,
                projectName && projectTitle({ name: projectName }),
                timeAgo(row.createdAt.getTime()),
              ]
                .filter(Boolean)
                .join(" · "),
              approve: row.read?.size === "large" ? "Approve fix (large)" : "Approve fix",
              decline: "Decline",
              note: "Approving starts a build. The live site is not touched until you publish.",
            }
      }
      outcome={outcome}
    />
  );
}
