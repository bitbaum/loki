import { redirect } from "next/navigation";
import Link from "next/link";
import { StartSite } from "@/components/sites/StartSite";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import { getProjectCore } from "@/db/queries/projects";
import { getSiteForProject } from "@/db/queries/sites";
import { sitesLokiWroteFor } from "@/db/queries/site-builds";
import { isOperatorId } from "@/lib/auth/operator";
import { requirePageUserId } from "@/lib/session";
import { FIRST_SITE, FIRST_SITE_COPY } from "@/config/first-site";

export const metadata = { title: FIRST_SITE_COPY.title };

/** Say what the site is for; Loki writes it while you watch (lib/sites/first-site.ts). */
export default async function NewSitePage({
  searchParams,
}: {
  searchParams: Promise<{ words?: string; name?: string; fromProject?: string }>;
}) {
  const userId = await requirePageUserId();
  const { words, name, fromProject } = await searchParams;
  const project =
    fromProject && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(fromProject)
      ? await getProjectCore(userId, fromProject)
      : null;
  const catalogProject = project ? await getUserProjectByEntityId(userId, project.id) : null;
  const current = catalogProject && (await getSiteForProject(catalogProject.id));
  if (current) redirect(`/sites/${current.id}`);
  if (!isOperatorId(userId)) {
    const mine = await sitesLokiWroteFor(userId);
    if (mine.length >= FIRST_SITE.sitesPerAccount) {
      const sitePath = `/sites/${mine[0].siteId}`;
      if (!project) redirect(sitePath);
      return (
        <div className="app-page mx-auto max-w-3xl space-y-4">
          <h1 className="ui-birth-title">Your free website is already in use</h1>
          <p className="text-text-secondary">
            The brief for {project.name} is saved in its project. You can keep editing the website
            you already started.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link className="ui-btn-primary" href={sitePath}>
              Open your website
            </Link>
            <Link className="ui-btn-secondary" href={`/projects/${project.id}`}>
              Open {project.name}
            </Link>
          </div>
        </div>
      );
    }
  }
  return (
    <div className="app-page mx-auto max-w-3xl">
      <StartSite
        fromProject={catalogProject ? project?.id : undefined}
        initialWords={(words ?? project?.description ?? "").slice(0, FIRST_SITE.wordsMax)}
        initialName={(name ?? project?.name ?? "").slice(0, 80)}
      />
    </div>
  );
}
