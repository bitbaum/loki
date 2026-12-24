/**
 * Project dossier — the SSOT assembly behind the full project page
 * (/projects/[id]): everything a captain (or an agent) needs to answer
 * "what happened, where are we, what's next" for one project, composed
 * entirely from EXISTING sources of truth. No new tables, no parallel state:
 *
 *   Done — user_projects.devLog (the changelog) + orchestration_runs
 *          (outcomes, commits, durations)
 *   Now  — project_states (live runner state) + entity attributes
 *          (mission/status/brief) via getProjectDetail
 *   Next — latest handoff `next:` + linked goals + attrs.next_step
 *
 * Deliberately deterministic — no vector retrieval. pgvector earns its keep
 * for similarity ACROSS projects (fleet-RAG, already injected into
 * dispatches); a single project's dossier is a few KB and must be exact,
 * not similar. getProjectContext uses this same assembly so the page a human
 * reads and the exact context an agent receives cannot drift apart.
 */
import { DATED_CONTEXT_RULE, datedLine, type Dated } from "@/lib/context-packet/dated";
import { cutAtLine } from "@/lib/context-packet/cut";
import { getDataSiteSummary, type DataSiteSummary } from "@/db/queries/sites";
import { listReporterFeedback } from "@/db/queries/site-feedback";
import { attachReporterView } from "@/lib/feedback/attach-reporter-view";
import { resolveProjectDetailWithOrgFallback, type ProjectDetail } from "./projects";
import { db } from "@/db";
import { entities, userProjects } from "@/db/schema";
import { and, eq, ilike } from "drizzle-orm";
import { getProjectStateForProject } from "./project-states";
import { projectStateKeys, runWaits, type RunWait } from "@/lib/project-build-status";
import { explainWaitingStarts } from "./queue-wait";
import { getProjectActivity, type ProjectActivityEvent } from "./activity";
import {
  getProjectOrchestrationRuns,
  getRecentOutcomes,
  type RecentOutcome,
} from "./orchestration-runs";
import { getUserProjectByEntityId } from "./user-projects";
import { cleanDescription } from "@/lib/project-display";
import { factReachesAgent } from "@/lib/project-signals";
import { getProjectShareByToken } from "./project-shares";
import type { UserProject } from "@/db/schema";
import type { orchestrationRuns } from "@/db/schema/orchestration-runs";
import type { ProjectShare } from "@/db/schema/project-shares";
import type { ProjectRole } from "@/db/schema/project-memberships";
import { getProjectAccess } from "./project-access";
import { getUserById } from "./users";
import { getUserPreferences } from "./user-preferences";
import { DEFAULT_TIMEZONE } from "@/lib/constants";
import { effectiveTimeZone } from "@/lib/agent/now-line";
import { ENTITY_TYPE } from "@/lib/constants/statuses";
import { renderOperatingPrinciples } from "@/config/operating-principles";
import { getGithubToken } from "@/lib/github-token";
import { fetchRecentGithubCommits, type RepoCommit } from "@/lib/github-commits";
import { computeProjectHealth, describeProjectHealth } from "@/lib/project-health";
import { getOrangeCatLinksForProject } from "./orangecat-links";
import { PROJECT_ATTR, PROJECT_FIELDS } from "@/config/project-attrs";
import { operatorAddedContextLines } from "@/lib/project-custom-context";
import type { OrangeCatEntityLink } from "@/db/schema";
import {
  fetchOrangeCatFundingSummary,
  type OrangeCatFundingSummary,
} from "@/lib/integrations/orangecat-funding";

export type ProjectRunRow = typeof orchestrationRuns.$inferSelect;

