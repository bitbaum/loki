import { notFound } from "next/navigation";
import { ControlView } from "@/components/control-view/ControlView";
import { PageLayout } from "@/components/ui/page-layout";
import { getProjectCore } from "@/db/queries/projects";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import { projectTitle } from "@/lib/project-display";
import { requirePageUserId } from "@/lib/session";
import { isValidUuid } from "@/lib/utils";

export const metadata = { title: "The build" };

/** A project's build on one screen (R55): the owner's, never a shared page. */
export default async function ProjectControlPage({ params }: { params: Promise<{ id: string }> }) {
  const userId = await requirePageUserId();
  const { id } = await params;
  if (!isValidUuid(id)) notFound();
  const project = await getProjectCore(userId, id);
  if (!project) notFound();
  const registered = await getUserProjectByEntityId(userId, id);
  const name = projectTitle(project);
  return (
    <PageLayout title="The build" subtitle={name} back={{ href: `/projects/${id}`, label: name }}>
      <ControlView
        projectId={id}
        keys={[...new Set([project.name, registered?.name].filter((k): k is string => !!k))]}
      />
    </PageLayout>
  );
}
