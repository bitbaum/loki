import { NextRequest, NextResponse } from "next/server";
import { NEEDS_GITHUB_FOR_SITE } from "@/config/site-deploy";
import { getSessionUserId } from "@/lib/session";
import { readIdParam, readJsonBody } from "@/lib/api/route-helpers";
import { getRepoWriteToken, lokiKeepsRepo } from "@/lib/github-org-token";
import { getProjectCore } from "@/db/queries/projects";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import { parseGithubRepoUrl } from "@/lib/github-provision";
import { checkProjectSiteDeployment } from "@/lib/site-cd-register";
import { RegisterCdBody, registerCdStep } from "@/lib/kickoff/steps";

/**
 * Register (or prepare) Hetzner CD for a project that already has a GitHub repo.
 *
 * Completes the cold-start hole after kickoff provision: repo without apps.conf /
 * deploy secret / live URL. Uses the same SSOT as new-site.sh via
 * scripts/hetzner/register-site.sh when this process is on the studio box;
 * otherwise seeds deploy.yml and returns the one command.
 */
export const maxDuration = 120;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;

  const dataOrResp = await readJsonBody(req, RegisterCdBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;

  // Logic lives in lib/kickoff/steps so the server-run kickoff calls exactly
  // the same code as this route.
  const { status, body } = await registerCdStep(userId, idOrResp, dataOrResp);
  return NextResponse.json(body, { status });
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const project = await getProjectCore(userId, id);
  const up = await getUserProjectByEntityId(userId, id);
  if (!project || !up) return NextResponse.json({ error: "Not found" }, { status: 404 });
  // Either record may hold the address, as in the register step.
  const gitUrl = project.gitUrl ?? up.gitUrl ?? null;
  const parsed = gitUrl ? parseGithubRepoUrl(gitUrl) : null;
  if (!parsed)
    return NextResponse.json(
      { error: "Link a GitHub repository to this project first." },
      { status: 400 },
    );
  const token =
    (await getRepoWriteToken(userId, { lokiKept: lokiKeepsRepo(gitUrl, up) }))?.token ?? null;
  // The repository is linked; only the person's own GitHub account is
  // missing. That is a state, not a failure: this check runs whenever the
  // project opens, and it used to answer 400 with "A linked GitHub
  // repository and account are required" beside the linked repository.
  if (!token)
    return NextResponse.json({
      ok: true,
      registered: false,
      needsGithub: true,
      reason: NEEDS_GITHUB_FOR_SITE,
    });
  const result = await checkProjectSiteDeployment({
    userId,
    entityProjectId: id,
    userProjectId: up.id,
    projectName: project.name,
    repoFullName: `${parsed.owner}/${parsed.repo}`,
    githubToken: token,
  });
  if (!("plan" in result)) return NextResponse.json(result, { status: 400 });
  return NextResponse.json({ ok: true, ...result, predictedLiveUrl: result.plan.liveUrl });
}
