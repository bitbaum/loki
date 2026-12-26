import { and, asc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { userProjects } from "@/db/schema";
import { listLedgerRuns } from "@/db/queries/run-events";
import { analyze } from "@/lib/analyzer/findings";
import { GithubReadError, githubFetcher, readChanges } from "@/lib/analyzer/github";
import type { Report } from "@/lib/analyzer/model";
import { waitFindings } from "@/lib/analyzer/waits";
import { isDemoUserId } from "@/lib/demo-guard";
import { parseGithubRepo } from "@/lib/github-commits";
import { getGithubToken } from "@/lib/github-token";
import { listMachines } from "@/db/queries/machines";
import { getProjectsLastDispatch } from "@/db/queries/projects";
import { knownMachines } from "@/lib/machines/identity";
import { adviseProject, type ProjectAdvice } from "@/lib/compute/adviser";
import { loadPriceList } from "@/lib/compute/price-list";
import { getApiActor } from "@/lib/session";

/**
 * GET /api/compute/analysis?project=<id>: where one project's shipping time
 * went over the last seven days (lib/analyzer; PRD compute-continuity R925).
 *
 * What slowed the project's sessions (lib/analyzer/waits; R139) is ranked in
 * the same list, from Loki's own run ledger.
 *
 * Reads the caller's own projects and reads GitHub with the caller's own
 * sign-in. It changes nothing anywhere.
 */
export type AnalysisResponse = {
  projects: Array<{ id: string; name: string; repo: string }>;
  selected: string | null;
  report: Report | null;
  /** Where its checks should run, with what else there is (R926, R935). */
  advice: ProjectAdvice | null;
  /** What Loki measured itself, said also when GitHub could not be read. */
  waits: Report["findings"];
  /** Why there is no report, in words a person can act on. */
  reason: string | null;
  /** The one thing that would fix it, when Loki can offer it as a button. */
  action: "connect-github" | null;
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
    .select({
      id: userProjects.id,
      name: userProjects.name,
      gitUrl: userProjects.gitUrl,
      entityId: userProjects.entityProjectId,
    })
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
  const none = (
    reason: string,
    selected: string | null = null,
    action: AnalysisResponse["action"] = null,
    waits: Report["findings"] = [],
  ) => reply({ projects, selected, report: null, advice: null, waits, reason, action });
  if (projects.length === 0) return none("None of your projects has its code on GitHub yet.");

  const asked = new URL(req.url).searchParams.get("project");
  // Nobody chose one yet: the one worked on last, which has something to show.
  // The first by name was a project with no runs at all.
  const newest = async () => {
    const last = await getProjectsLastDispatch(actor.userId).catch(
      (): Record<string, string> => ({}),
    );
    const at = (id: string) => last[rows.find((r) => r.id === id)?.entityId ?? ""] ?? "";
    return [...projects].sort((a, b) => at(b.id).localeCompare(at(a.id)))[0]!;
  };
  const project = asked ? projects.find((p) => p.id === asked) : await newest();
  if (!project) return reply({ error: "That project is not one of yours." }, 404);

  const advise = async (report: Report): Promise<ProjectAdvice> => {
    const computers = knownMachines(await listMachines(actor.userId).catch(() => []), Date.now());
    const prices = loadPriceList();
    return adviseProject({
      project,
      report,
      computers: computers.map((c) => ({
        name: c.name,
        online: c.online,
      })),
      servers: prices.hetzner_cloud,
      pricesReadAt: prices.read_at,
    });
  };

  const key = `${actor.userId}:${project.repo}`;
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS)
    return reply({
      projects,
      selected: project.id,
      report: hit.report,
      advice: await advise(hit.report),
      waits: [],
      reason: null,
      action: null,
    });

  const to = new Date();
  const window = {
    from: new Date(to.getTime() - DAYS * 86_400_000).toISOString(),
    to: to.toISOString(),
  };
  // Half a report is better than none, whichever half cannot be read.
  const runs = await listLedgerRuns(actor.userId, project.name, new Date(window.from)).catch(
    () => [],
  );
  const waits = waitFindings(runs, { from: Date.parse(window.from), to: to.getTime() });

  const token = await getGithubToken(actor.userId);
  if (!token)
    return none(
      "Loki reads this from GitHub, and your account is not connected to GitHub yet.",
      project.id,
      "connect-github",
      waits,
    );

  try {
    const { changes, isPrivate } = await readChanges(githubFetcher(token), project.repo, window);
    const report = analyze(changes, { repo: project.repo, isPrivate, ...window }, waits);
    kept.set(key, { at: Date.now(), report });
    return reply({
      projects,
      selected: project.id,
      report,
      advice: await advise(report),
      waits: [],
      reason: null,
      action: null,
    });
  } catch (e) {
    if (!(e instanceof GithubReadError)) throw e;
    return none(
      e.status === 401
        ? "GitHub stopped accepting the connection Loki has for your account. That happens when it is revoked or replaced. Connect again and this page fills in."
        : e.status === 403 || e.status === 404
          ? "GitHub did not let Loki read this project's runs. Connecting again with access to its organisation usually fixes it."
          : `GitHub answered ${e.status}. Try again in a minute.`,
      project.id,
      e.status === 401 || e.status === 403 || e.status === 404 ? "connect-github" : null,
      waits,
    );
  }
}
