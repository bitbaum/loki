import { CircleCheck, Link2Off, MailX } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageLayout } from "@/components/ui/page-layout";
import { projectTitle } from "@/lib/project-display";
import { requirePageUserId } from "@/lib/session";
import { isValidUuid } from "@/lib/utils";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import { getProjectCore } from "@/db/queries/projects";
import { getProjectPreviewCode } from "@/db/queries/preview-code";
import { dismissActiveAlertsByType } from "@/db/queries/alerts";
import { previewCodeFor } from "@/lib/previews/access";
import { isPreviewDir } from "@/lib/previews/root";
import { openWithCodeUrl, verifyCodeRequestToken } from "@/lib/previews/code-request";
import { sendEmail, siteCodeTemplate } from "@/lib/email";

export const metadata = { title: "Send the code" };
// The tap IS the action: nothing here may be cached or prerendered.
export const dynamic = "force-dynamic";

/**
 * The other end of "Send the code" (lib/previews/notify-code-request): the
 * owner tapped it on their phone, so this sends at once — the one tap is the
 * decision. The signed token names the project and the address that asked;
 * the page also needs the owner signed in, so a forwarded link sends nothing.
 * Mail is keyed per address and day, so opening it twice sends one mail.
 */
export default async function SendCodePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const userId = await requirePageUserId();
  const { id } = await params;
  const { t } = await searchParams;
  if (!isValidUuid(id)) notFound();

  const claim = t ? verifyCodeRequestToken(t) : null;
  if (!claim || claim.projectId !== id) {
    return (
      <Outcome
        icon={<Link2Off className="h-5 w-5 text-text-tertiary" aria-hidden />}
        title="This link has run out"
        body="Ask them to request the code again from the site; a fresh request comes to you the same way."
        projectId={id}
      />
    );
  }
  const [project, registered] = await Promise.all([
    getProjectCore(userId, id),
    getUserProjectByEntityId(userId, id),
  ]);
  // Only the site's owner: their project, a private site, an address.
  if (!project || !registered?.liveUrl || !isPreviewDir(registered.dirPath)) notFound();

  const name = projectTitle(project);
  const code = previewCodeFor(await getProjectPreviewCode({ userId, entityProjectId: id }));
  if (!code) {
    return (
      <Outcome
        icon={<MailX className="h-5 w-5 text-text-tertiary" aria-hidden />}
        title="This site has no code yet"
        body={`Set one on ${name}'s Overview, under Share it, then tap Send again.`}
        projectId={id}
      />
    );
  }

  const mail = siteCodeTemplate({ name, openUrl: openWithCodeUrl(registered.liveUrl, code), code });
  const day = new Date().toISOString().slice(0, 10);
  const sent = await sendEmail(claim.email, mail.subject, mail.html, mail.text, {
    idempotencyKey: `site-code:${id}:${claim.email}:${day}`,
  }).then(
    () => true,
    () => false,
  );
  if (!sent) {
    return (
      <Outcome
        icon={<MailX className="h-5 w-5 text-danger" aria-hidden />}
        title="The mail did not go out"
        body={`Nothing reached ${claim.email}. Try again in a minute, or send them the link from ${name}'s Overview (Share it).`}
        projectId={id}
      />
    );
  }
  await dismissActiveAlertsByType(userId, "site_code_request").catch(() => 0);
  return (
    <Outcome
      icon={<CircleCheck className="h-5 w-5 text-success" aria-hidden />}
      title={`Sent to ${claim.email}`}
      body={`They get a link that opens ${name} straight away, and the code (${code}) in case it asks.`}
      projectId={id}
    />
  );
}

function Outcome({
  icon,
  title,
  body,
  projectId,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  projectId: string;
}) {
  return (
    <PageLayout title="" maxWidth="max-w-md">
      <div className="ui-card space-y-4 p-5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 shrink-0">{icon}</span>
          <div className="min-w-0 space-y-1">
            <h1 className="text-base font-medium wrap-anywhere">{title}</h1>
            <p className="text-sm text-text-secondary">{body}</p>
          </div>
        </div>
        <Link href={`/projects/${projectId}`} className="ui-btn-secondary min-h-11">
          Back to the project
        </Link>
      </div>
    </PageLayout>
  );
}
