import { CircleCheck, CircleSlash, Link2Off, Rocket } from "lucide-react";
import Link from "next/link";
import { PageLayout } from "@/components/ui/page-layout";
import {
  DECLINE_REASONS,
  feedbackEditUrl,
  isDeclineReason,
  verifyFeedbackLinkToken,
} from "@/lib/feedback/decision-link";
import {
  alreadyWords,
  approveFeedback,
  declineFeedback,
  setDeclineReason,
} from "@/lib/feedback/decide";
import { createFeedbackLinkToken } from "@/lib/feedback/decision-link";
import { db } from "@/db";
import { entities, siteFeedback } from "@/db/schema";
import { eq } from "drizzle-orm";

export const metadata = { title: "Decision" };
// The whole point is that it acts. Nothing here may be cached or prerendered.
export const dynamic = "force-dynamic";

const REASON_LABEL: Record<(typeof DECLINE_REASONS)[number], string> = {
  "not-now": "Not now",
  "out-of-scope": "Out of scope",
  "needs-quote": "Needs a quote",
  duplicate: "Duplicate",
};

/**
 * The other end of the Approve / Decline buttons on a report's Telegram card
 * and mail. Same model as /a/[token]: the token carries the authorisation, one
 * report and one verb, so the tap needs no login. It shows nothing else — no
 * list, no navigation into the app's data, no sender details.
 */
export default async function FeedbackLinkPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ reason?: string }>;
}) {
  const { token } = await params;
  const { reason } = await searchParams;
  const claim = verifyFeedbackLinkToken(token);
  if (!claim) {
    return (
      <Outcome
        icon={<Link2Off className="h-5 w-5 text-text-tertiary" />}
        title="This link is no longer valid"
        body="These links expire after 30 days and each one does one thing. Open Inbox to decide it there."
      />
    );
  }
  const [row] = await db
    .select({ id: siteFeedback.id, projectId: siteFeedback.projectId, userId: siteFeedback.userId })
    .from(siteFeedback)
    .where(eq(siteFeedback.id, claim.feedbackId))
    .limit(1);
  // A token minted for another owner never touches this row.
  if (!row || row.userId !== claim.userId) {
    return (
      <Outcome
        icon={<Link2Off className="h-5 w-5 text-text-tertiary" />}
        title="That report is gone"
        body="It was removed. Nothing was changed."
      />
    );
  }
  const [project] = await db
    .select({ name: entities.name })
    .from(entities)
    .where(eq(entities.id, row.projectId))
    .limit(1);

  if (claim.verb === "approve") {
    const r = await approveFeedback(claim.userId, claim.feedbackId);
    if (r.kind === "approved")
      return (
        <Outcome
          icon={<Rocket className="h-5 w-5 text-accent-text" />}
          title="Approved"
          body="The build has started. You get a card when there is something to look at; the live site is not touched until you publish."
        />
      );
    if (r.kind === "already")
      return (
        <Outcome
          icon={<CircleCheck className="h-5 w-5 text-text-tertiary" />}
          title={alreadyWords(r)}
          body="This link changed nothing."
        />
      );
    if (r.kind === "refused")
      return (
        <Outcome
          icon={<Link2Off className="h-5 w-5 text-text-tertiary" />}
          title="It could not be started"
          body={r.message}
          editHref={feedbackEditUrl(project?.name ?? "", claim.feedbackId)}
        />
      );
    return (
      <Outcome
        icon={<Link2Off className="h-5 w-5 text-text-tertiary" />}
        title="That report is gone"
        body="Nothing was changed."
      />
    );
  }

  // Decline: one tap, asks nothing. A chip tapped afterwards only labels it.
  if (isDeclineReason(reason)) await setDeclineReason(claim.userId, claim.feedbackId, reason);
  const r = await declineFeedback(
    claim.userId,
    claim.feedbackId,
    isDeclineReason(reason) ? reason : null,
  );
  if (r.kind === "already" && r.what !== "declined")
    return (
      <Outcome
        icon={<CircleCheck className="h-5 w-5 text-text-tertiary" />}
        title={alreadyWords(r)}
        body="This link changed nothing."
      />
    );
  const chips = DECLINE_REASONS.map((c) => ({
    code: c,
    label: REASON_LABEL[c],
    href: `/f/${createFeedbackLinkToken(claim)}?reason=${c}`,
  }));
  return (
    <Outcome
      icon={<CircleSlash className="h-5 w-5 text-text-tertiary" />}
      title={r.kind === "already" ? alreadyWords(r) : "Declined"}
      body="Nothing is built. The sender is told in their own words. Add a reason if you like:"
      chips={chips}
      chosen={isDeclineReason(reason) ? reason : null}
    />
  );
}

function Outcome({
  icon,
  title,
  body,
  chips,
  chosen,
  editHref,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  chips?: { code: string; label: string; href: string }[];
  chosen?: string | null;
  editHref?: string;
}) {
  return (
    <PageLayout title="" maxWidth="max-w-md">
      <div className="ui-card space-y-3 p-5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 shrink-0">{icon}</span>
          <div className="min-w-0 space-y-1">
            <h1 className="text-base font-medium">{title}</h1>
            <p className="text-sm text-text-secondary">{body}</p>
          </div>
        </div>
        {chips && (
          <div className="flex flex-wrap gap-2">
            {chips.map((c) => (
              <Link
                key={c.code}
                href={c.href}
                className={chosen === c.code ? "ui-btn-primary" : "ui-btn-secondary"}
              >
                {c.label}
              </Link>
            ))}
          </div>
        )}
        {editHref && (
          <a href={editHref} className="ui-btn-secondary inline-flex">
            Open the report
          </a>
        )}
        <Link href="/" className="ui-btn-secondary inline-flex">
          Open Inbox
        </Link>
      </div>
    </PageLayout>
  );
}
