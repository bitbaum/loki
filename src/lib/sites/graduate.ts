/**
 * A data site becomes its own project (R945): a repository on the person's
 * OWN GitHub account, made with their own sign-in, holding the app that
 * renders the site and one commit per version (export-files.ts). The Loki
 * project then carries the repository, so building it further is the ordinary
 * path: an agent on their computer or their own builder.
 *
 * On their account and not the fleet's on purpose: it is theirs to keep, and
 * "at every stage they can leave with everything" (ADR-0001). The org-only
 * rule in github-provision.ts is about repositories Loki keeps for the fleet.
 */
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { sites, siteVersions, userProjects, type Site } from "@/db/schema";
import { githubLoginFor } from "@/lib/github-provision";
import { exportCommits } from "@/lib/sites/export-files";
import { createOwnRepo, gh, type Gh, type OwnRepoFailure } from "@/lib/sites/own-repo";

export type GraduateResult =
  | { ok: true; repoUrl: string; commits: number }
  | OwnRepoFailure
  | { ok: false; status: number; code: "has-repo"; error: string };

/** At most this many versions become commits (the newest ones); older ones stay in Loki. */
const MAX_COMMITS = 60;

export async function graduateSite(
  input: { userId: string; site: Site; database: boolean },
  deps: { token: string | null; gh?: Gh },
): Promise<GraduateResult> {
  const call = deps.gh ?? gh;
  const { site } = input;
  const [project] = await db
    .select()
    .from(userProjects)
    .where(and(eq(userProjects.id, site.projectId), eq(userProjects.userId, input.userId)))
    .limit(1);
  if (!project) return { ok: false, status: 404, code: "github", error: "Not found" };
  if (project.gitUrl)
    return {
      ok: false,
      status: 409,
      code: "has-repo",
      error: "This site already has its own repository.",
    };
  const token = deps.token;
  if (!token)
    return { ok: false, status: 409, code: "needs-github", error: "Connect GitHub first." };
  const login = deps.gh ? "you" : await githubLoginFor(token);
  if (!login)
    return {
      ok: false,
      status: 409,
      code: "needs-github",
      error: "Connect GitHub again: Loki could not read who you are on GitHub.",
    };

  const versions = await db
    .select()
    .from(siteVersions)
    .where(eq(siteVersions.siteId, site.id))
    .orderBy(asc(siteVersions.n));
  const kept = versions.slice(-MAX_COMMITS);
  const commits = exportCommits({
    slug: site.slug,
    name: project.name,
    database: input.database,
    noindex: site.noindex,
    versions: kept.map((v) => ({
      n: v.n,
      note: v.note,
      createdAt: v.createdAt,
      spec: v.spec,
      theme: v.theme,
      settings: v.settings,
    })),
  });
  if (!commits.length)
    return { ok: false, status: 409, code: "github", error: "This site has no version yet." };

  // One name per site. A retry after a lost response or interrupted export
  // cannot leave suffix copies on the owner's GitHub.
  const made = await createOwnRepo(call, token, {
    name: site.slug,
    description: `${project.name}, made with Loki`,
    autoInit: true,
  });
  if (!made.ok) return made;
  const repo = made.repo;
  const full = `/repos/${repo.owner.login}/${repo.name}`;
  const branch = repo.default_branch || "main";

  // The README GitHub made is the first parent; each version builds on the last.
  let parent: string | null = null;
  for (let tries = 0; tries < 5 && !parent; tries++) {
    const ref = await call<{ object: { sha: string } }>(
      "GET",
      `${full}/git/ref/heads/${branch}`,
      token,
    );
    parent = ref.body?.object?.sha ?? null;
    if (!parent) await new Promise((r) => setTimeout(r, 800));
  }
  if (!parent)
    return {
      ok: false,
      status: 502,
      code: "github",
      error: "GitHub made the repository but did not answer for it.",
    };

  for (const c of commits) {
    const tree = await call<{ sha: string }>("POST", `${full}/git/trees`, token, {
      tree: Object.entries(c.files).map(([path, content]) => ({
        path,
        mode: "100644",
        type: "blob",
        content,
      })),
    });
    if (!tree.body?.sha)
      return { ok: false, status: 502, code: "github", error: "GitHub refused the site's files." };
    const date = c.date.toISOString();
    const commit: { body: { sha: string } | null; status: number } = await call<{ sha: string }>(
      "POST",
      `${full}/git/commits`,
      token,
      {
        message: c.message,
        tree: tree.body.sha,
        parents: [parent],
        author: { name: "Loki", email: "loki@orangecat.ch", date },
      },
    );
    if (!commit.body?.sha)
      return {
        ok: false,
        status: 502,
        code: "github",
        error: "GitHub refused a version of the site.",
      };
    parent = commit.body.sha;
  }
  const moved = await call("PATCH", `${full}/git/refs/heads/${branch}`, token, {
    sha: parent,
    force: true,
  });
  if (moved.status >= 300)
    return {
      ok: false,
      status: 502,
      code: "github",
      error: "GitHub did not take the site's history.",
    };

  const repoUrl = repo.html_url;
  await db.update(userProjects).set({ gitUrl: repoUrl }).where(eq(userProjects.id, project.id));
  await db.update(sites).set({ updatedAt: new Date() }).where(eq(sites.id, site.id));
  return { ok: true, repoUrl, commits: commits.length };
}