export type ProjectDossier = {
  detail: ProjectDetail;
  ownerId: string;
  /** Viewer is an org peer, not the owner — page renders read-only. */
  readonly: boolean;
  /** How the viewer reaches the project: "owner", their member role, or null
   *  for an org teammate with no seat of their own. Named in the header so a
   *  Builder is not told the project is "view only". */
  viewerRole: "owner" | ProjectRole | null;
  /** The viewer is the client: their changes waiting for "Make it live". */
  viewerReady: { id: string; suggestion: string }[];
  /** The owner by name, for a member's guide ("George sees it first"). */
  ownerName: string | null;
  /** Project editor capability is narrower than ownership: editors can work
   * feedback without changing billing, identity, or membership. */
  canEditFeedback: boolean;
  state: Awaited<ReturnType<typeof getProjectStateForProject>> | null;
  activity: ProjectActivityEvent[];
  runs: ProjectRunRow[];
  /** Why its runs that have not started wait, by run id. */
  waits?: Record<string, RunWait>;
  outcomes: RecentOutcome[];
  /** The runtime row (devLog lives on detail; this adds gitUrl/dirPath/OC link). */
  userProject: UserProject | null;
  /** The site this project IS, when it is a data site (ADR-0001): state and versions. */
  dataSite: DataSiteSummary | null;
  /** Typed public/economic edges into OrangeCat. */
  orangecatLinks: OrangeCatEntityLink[];
  orangecatFunding: OrangeCatFundingSummary | null;
  /** Recent repo commits — evidence of real work even when no Loki run
   *  produced it. null when the project has no GitHub repo or no linked token. */
  commits: RepoCommit[] | null;
  /** Wall-clock at build time — the ONE `now` the render uses to age handoffs
   *  and run outcomes, so components stay pure (no Date.now() in render). */
  builtAtMs: number;
  /** The viewer's saved time zone: the clock every date in the packet is on.
   *  Absent: the product's own. */
  timeZone?: string;
};

export type SharedProjectDossier = {
  dossier: ProjectDossier;
  share: ProjectShare;
};

export async function getProjectDossier(
  viewerUserId: string,
  projectId: string,
): Promise<ProjectDossier | null> {
  const resolved = await resolveProjectDetailWithOrgFallback(viewerUserId, projectId);
  if (!resolved) return null;
  const { detail, ownerId, canEdit } = resolved;
  const access =
    ownerId === viewerUserId
      ? null
      : await getProjectAccess(viewerUserId, projectId).catch(() => null);
  const viewerRole = ownerId === viewerUserId ? "owner" : (access?.role ?? null);
  // A client's changes written and waiting for their "Make it live" — the
  // reporter's own narrow read, never the owner's (attach-reporter-view.ts).
  const viewerReady =
    access?.role === "client"
      ? (
          await attachReporterView(
            (await listReporterFeedback(viewerUserId).catch(() => [])).filter(
              (f) => f.projectId === projectId,
            ),
          ).catch(() => [])
        )
          .filter((r) => r.status.goLive)
          .map((r) => ({ id: r.id, suggestion: r.suggestion }))
      : [];
  const ownerName =
    viewerRole === "owner"
      ? null
      : (await getUserById(ownerId).catch(() => null))?.name?.trim() || null;
  const projectKey = detail.project.name;

  const [activity, runs, outcomes, userProject, starts, prefs] = await Promise.all([
    getProjectActivity(ownerId, projectKey, { days: 90, limit: 60 }).catch(() => []),
    getProjectOrchestrationRuns(ownerId, projectId, 25).catch(() => []),
    getRecentOutcomes(ownerId, projectKey, { limit: 10 }).catch(() => []),
    getUserProjectByEntityId(ownerId, projectId).catch(() => null),
    explainWaitingStarts(ownerId).catch(() => []),
    getUserPreferences(viewerUserId).catch(() => null),
  ]);
  // After userProject: the runner keys its row by the checkout directory, and
  // only the catalog row knows what that is.
  const state = await getProjectStateForProject(
    ownerId,
    projectId,
    projectStateKeys({
      name: projectKey,
      userProjectName: userProject?.name,
      dirPath: userProject?.dirPath,
      gitUrl: userProject?.gitUrl ?? detail.project.gitUrl,
    }),
  ).catch(() => null);

  const gitUrl = userProject?.gitUrl ?? detail.project.gitUrl;
  const orangecatLinks = userProject
    ? await getOrangeCatLinksForProject(ownerId, userProject.id).catch(() => [])
    : [];
  const fundingLink =
    orangecatLinks.find((link) => link.role === "funding") ??
    orangecatLinks.find((link) => link.role === "public_profile") ??
    orangecatLinks[0];
  const orangecatFunding = await fetchOrangeCatFundingSummary(fundingLink);
  const dataSite = userProject ? await getDataSiteSummary(userProject.id).catch(() => null) : null;
  const commits = gitUrl
    ? await getGithubToken(ownerId)
        .then((token) => (token ? fetchRecentGithubCommits(gitUrl, token) : null))
        .catch(() => null)
    : null;

  return {
    detail,
    ownerId,
    readonly: ownerId !== viewerUserId,
    viewerRole,
    viewerReady,
    ownerName,
    canEditFeedback: canEdit,
    state,
    activity,
    runs,
    waits: runWaits(starts),
    outcomes,
    userProject,
    dataSite,
    orangecatLinks,
    orangecatFunding,
    commits,
    builtAtMs: Date.now(),
    timeZone: effectiveTimeZone(prefs),
  };
}

