import { redirect } from "next/navigation";
import { StartSite } from "@/components/sites/StartSite";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import { getProjectCore } from "@/db/queries/projects";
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
  // An account that already has its free site goes to it: one site, kept changing.
  if (!isOperatorId(userId)) {
    const mine = await sitesLokiWroteFor(userId);
    if (mine.length >= FIRST_SITE.sitesPerAccount) redirect(`/sites/${mine[0].siteId}`);
  }
  const project =
    fromProject && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(fromProject)
      ? await getProjectCore(userId, fromProject)
      : null;
  const catalogProject = project ? await getUserProjectByEntityId(userId, project.id) : null;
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
