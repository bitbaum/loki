/**
 * POST /api/sites/[siteId]/versions — a new working version.
 *
 * The spec is checked against sitekit; a refusal carries each field's path so
 * the editor (a person or an agent) can fix exactly that field. The new
 * version becomes the preview. What the public sees does not change until
 * Publish.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/api/route-helpers";
import { addSiteVersion } from "@/db/queries/sites";
import { previewUrl } from "@/lib/sites/data-site";
import { requireSiteOwner } from "@/lib/sites/owner";

const Body = z.object({
  spec: z.unknown(),
  note: z.string().trim().max(280).optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;

  const added = await addSiteVersion({
    siteId: owned.site.id,
    spec: body.spec,
    createdBy: owned.userId,
    note: body.note,
  });
  if (!added.ok) {
    return added.reason === "spec"
      ? NextResponse.json(
          { error: "the site does not validate", issues: added.issues },
          { status: 422 },
        )
      : NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json(
    {
      ok: true,
      version: { id: added.version.id, n: added.version.n },
      previewUrl: previewUrl(owned.site.id),
    },
    { status: 201 },
  );
}