export async function getProjectDossierByOwner(
  ownerUserId: string,
  projectId: string,
): Promise<ProjectDossier | null> {
  const dossier = await getProjectDossier(ownerUserId, projectId);
  return dossier && dossier.ownerId === ownerUserId ? dossier : null;
}

export async function getProjectDossierByProjectKey(
  ownerUserId: string,
  projectKey: string,
): Promise<ProjectDossier | null> {
  const [project, runtimeProject] = await Promise.all([
    db.query.entities.findFirst({
      where: and(
        eq(entities.userId, ownerUserId),
        eq(entities.type, ENTITY_TYPE.PROJECT),
        ilike(entities.name, projectKey),
      ),
      columns: { id: true },
    }),
    db.query.userProjects.findFirst({
      where: and(eq(userProjects.userId, ownerUserId), ilike(userProjects.name, projectKey)),
      columns: { entityProjectId: true },
    }),
  ]);
  const projectId = project?.id ?? runtimeProject?.entityProjectId;
  return projectId ? getProjectDossierByOwner(ownerUserId, projectId) : null;
}

export async function getSharedProjectDossier(token: string): Promise<SharedProjectDossier | null> {
  const share = await getProjectShareByToken(token);
  if (!share) return null;
  const dossier = await getProjectDossierByOwner(share.userId, share.projectId);
  return dossier ? { dossier, share } : null;
}

/** The most one dispatch pays for its project context. */
const DOSSIER_MAX_CHARS = 9000;

