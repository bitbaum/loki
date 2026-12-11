import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUserId } from "@/lib/session";
import { readIdParam, readJsonBody } from "@/lib/api/route-helpers";
import { getProjectCore } from "@/db/queries/projects";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import {
  getPreviewCode,
  getProjectPreviewCode,
  setPreviewCode,
  setProjectPreviewCode,
} from "@/db/queries/preview-code";
import { isPreviewDir } from "@/lib/previews/root";

/**
 * POST /api/projects/[id]/site-code — change the code that opens a private
 * site, from its Overview (Share it). A site with a code of its own (one made
 * for a client's request) changes that one; otherwise it is the owner's code,
 * which opens all of their private sites, and the answer says so.
 */
const Body = z.object({
  code: z.string().trim().min(3, "A code needs at least 3 characters.").max(40),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;
  const dataOrResp = await readJsonBody(req, Body);
  if (dataOrResp instanceof NextResponse) return dataOrResp;

  const [project, registered] = await Promise.all([
    getProjectCore(userId, idOrResp),
    getUserProjectByEntityId(userId, idOrResp),
  ]);
  if (!project || !registered || !isPreviewDir(registered.dirPath)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const [current, ownerCode] = await Promise.all([
    getProjectPreviewCode({ userId, entityProjectId: idOrResp }),
    getPreviewCode(userId),
  ]);
  const ownCode = current && current !== ownerCode;
  if (ownCode) await setProjectPreviewCode(idOrResp, dataOrResp.code);
  else await setPreviewCode(userId, dataOrResp.code);
  return NextResponse.json({ code: dataOrResp.code, scope: ownCode ? "site" : "all" });
}
