/**
 * A project's plan for a connected AI app: read it, change it. The same page
 * and the same changes as in Loki (prd/project-load, prd/change-plan), so what
 * is decided in one tool is what the next one builds from.
 */
import { loadOpenDecisions } from "@/db/queries/prd-decisions";
import { listPrdItemRevisions, planPlace } from "@/db/queries/prd-item-revisions";
import { answerSuggestion } from "@/db/queries/prd-suggestion-answers";
import { getUserProjects } from "@/db/queries/user-projects";
import { findInjectProject } from "@/lib/inject-project";
import type { PlanChangeAsked, PlanRead, PlanWritten } from "@/lib/mcp/types";
import { decisionKey } from "@/lib/prd/decided";
import { changePlan } from "@/lib/prd/change-plan";
import { listProjectPrds } from "@/lib/prd/load";
import { OWN_PLAN_SLUG } from "@/lib/prd/own-plan";
import { loadProjectPrd } from "@/lib/prd/project-load";
import { projectStateKeys } from "@/lib/project-build-status";

async function projectOf(userId: string, name: string) {
  const project = findInjectProject(await getUserProjects(userId), name);
  if (!project?.entityProjectId) return null;
  const reader = {
    userId,
    ownerId: project.userId,
    projectId: project.entityProjectId,
    gitUrl: project.gitUrl,
  };
  const load = (slug?: string) =>
    loadProjectPrd({
      viewerId: userId,
      ownerId: project.userId,
      project: { id: reader.projectId, name: project.name },
      userProject: project,
      gitUrl: project.gitUrl,
      slug,
    });
  return { project, reader, load };
}

export async function readPlan(
  userId: string,
  name: string,
  want: { plan?: string; item?: string },
): Promise<PlanRead | null> {
  const found = await projectOf(userId, name);
  if (!found) return null;
  const { project, reader, load } = found;
  const [prd, listed, own] = await Promise.all([
    load(want.plan),
    listProjectPrds(project.gitUrl, fetch, { viewerId: userId }).catch(() => []),
    listPrdItemRevisions(planPlace(reader, OWN_PLAN_SLUG)!).catch(() => []),
  ]);
  const plans = own.length > 0 ? [...listed, OWN_PLAN_SLUG] : listed;
  const slug = prd.state === "ready" ? prd.data.slug : null;
  const decisions = await loadOpenDecisions(userId, [
    ...projectStateKeys({ name: project.name, dirPath: project.dirPath, gitUrl: project.gitUrl }),
    ...(slug ? [slug] : []),
  ]).catch(() => []);
  return {
    project: project.name,
    state: prd.state,
    plans,
    data: prd.state === "ready" ? prd.data : null,
    decisions: decisions.map((d) => ({ id: d.key, title: d.title, by: d.by, at: d.at })),
  };
}

export async function writePlan(userId: string, asked: PlanChangeAsked): Promise<PlanWritten> {
  const found = await projectOf(userId, asked.project);
  if (!found) return { ok: false, reason: "no-project" };
  const { project, reader, load } = found;
  let slug = asked.plan;
  if (!slug) {
    const prd = await load();
    if (prd.state === "ready") slug = prd.data.slug;
    else if (prd.state === "no-prd" || prd.state === "no-repository") slug = OWN_PLAN_SLUG;
    else return { ok: false, reason: "refused", why: "The plan could not be read just now." };
  }
  const changed = await changePlan(reader, slug, asked.change);
  if (!changed.ok) return { ok: false, reason: "refused", why: changed.why };
  // The decision it came from has its place now and stops waiting.
  if (asked.decision) {
    const place = planPlace(reader, slug)!;
    await answerSuggestion({
      userId,
      repoPath: place.repoPath,
      slug,
      key: decisionKey(asked.decision),
      answer: "accepted",
    });
  }
  return { ok: true, project: project.name, plan: slug, item: changed.item, said: changed.said };
}
