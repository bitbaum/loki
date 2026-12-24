/**
 * The projects that need the person: flagged ones (an exposed hole, a broken
 * feature, a dead site) and ones whose agent is blocked. ONE rule, read by
 * Today's verdict and by the Inbox, so a project cannot be flagged on one page
 * and calm on the other. It was written inline in the Today page; the Inbox
 * (redesign PRD 6.3, R8) needed the same list, so it lives here now.
 *
 * Server code: it reads the projects, their agent states and their latest runs.
 */
import { siteDownLine } from "@/lib/site-down";
import { refreshStaleSites } from "@/lib/atlas/refresh";
import { getProjects } from "@/db/queries/projects";
import { getLatestRunsByProjectPaths } from "@/db/queries/orchestration-runs";
import { getProjectStatesByUserId } from "@/db/queries/project-states";
import { getUserProjects } from "@/db/queries/user-projects";
import { PROJECT_ATTR } from "@/config/project-attrs";
import { attentionWords } from "@/lib/attention-words";
import { normalizeTabName } from "@/lib/agent-config";
import { projectAttentionVerdict } from "@/lib/project-attention";
import { projectTitle } from "@/lib/project-display";
import { signalIsLive } from "@/lib/project-signals";
import { hasProjectAttention, isSiteDown } from "@/lib/projects-page-stats";
import type { NeedsYouProject } from "@/lib/needs-you";

type CatalogProjects = Awaited<ReturnType<typeof getUserProjects>>;
type EntityProjects = Awaited<ReturnType<typeof getProjects>>;
type ProjectStates = Awaited<ReturnType<typeof getProjectStatesByUserId>>;
type LatestRuns = Awaited<ReturnType<typeof getLatestRunsByProjectPaths>>;

export type NeedsYouProjectInputs = {
  /** The person's catalogue projects (a folder each). */
  projects: CatalogProjects;
  /** Their entity projects (what /projects/[id] opens). */
  entityProjects: EntityProjects;
  projectStates: ProjectStates;
  /** The latest run per project folder. */
  latestRuns: LatestRuns;
};

const FLAG_KEYS = [
  PROJECT_ATTR.SECURITY_VULNERABILITY,
  PROJECT_ATTR.BROKEN_FEATURES,
  PROJECT_ATTR.DEPLOYMENT_ISSUE,
] as const;

/**
 * Pure: flagged projects first, then blocked ones, one entry per project.
 * A project that is BOTH flagged and blocked is listed once, as flagged: the
 * flag is the operator's own words, where the blocked reason is a health word.
 */
export function computeNeedsYouProjects(input: NeedsYouProjectInputs): NeedsYouProject[] {
  const { projects, entityProjects, projectStates, latestRuns } = input;
  const sessionHealthByTab = new Map(
    projectStates.map((st) => [normalizeTabName(st.projectKey), st.sessionHealth]),
  );

  const sessionAtByTab = new Map(
    projectStates.map((st) => [normalizeTabName(st.projectKey), st.sessionUpdatedAt]),
  );

  /* Read through the SAME rule Control's hero uses (lib/project-attention).
     A blocked agent is present-tense need: someone has to go and unblock it. */
  const blocked: NeedsYouProject[] = projects
    .map((p) => {
      const verdict = projectAttentionVerdict({
        sessionHealth: sessionHealthByTab.get(normalizeTabName(p.name)),
        runHealth: p.dirPath ? latestRuns.get(p.dirPath)?.summary?.health : null,
      });
      return { project: p, verdict };
    })
    .filter(({ verdict }) => verdict.score > 0)
    .map(({ project }) => {
      const run = project.dirPath ? latestRuns.get(project.dirPath) : undefined;
      const payload = run?.payload as { error?: string } | null | undefined;
      return {
        id: project.id,
        name: projectTitle(project),
        // What happened, in words: the verdict decides THAT it needs you,
        // never says what (lib/attention-words).
        reason: attentionWords({
          sessionHealth: sessionHealthByTab.get(normalizeTabName(project.name)),
          runHealth: run?.summary?.health,
          outcome: run?.outcome,
          error: payload?.error,
          blockReason: run?.summary?.["block-reason"],
          next: run?.summary?.next,
        }),
        // Only an ENTITY id resolves at /projects/[id]; a catalogue row without
        // one is named without a link rather than linked to a 404.
        href: project.entityProjectId ? `/projects/${project.entityProjectId}` : null,
        since: (
          run?.finishedAt ??
          run?.startedAt ??
          sessionAtByTab.get(normalizeTabName(project.name)) ??
          null
        )?.toISOString(),
        blockedWork: project.name,
      };
    });

  const flagged: NeedsYouProject[] = entityProjects
    .filter((p) => hasProjectAttention(p))
    .map((p) => {
      // The first live flag's OWN WORDS: the sentence someone wrote is what the
      // operator acts on; a count is a number to go and decode.
      const key = FLAG_KEYS.find((k) => signalIsLive(p.attrMeta, k, p.attrs[k]));
      const siteDown = isSiteDown(p);
      const raw = key ? p.attrs[key] : siteDown ? siteDownLine(p.siteCheck) : "";
      return {
        id: p.id,
        name: projectTitle(p),
        reason: raw.length > 90 ? `${raw.slice(0, 89)}…` : raw,
        fullReason: raw,
        // An exposed hole or a dead site is the morning's first job, ahead of
        // every approval and report (lib/needs-you tiers).
        urgent: key === PROJECT_ATTR.SECURITY_VULNERABILITY || (!key && siteDown),
        href: `/projects/${p.id}`,
        since: key ? (p.attrMeta[key]?.updatedAt ?? null) : (p.siteCheck?.at ?? null),
      };
    });

  const flaggedHrefs = new Set(flagged.map((f) => f.href));
  return [...flagged, ...blocked.filter((b) => !b.href || !flaggedHrefs.has(b.href))];
}

/** The same list for a caller that has not read the projects yet (the Inbox). */
export async function loadNeedsYouProjects(userId: string): Promise<NeedsYouProject[]> {
  refreshStaleSites(userId);
  const [projects, entityProjects, projectStates] = await Promise.all([
    getUserProjects(userId),
    getProjects(userId).catch(() => []),
    getProjectStatesByUserId(userId).catch(() => []),
  ]);
  const dirPaths = projects.map((p) => p.dirPath).filter((d): d is string => Boolean(d));
  const latestRuns = await getLatestRunsByProjectPaths(userId, dirPaths).catch(
    () => new Map() as LatestRuns,
  );
  return computeNeedsYouProjects({ projects, entityProjects, projectStates, latestRuns });
}
