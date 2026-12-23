import { auth } from "@/auth";
import { ClaimFeedback } from "@/components/feedback/ClaimFeedback";
import { ReporterFeedbackCard } from "@/components/feedback/ReporterFeedbackCard";
import { AuthHeading, AuthShell } from "@/components/auth/AuthShell";
import { StateCard } from "@/components/auth/StateCard";
import { projectTitle } from "@/lib/project-display";
import { getReporterFeedbackById } from "@/db/queries/site-feedback";
import { attachReporterView } from "@/lib/feedback/attach-reporter-view";
import { AutoRefresh } from "@/components/feedback/AutoRefresh";
import { isFinalStage } from "@/lib/feedback/sender-stage";
import { verifyFeedbackClaimToken } from "@/lib/feedback/claim-token";

export const metadata = { title: "Your note", robots: { index: false } };

/**
 * Where a note goes after it is sent — for the person who wrote it, with no
 * account.
 *
 * The link (the widget's "Track what happens next", the mail sent to the
 * address they left) used to open on "Create a free account": the only way
 * to see what had happened to what you said was to sign up first. Now it
 * opens on the note itself, where it has got to, in the reporter's words
 * (reporter-view.ts — nothing of the owner's machinery). The signed link
 * names one report and shows nothing else. An account stays one tap below,
 * for someone who wants their notes kept together.
 */
export default async function ClaimFeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const session = await auth();
  const id = token ? verifyFeedbackClaimToken(token) : null;
  const item = id ? await getReporterFeedbackById(id).catch(() => null) : null;
  const [row] = item ? await attachReporterView([item]).catch(() => []) : [];

  if (!row) {
    return (
      <StateCard
        title="This link no longer opens your note"
        body="It may be incomplete or older than six months. Your note is still with the people who build the site; nothing more is needed from you."
        main={{ href: "/", label: "Go to Loki" }}
        other={{ href: "/support", label: "Ask about your note" }}
      />
    );
  }

  return (
    <AuthShell>
      <AuthHeading
        title="Your note"
        description={`You left this on ${projectTitle({ name: row.projectName })}. You don’t need an account to follow it.`}
      />
      <AutoRefresh active={!isFinalStage(row.stage)} />
      <ReporterFeedbackCard row={row} bare />
      <section className="ui-auth-more" aria-label="Keep your notes together">
        <p className="ui-auth-body">
          Keep the link: this page always shows where your note is. An account, if you want one,
          keeps all your notes in one place.
        </p>
        {token && <ClaimFeedback token={token} signedIn={Boolean(session?.user)} />}
      </section>
    </AuthShell>
  );
}
