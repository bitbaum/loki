import { getUserProjects } from "@/db/queries/user-projects";
import { IdeasPage } from "@/components/ideas/IdeasPage";
import { PageLayout } from "@/components/ui/page-layout";
import { projectTitle } from "@/lib/project-display";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Ideas" };

/** The ideas inbox (R30). */
export default async function InboxIdeasPage() {
  const userId = await requirePageUserId();
  const projects = await getUserProjects(userId).catch(() => []);
  return (
    <PageLayout title="Inbox">
      <IdeasPage
        projects={projects.flatMap((p) =>
          p.entityProjectId ? [{ id: p.entityProjectId, name: projectTitle(p) }] : [],
        )}
      />
    </PageLayout>
  );
}
