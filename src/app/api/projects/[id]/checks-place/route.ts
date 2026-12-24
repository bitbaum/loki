import { NextResponse, type NextRequest } from "next/server";
import { getProjectCore } from "@/db/queries/projects";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { proposeChecksPlace, readChecksPlace, type ChecksPlaceRead } from "@/lib/checks-place";
import { isDemoUserId } from "@/lib/demo-guard";
import { parseGithubRepo } from "@/lib/github-repo-ref";
import { repoTokenPicker } from "@/lib/packages/sync";
import { githubCall, type GithubCall } from "@/lib/prd/proposals";
import { getSessionUserId } from "@/lib/session";

/**
 * /api/projects/:id/checks-place: where this project's whole check runs (PRD
 * compute-continuity R949, src/lib/checks-place).
 *
 * GET   the setting as the repository has it, and a change that waits.
 * POST  {whole, machine?}  opens the pull request that changes it.
 *
 * The project's owner only, with the GitHub sign-in that may write to it.
 */
const Body = z.object({
  whole: z.enum(["github", "here"]),
  machine: z
    .string()
    .trim()
    .regex(/^[\w.-]{1,120}$/, "That is not a computer's name.")
    .nullish(),
});

export type ChecksPlaceResponse = { ok: true } & (ChecksPlaceRead | { state: "no-github" });

async function open(
  params: Promise<{ id: string }>,
): Promise<NextResponse | { repo: string; call: GithubCall | null }> {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  if (await isDemoUserId(userId)) return jsonError("Unavailable in demo accounts.", 403);
  const [project, own] = await Promise.all([
    getProjectCore(userId, id),
    getUserProjectByEntityId(userId, id),
  ]);
  const gitUrl = own?.gitUrl ?? project?.gitUrl;
  const ref = parseGithubRepo(gitUrl);
  if (!project || !own || !ref) return jsonError("Not found", 404);
  const token = (await repoTokenPicker(userId))(
    { gitUrl: gitUrl!, codeCustody: own.codeCustody },
    ref,
  );
  return { repo: ref.slug, call: token ? githubCall(token) : null };
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await open(params);
  if (ctx instanceof NextResponse) return ctx;
  if (!ctx.call) return jsonOk({ state: "no-github" });
  const read = await readChecksPlace(ctx.call, ctx.repo).catch((): ChecksPlaceRead => ({
    state: "unreadable",
  }));
  return jsonOk(read);
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await open(params);
  if (ctx instanceof NextResponse) return ctx;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  if (!ctx.call) return jsonError("Connect GitHub in Settings first.", 409);
  const place =
    body.whole === "github"
      ? { whole: "github" as const }
      : { whole: "here" as const, machine: body.machine ?? null };
  const change = await proposeChecksPlace(ctx.call, ctx.repo, place, new Date()).catch(() => null);
  if (!change) return jsonError("GitHub did not answer. Look there before trying again.", 502);
  return change.ok ? jsonOk({ url: change.url }) : jsonError(change.error, 409);
}
