/**
 * GET /api/control/workspace-source?tab=<project name> — what a builder needs
 * to materialize a project it does not have: the repository to clone and a
 * token that may write to it, for THIS account.
 *
 * The box-runner used to read `user_projects` itself, with the production
 * DATABASE_URL in its environment and the org GITHUB_TOKEN for every clone
 * and push — the same environment every agent PTY inherited. A runner now
 * asks here with its own runner token and gets only its own account's
 * projects and a token that account may use (github-org-token.ts: the org
 * token for a repository Loki keeps, else the person's own GitHub); the
 * runner passes that token to the one agent run that needs it, never into
 * its own environment (docs/architecture/private-builders.md).
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "@/lib/api/route-helpers";
import { getApiActor } from "@/lib/session";
import { getBearerUserId } from "@/lib/runner-auth";
import { getOrgProjects } from "@/db/queries/user-projects";
import { getRepoWriteToken, lokiKeepsRepo } from "@/lib/github-org-token";
import { normalizeGitHubCloneUrl } from "@/lib/git-url";
import { baseProjectKey } from "@/lib/run-tab";

export const runtime = "nodejs";

const Tab = z.string().trim().min(1).max(120);

export async function GET(req: NextRequest) {
  // A runner asks with its own ck_* bearer. A browser cookie must never
  // receive a repository write token, even for the signed-in owner.
  const userId = await getBearerUserId(req);
  if (!userId) {
    const actor = await getApiActor();
    if (actor?.via === "session") {
      return NextResponse.json({ error: "Runner token required" }, { status: 403 });
    }
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const tab = Tab.safeParse(new URL(req.url).searchParams.get("tab"));
  if (!tab.success) return NextResponse.json({ error: "tab required" }, { status: 400 });

  // The same set a dispatch resolves against (inject-core): this account's
  // projects and its org peers' — never a project the account merely has a
  // seat on.
  const projects = await getOrgProjects(userId);
  // A parallel run's tab ("<project>~<run>") is still that project.
  const name = baseProjectKey(tab.data).toLowerCase();
  const project = projects.find((p) => p.name.toLowerCase() === name);
  if (!project) return NextResponse.json({ error: "Unknown project" }, { status: 404 });

  const gitUrl = project.gitUrl?.trim() ? normalizeGitHubCloneUrl(project.gitUrl.trim()) : null;
  const write = gitUrl
    ? await getRepoWriteToken(userId, { lokiKept: lokiKeepsRepo(gitUrl, project) }).catch(
        () => null,
      )
    : null;
  return NextResponse.json(
    { gitUrl, token: write?.token ?? null, tokenSource: write?.source ?? null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
