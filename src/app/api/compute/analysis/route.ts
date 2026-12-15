import { and, asc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { userProjects } from "@/db/schema";
import { analyze } from "@/lib/analyzer/findings";
import { GithubReadError, githubFetcher, readChanges } from "@/lib/analyzer/github";
import type { Report } from "@/lib/analyzer/model";
import { isDemoUserId } from "@/lib/demo-guard";
import { parseGithubRepo } from "@/lib/github-commits";
import { getGithubToken } from "@/lib/github-token";
import { getApiActor } from "@/lib/session";

/**
 * GET /api/compute/analysis?project=<id>: where one project's shipping time
 * went over the last seven days (lib/analyzer; PRD compute-continuity R925).
 *
 * Reads the caller's own projects and reads GitHub with the caller's own
 * sign-in. It changes nothing anywhere.
 */
export type AnalysisResponse = {
  projects: Array<{ id: string; name: string; repo: string }>;
  selected: string | null;
  report: Report | null;
  /** Why there is no report, in words a person can act on. */
  reason: string | null;
};

const DAYS = 7;
const KEEP_MS = 5 * 60_000;
// One process, one small map: a report is ~30 requests to GitHub, and the page
// asks again whenever the view is opened.
const kept = new Map<string, { at: number; report: Report }>();

const reply = (data: AnalysisResponse | { error: string }, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(req: Request) {
  const actor = await getApiActor();
  if (!actor) return reply({ error: "Sign in to read this." }, 401);
  if (await isDemoUserId(actor.userId))
    return reply({ error: "Unavailable in demo accounts." }, 403);

  const rows = await db
    .select({ id: userProjects.id, name: userProjects.name, gitUrl: userProjects.gitUrl })
    .from(userProjects)
    .where(
      and(
        eq(userProjects.userId, actor.userId),
        eq(userProjects.isActive, true),
        isNotNull(userProjects.gitUrl),
      ),
    )
    .orderBy(asc(userProjects.name));
  const projects = rows.flatMap((r) => {
    const parsed = parseGithubRepo(r.gitUrl ?? "");
    return parsed ? [{ id: r.id, name: r.name, repo: `${parsed.owner}/${parsed.repo}` }] : [];
  });
  const none = (reason: string, selected: string | null = null) =>
    reply({ projects, selected, report: null, reason });
  if (projects.length === 0) return none("None of your projects has its code on GitHub yet.");

  const asked = new URL(req.url).searchParams.get("project");
  const project = projects.find((p) => p.id === asked) ?? (asked ? null : projects[0]!);
  if (!project) return reply({ error: "That project is not one of yours." }, 404);

  const key = `${actor.userId}:${project.repo}`;
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS)
    return reply({ projects, selected: project.id, report: hit.report, reason: null });

  const token = await getGithubToken(actor.userId);
  if (!token) return none("Connect GitHub in Settings and Loki can read this.", project.id);

  const to = new Date();
  const window = {
    from: new Date(to.getTime() - DAYS * 86_400_000).toISOString(),
    to: to.toISOString(),
  };
  try {
    const { changes, isPrivate } = await readChanges(githubFetcher(token), project.repo, window);
    const report = analyze(changes, { repo: project.repo, isPrivate, ...window });
    kept.set(key, { at: Date.now(), report });
    return reply({ projects, selected: project.id, report, reason: null });
  } catch (e) {
    if (!(e instanceof GithubReadError)) throw e;
    return none(
      e.status === 401
        ? "GitHub no longer accepts Loki's sign-in. Connect GitHub again in Settings."
        : e.status === 403 || e.status === 404
          ? "GitHub did not let Loki read this repository's runs."
          : `GitHub answered ${e.status}. Try again in a minute.`,
      project.id,
    );
  }
}
