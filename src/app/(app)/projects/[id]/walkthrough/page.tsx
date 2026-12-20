import { notFound } from "next/navigation";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { WalkthroughView } from "@/components/walkthrough/WalkthroughView";
import { WALK_COPY } from "@/config/walkthrough";
import { requirePageUserId } from "@/lib/session";
import { isValidUuid } from "@/lib/utils";

export const metadata = { title: WALK_COPY.name };

/** A project's walkthrough: what a person comes to do, as screens, before it is built. */
export default async function ProjectWalkthroughPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ slug?: string }>;
}) {
  const userId = await requirePageUserId();
  const { id } = await params;
  if (!isValidUuid(id)) notFound();
  const dossier = await getProjectDossier(userId, id).catch(() => null);
  if (!dossier) notFound();
  const { slug } = await searchParams;
  const initialSlug = typeof slug === "string" && /^[\w.-]{1,150}$/.test(slug) ? slug : null;
  const name = dossier.userProject?.name ?? dossier.detail.project.name;
  return (
    <div className="app-page mx-auto max-w-5xl">
      <WalkthroughView
        initialSlug={initialSlug}
        projectId={id}
        projectName={name}
        startIn={dossier.readonly ? null : name}
      />
    </div>
  );
}
