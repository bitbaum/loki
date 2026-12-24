import { notFound, redirect } from "next/navigation";
import { NAV } from "@/config/navigation";
import { getAtlasRow } from "@/db/queries/atlas";
import { requirePageUserId } from "@/lib/session";
import { isValidUuid } from "@/lib/utils";

/** An old address a bookmark may still carry: a project's site is on its own page. */
export default async function AtlasProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const userId = await requirePageUserId();
  const { projectId } = await params;
  if (!isValidUuid(projectId)) notFound();
  const row = await getAtlasRow(userId, projectId);
  if (!row) notFound();
  redirect(row.entityId ? `/projects/${row.entityId}` : NAV.projects.href);
}
