import { PILLARS } from "@/lib/register/map";
import { parseGithubRepo } from "@/lib/github-repo-ref";
import { GITHUB_REPO_OWNER } from "@/config/github-owner";
import { PROJECT_ATTR } from "@/config/project-attrs";
import { APP_URL } from "@/config/brand";
import type { DevLogEntry } from "@/db/schema/user-projects";
import { projectHeadline, projectTitle } from "@/lib/project-display";
import type { KnowledgeMap, MapEdge, MapNode } from "./model";

type Owned = { id: string; userId: string; updatedAt: Date };
export type MapInputs = {
  projects: (Owned & {
    entityProjectId: string | null;
    gitUrl?: string | null;
    liveUrl?: string | null;
    name: string;
    description: string | null;
    devLog: DevLogEntry[] | null;
  })[];
  things: (Owned & {
    name: string;
    title: string | null;
    type: string;
    description: string | null;
  })[];
  relations: (Owned & { fromEntityId: string; toEntityId: string; type: string })[];
  goals: (Owned & {
    entityId: string | null;
    title: string;
    description: string | null;
    status: string | null;
    progress: number | null;
  })[];
  attributes?: { userId: string; entityId: string; key: string; value: string }[];
  packages: {
    userId: string;
    projectId: string;
    packageName: string;
    version: string | null;
    observedAt: Date;
  }[];
};

/** Display only ordinary web links; never carry embedded credentials or queries. */
function webLink(value: string | null | undefined): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return;
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return;
  }
}

/** Whitelisted projection: credentials, resources and raw metadata cannot cross. */
export function buildKnowledgeMap(
  userId: string,
  input: MapInputs,
  notices: string[] = [],
  now = new Date(),
): KnowledgeMap {
  const nodes = new Map<string, MapNode>();
  const edges: MapEdge[] = [];
  const ownedThings = new Map(
    input.things.filter((row) => row.userId === userId).map((row) => [row.id, row]),
  );
  const aliases = new Map<string, string>();
  const projects = input.projects.filter((row) => row.userId === userId);
  const projectIds = new Set(projects.map((row) => row.id));
  for (const project of projects) {
    const id = `project:${project.id}`;
    const entity = project.entityProjectId ? ownedThings.get(project.entityProjectId) : undefined;
    if (entity) aliases.set(entity.id, id);
    // Entries append; when timestamps tie, the last report is the newest one.
    const log = [...(project.devLog ?? [])]
      .reverse()
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    const profile = Object.fromEntries(
      (input.attributes ?? [])
        .filter((row) => row.userId === userId && row.entityId === entity?.id)
        .map((row) => [row.key, row.value.trim()]),
    );
    const repo = parseGithubRepo(project.gitUrl);
    const pillar =
      repo?.owner.toLowerCase() === GITHUB_REPO_OWNER.toLowerCase()
        ? PILLARS.find((item) => item.slug === repo.repo.toLowerCase())
        : undefined;
    const roleLabels: Record<string, string> = {
      economic: "Economy & identity",
      execution: "Work & agents",
      governance: "Shared decisions",
    };
    nodes.set(id, {
      id,
      kind: "project",
      ...(pillar
        ? {
            role: {
              label: roleLabels[pillar.layer] ?? pillar.layer,
              description: pillar.role,
              order: PILLARS.indexOf(pillar),
            },
          }
        : {}),
      profile: {
        nextStep: profile[PROJECT_ATTR.NEXT_STEP],
        doneWhen: profile[PROJECT_ATTR.DEFINITION_OF_DONE],
        problem: profile[PROJECT_ATTR.PROBLEM],
        solution: profile[PROJECT_ATTR.SOLUTION],
      },
      name: projectTitle(entity ?? project),
      description: projectHeadline(profile[PROJECT_ATTR.MISSION] || project.description) ?? "",
      href: entity ? `${APP_URL}/projects/${entity.id}` : `${APP_URL}/projects`,
      links: [
        { label: "Repository", href: webLink(project.gitUrl) },
        { label: "Website", href: webLink(project.liveUrl) },
      ].filter((link): link is { label: string; href: string } => !!link.href),
      source: "Project profile",
      updatedAt: project.updatedAt.toISOString(),
      ...(log
        ? { work: { date: log.date, done: log.done, next: log.next, tests: log.tests } }
        : {}),
    });
  }
  for (const entity of ownedThings.values()) {
    if (aliases.has(entity.id)) continue;
    const id = `entity:${entity.id}`;
    aliases.set(entity.id, id);
    nodes.set(id, {
      id,
      name: entity.type === "project" ? projectTitle(entity) : entity.name,
      kind: entity.type,
      description: projectHeadline(entity.description) ?? "",
      source: "Remembered entity",
      updatedAt: entity.updatedAt.toISOString(),
      ...(entity.type === "project" ? { href: `${APP_URL}/projects/${entity.id}` } : {}),
    });
  }
  for (const relation of input.relations) {
    if (relation.userId !== userId) continue;
    const from = aliases.get(relation.fromEntityId),
      to = aliases.get(relation.toEntityId);
    if (!from || !to || from === to) continue;
    edges.push({
      id: `relation:${relation.id}`,
      from,
      to,
      label: relation.type.replace(/_/g, " "),
      source: "Recorded relationship",
      observedAt: relation.updatedAt.toISOString(),
    });
  }
  for (const goal of input.goals) {
    if (goal.userId !== userId || goal.status !== "active") continue;
    const parent = goal.entityId ? aliases.get(goal.entityId) : undefined;
    if (!parent) continue;
    const id = `goal:${goal.id}`;
    nodes.set(id, {
      id,
      name: goal.title,
      kind: "goal",
      description: goal.description ?? "",
      href: `${APP_URL}/goals`,
      source: "Active goal",
      updatedAt: goal.updatedAt.toISOString(),
    });
    edges.push({
      id: `goal-edge:${goal.id}`,
      from: parent,
      to: id,
      label: "working toward",
      detail: `${goal.progress ?? 0}% recorded progress`,
      source: "Goal project link",
      observedAt: goal.updatedAt.toISOString(),
    });
  }
  for (const use of input.packages) {
    if (use.userId !== userId || !projectIds.has(use.projectId)) continue;
    const id = `package:${use.packageName}`;
    if (!nodes.has(id))
      nodes.set(id, {
        id,
        name: use.packageName,
        kind: "package",
        description: "A shared building block observed in your projects.",
        href: `${APP_URL}/packages`,
        source: "Package scan",
        updatedAt: use.observedAt.toISOString(),
      });
    edges.push({
      id: `use:${use.projectId}:${use.packageName}`,
      from: `project:${use.projectId}`,
      to: id,
      label: "built with",
      detail: use.version ?? "Version not recorded",
      source: "Package scan",
      observedAt: use.observedAt.toISOString(),
    });
  }
  return {
    version: 1,
    visibility: "private",
    generatedAt: now.toISOString(),
    nodes: [...nodes.values()],
    edges,
    notices,
  };
}
