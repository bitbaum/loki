import { NextRequest, NextResponse } from "next/server";
import { BUILDER_PREFS, isHostedBuilderPref } from "@/lib/constants/statuses";
import { hostedRunnerServes } from "@/lib/hosted-runner/serves";
import { getApiUserId, getSessionUserId } from "@/lib/session";
import { readJsonBody, readIdParam, z } from "@/lib/api/route-helpers";
import { MACHINE_ID_RE } from "@/lib/machines/identity";
import { listMachines } from "@/db/queries/machines";
import { projectRefusal } from "@/lib/project-room";
import { emptyToUndefined } from "@/lib/validation";
import { getUserProject, updateUserProject, deleteUserProject } from "@/db/queries/user-projects";
import { scheduleProjectProfileReindexByEntityId } from "@/lib/rag/reindex-project-profile";

const UpdateBody = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  dirPath: z.preprocess(emptyToUndefined, z.string().trim().max(500).optional()),
  gitUrl: z.preprocess(emptyToUndefined, z.string().trim().max(500).optional()),
  description: z.preprocess(emptyToUndefined, z.string().trim().max(500).optional()),
  stack: z.preprocess(emptyToUndefined, z.string().trim().max(200).optional()),
  // null takes a stored choice back. Leaving the key out changes nothing, so a
  // project once sent to a computer could never return to Loki Cloud.
  agentPref: z.preprocess(emptyToUndefined, z.string().trim().max(60).nullable().optional()),
  modelPref: z.preprocess(emptyToUndefined, z.string().trim().max(160).nullable().optional()),
  builderPref: z.preprocess(emptyToUndefined, z.enum(BUILDER_PREFS).nullable().optional()),
  // One of the person's own computers, or null for any of them (R915).
  machinePref: z.string().trim().regex(MACHINE_ID_RE).nullable().optional(),
  notes: z.preprocess(emptyToUndefined, z.string().trim().max(4000).optional()),
  position: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;
  const project = await getUserProject(idOrResp, userId);
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(project);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;
  const dataOrResp = await readJsonBody(req, UpdateBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  // A stored choice nothing would claim is refused, not saved.
  if (isHostedBuilderPref(dataOrResp.builderPref) && !(await hostedRunnerServes(userId)))
    return NextResponse.json(
      { error: "The hosted runner does not serve this account." },
      { status: 403 },
    );
  // A computer that has never reported to this account cannot be chosen.
  if (
    dataOrResp.machinePref &&
    !(await listMachines(userId)).some((m) => m.machineId === dataOrResp.machinePref)
  )
    return NextResponse.json({ error: "That computer is not on this account." }, { status: 400 });
  // Bringing a put-away project back takes a place like a new one.
  if (dataOrResp.isActive === true) {
    const current = await getUserProject(idOrResp, userId);
    const full = current && !current.isActive ? await projectRefusal(userId) : null;
    if (full) return NextResponse.json({ error: full, limitReached: true }, { status: 403 });
  }
  const updated = await updateUserProject(idOrResp, userId, dataOrResp);
  if (!updated) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (updated.entityProjectId)
    scheduleProjectProfileReindexByEntityId(userId, updated.entityProjectId);
  return NextResponse.json(updated);
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;
  const project = await getUserProject(idOrResp, userId);
  await deleteUserProject(idOrResp, userId);
  if (project?.entityProjectId)
    scheduleProjectProfileReindexByEntityId(userId, project.entityProjectId);
  return NextResponse.json({ ok: true });
}