export function renderProjectDossierForAgent(dossier: ProjectDossier): string {
  const { detail, userProject, state } = dossier;
  const attrs = detail.attrs;
  const latest = [...(detail.devLog ?? [])].reverse()[0] ?? null;
  const resources = (detail.resources ?? [])
    .filter((r) => r.title?.trim() || r.url?.trim() || r.notes?.trim())
    .slice(0, 16);
  const goals = detail.linkedGoals.slice(0, 8);
  const recentRuns = dossier.runs.slice(0, 8);

  const lines: string[] = [
    renderOperatingPrinciples(),
    `# Project dossier: ${detail.project.name}`,
  ];

  // cleanDescription filters the bulk-import placeholder ("Local repository
  // imported from loki-ui") — feeding that to agents as the project
  // "Brief" was context poison, visible verbatim in every dispatched prompt.
  const description = cleanDescription(detail.project.description);
  if (description) lines.push(`Brief: ${description}`);

  // Derived, traceable health — replaces the hand-typed attrs.maturity score.
  const health = describeProjectHealth(
    computeProjectHealth({
      description: detail.project.description,
      gitUrl: userProject?.gitUrl ?? detail.project.gitUrl,
      dirPath: userProject?.dirPath,
      liveUrl: userProject?.liveUrl,
      attrs,
      attrMeta: detail.attrMeta,
    }),
  );

  // Rows come from the field registry (config/project-attrs.ts), in its order,
  // so what an agent reads is described in exactly one place. Only the two rows
  // that are not attr-backed stay bespoke: Health is computed, and Operator
  // notes live on user_projects rather than in the attributes table.
  // Each attr-backed row carries its dates (redesign PRD R21.1): when it was
  // changed, when it was reviewed, and "may be stale" when neither is recent.
  const now = Date.now();
  const timeZone = dossier.timeZone ?? DEFAULT_TIMEZONE;
  const dates = new Map<string, Dated>();
  const profile: Array<[string, string | undefined | null]> = [];
  for (const field of PROJECT_FIELDS) {
    if (!field.inAgentDossier) continue;
    const raw =
      field.key === PROJECT_ATTR.STACK ? (attrs.stack ?? userProject?.stack) : attrs[field.key];
    // An imported snapshot or a retired sentence is not a fact to build from.
    const value = factReachesAgent(raw, detail.attrMeta?.[field.key]?.source ?? null) ? raw : null;
    profile.push([field.dossierLabel ?? field.label, value]);
    const meta = detail.attrMeta?.[field.key];
    // The stack may come from the project row, which has no date of its own.
    if (meta && attrs[field.key] !== undefined)
      dates.set(field.dossierLabel ?? field.label, {
        changedAt: meta.updatedAt,
        reviewedAt: meta.reviewedAt ?? null,
      });
    if (field.key === PROJECT_ATTR.STATUS) profile.push(["Health", health]);
  }
  profile.push(["Operator notes", userProject?.notes]);
  const filledProfile = profile.filter(([, value]) => value?.trim()) as Array<[string, string]>;
  if (filledProfile.length > 0) {
    lines.push("## Profile");
    lines.push(DATED_CONTEXT_RULE);
    for (const [label, value] of filledProfile) {
      const dated = dates.get(label);
      // Health is computed now, and operator notes carry no date of their own.
      lines.push(dated ? datedLine(label, value, dated, now, timeZone) : `- ${label}: ${value}`);
    }
  }

  // Fields the operator added themselves. See lib/project-custom-context.ts
  // for why only unregistered keys qualify.
  const fieldDates = Object.fromEntries(
    Object.entries(detail.attrMeta ?? {}).map(([key, meta]): [string, Dated] => [
      key,
      { changedAt: meta.updatedAt, reviewedAt: meta.reviewedAt ?? null },
    ]),
  );
  lines.push(...operatorAddedContextLines(attrs, fieldDates, now, timeZone));

  if (state) {
    lines.push("## Runtime");
    lines.push(`- Agent running: ${state.agentRunning ? "yes" : "no"}`);
    if (state.sessionStatus) lines.push(`- Session status: ${state.sessionStatus}`);
    if (state.currentPromptLabel) lines.push(`- Current prompt: ${state.currentPromptLabel}`);
    if (state.sessionUpdatedAt)
      lines.push(`- Last handoff: ${state.sessionUpdatedAt.toISOString()}`);
  }

  if (latest) {
    lines.push("## Latest handoff");
    if (latest.done) lines.push(`- Done: ${latest.done}`);
    if (latest.next) lines.push(`- Next: ${latest.next}`);
    if (latest.tests) lines.push(`- Tests: ${latest.tests}`);
    if (latest.todos) lines.push(`- TODOs: ${latest.todos}`);
    if (latest.health) lines.push(`- Health: ${latest.health}`);
  }

  if (goals.length > 0) {
    lines.push("## Active roadmap");
    for (const goal of goals) {
      const milestones = Array.isArray(goal.milestones)
        ? goal.milestones
            .filter((m) => !m.done)
            .slice(0, 3)
            .map((m) => m.title)
            .join("; ")
        : "";
      lines.push(
        `- ${goal.title}${typeof goal.progress === "number" ? ` (${goal.progress}%)` : ""}${milestones ? ` — next: ${milestones}` : ""}`,
      );
    }
  }

  if (resources.length > 0) {
    lines.push("## Resources");
    for (const r of resources) {
      if (r.kind === "credential" || r.sensitivity === "credential" || r.sensitivity === "secret") {
        lines.push(
          `- ${r.title} (${r.sensitivity ?? r.kind} reference; do not expose secret values)${r.notes ? ` — ${r.notes}` : ""}`,
        );
      } else {
        const meta = [r.kind, r.visibility ?? "private", r.sensitivity ?? "normal", r.url, r.notes]
          .filter(Boolean)
          .join(" — ");
        lines.push(`- ${r.title}${meta ? ` (${meta})` : ""}`);
      }
    }
  }

  if (dossier.commits?.length) {
    lines.push("## Recent repo commits");
    for (const c of dossier.commits.slice(0, 8)) {
      lines.push(`- ${new Date(c.atMs).toISOString().slice(0, 10)} ${c.sha}: ${c.message}`);
    }
  }

  if (recentRuns.length > 0) {
    lines.push("## Recent run outcomes");
    for (const run of recentRuns) {
      lines.push(`- ${run.startedAt.toISOString()}: ${run.intent} — ${run.outcome ?? run.state}`);
    }
  }

  return cutAtLine(lines.join("\n"), DOSSIER_MAX_CHARS);
}
