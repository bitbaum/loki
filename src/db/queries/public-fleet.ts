// Real data for the public landing hero — replaces the fabricated HOME_HERO_CONSOLE.
//
// TENANT-AGNOSTIC BY CONSTRUCTION. This used to take a userId and serve "the
// OWNER's real fleet (founder dogfooding)" — resolved via getDefaultUser(), so
// every stranger's first sight of Loki was one account's project list, shown
// because of who owned it rather than because anyone agreed to publish it.
// Loki is multi-tenant and the founder is tenant #1, so the hero now reads the
// SHOWCASE tier (owner-consented AND operator-featured) across every account,
// and its numbers are fleet-wide aggregates that identify nobody.
// See ./public-visibility.ts for the tiers and why there are two gates.
//
// It also replaces a hardcoded FLAGSHIPS = ["loki", "orangecat"] ordering — the
// ad-hoc version of "featured", which could only ever name the founder's own
// projects. featured_at is the real thing, and it is per project.
//
// Everything here stays PUBLIC-SAFE: counts + public project names + their
// one-line descriptions + a coarse running/idle dot. No dev-log notes, no task
// text. Honest by construction — `isLive` is true only when an agent is really
// running, so the hero never claims "LIVE" falsely.

import { getShowcaseProjects } from "./user-projects";
import { publicProfileHref } from "@/lib/profile-visibility";
import { publicHeroNote, projectTitle } from "@/lib/project-display";

export type HeroFleetRow = {
  name: string;
  state: "running" | "queued" | "idle";
  note: string;
  /**
   * Who built it. A showcased project belongs to a TENANT, and a homepage that
   * shows their work without saying whose it is reads as "our projects" — which
   * is both untrue and the opposite of the reason to have a showcase. `href` is
   * set only when the owner has a handle to link to; `label` is what to print.
   * Both null = no byline rather than an invented one.
   */
  by: { label: string; href: string | null } | null;
};
export type HeroFleetSnapshot = {
  isLive: boolean;
  projects: HeroFleetRow[];
  metrics: { value: string; label: string }[];
};

/**
 * Fleet-wide counts. Tier 1 of public-visibility: an aggregate identifies
 * nobody, so it needs no consent — and unlike one account's list it grows
 * honestly as Loki gains users, which is the number a visitor actually wants.
 */
/**
 * An agent we are willing to call RUNNING in public.
 *
 * `project_states.agent_running` is a raw boolean that nothing expires: a
 * session killed mid-run — crash, closed laptop, SIGKILL — never clears it. On
 * 2026-09-20 the fleet held 46 rows flagged running and the oldest had not been
 * touched since 13 August, 910 hours earlier; only TWO had moved in the last
 * half hour. So the investor page read "46 agents running" while Control, on
 * the same data, read "0 working" — and this file's own header promises
 * "honest by construction — isLive is true only when an agent is really
 * running, so the hero never claims LIVE falsely".
 *
 * The bound is the one the app already uses for exactly this. OPEN_TURN_TTL_MS
 * is 30 minutes, and its comment records why it exists: without it a dead Codex
 * tab showed "working 61h". Reusing it rather than picking a second number is
 * the point — two definitions of "too old to believe" eventually disagree on
 * screen, and then a reader is right to trust neither.
 */
function isActuallyRunning(now = new Date()) {
  return and(
    eq(projectStates.agentRunning, true),
    gt(projectStates.updatedAt, new Date(now.getTime() - OPEN_TURN_TTL_MS)),
  );
}

async function getFleetWideMetrics(): Promise<{
  projects: number;
  running: number;
  weekRuns: number;
}> {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [[projects], [running], [weekRuns]] = await Promise.all([
    db.select({ value: count() }).from(userProjects).where(eq(userProjects.isActive, true)),
    db.select({ value: count() }).from(projectStates).where(isActuallyRunning()),
    // "Is anything actually happening here?" — the one number that answers it,
    // and the reason this console has three columns rather than two. Counted
    // fleet-wide like the others, so it grows with the product instead of
    // describing one account's week.
    db
      .select({ value: count() })
      .from(orchestrationRuns)
      .where(gte(orchestrationRuns.startedAt, weekAgo)),
  ]);
  return {
    projects: projects?.value ?? 0,
    running: running?.value ?? 0,
    weekRuns: weekRuns?.value ?? 0,
  };
}

/**
 * The byline for a showcased project.
 *
 * Handle first, because @name is the public identity, linked to the profile
 * when its owner made it public (lib/profile-visibility) — being credited AND
 * linked is most of what a tenant gets back for consenting. Display name is the fallback when there is
 * no handle (nothing to link to, so no link). Neither: no byline at all, and
 * never a stand-in label — Anonymous, or some generic phrase for a Loki user —
 * because that is a name we would be inventing for somebody.
 */
function byline(owner: { username: string | null; name: string | null; profilePublic: boolean }) {
  const handle = owner.username?.trim();
  if (handle) return { label: `@${handle}`, href: publicProfileHref(owner) };
  const name = owner.name?.trim();
  return name ? { label: name, href: null } : null;
}

/** A public-safe, real snapshot of the FLEET (not one account) for the hero. */
export async function getHeroFleetSnapshot(): Promise<HeroFleetSnapshot> {
  const [showcase, totals, runningKeys] = await Promise.all([
    getShowcaseProjects(),
    getFleetWideMetrics(),
    db
      .select({ projectKey: projectStates.projectKey })
      .from(projectStates)
      .where(isActuallyRunning())
      .catch(() => [] as { projectKey: string }[]),
  ]);

  // Match a showcased project to a live agent by its canonical key. Cross-tenant
  // now, so compare on the key alone — two tenants may both run "api", and a dot
  // saying "something named api is running" is true either way and names nobody.
  const running = new Set(runningKeys.map((r) => r.projectKey.toLowerCase()));

  const projects: HeroFleetRow[] = showcase.map((p) => ({
    name: projectTitle(p),
    state: running.has(p.name.toLowerCase()) ? "running" : "idle",
    note: publicHeroNote(p.description) ?? "",
    by: byline(p.owner),
  }));

  return {
    isLive: totals.running > 0,
    projects,
    metrics: [
      {
        value: String(totals.projects),
        label: totals.projects === 1 ? "project" : "projects",
      },
      {
        value: String(totals.running),
        label: totals.running === 1 ? "agent running" : "agents running",
      },
      { value: String(totals.weekRuns), label: "tasks this week" },
    ],
  };
}

// ---------------------------------------------------------------------------
// "Shipped thanks to feedback" — the reverse rail of the feedback widget.
// Same doctrine as the hero snapshot: real data, public-safe by construction.
// Raw visitor text NEVER auto-publishes — only rows the operator explicitly
// featured (featured_at, resolved rows only) surface here, excerpted; the
// aggregate counts carry the story even before anything is featured.
// ---------------------------------------------------------------------------

// One import block for drizzle + db + tables, serving BOTH halves of this file.
// ES imports hoist, so the hero above reads them fine; two blocks would have
// meant two `eq`/`db` bindings and a duplicate-identifier error.
import { and, count, desc, eq, gt, gte, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  entities,
  orchestrationRuns,
  projectStates,
  siteFeedback,
  userProjects,
} from "@/db/schema";
import { getFeedbackLoopMetrics } from "./site-feedback";
import { FEEDBACK_STATUS } from "@/lib/constants/statuses";
import { publicFeedbackExcerpt } from "@/lib/feedback/public-excerpt";
// The one definition of "too old to believe" — shared with Control so the
// public number and the operator number can never disagree.
import { OPEN_TURN_TTL_MS } from "@/lib/agent-turns";

export type ShippedFeedbackEntry = {
  excerpt: string;
  page: string | null;
  project: string;
  resolvedAt: string;
};
export type ShippedFeedbackSnapshot = {
  resolvedCount: number;
  medianResolutionHours: number | null;
  entries: ShippedFeedbackEntry[];
};

const STRIP_MAX_ENTRIES = 3;
const EXCERPT_LEN = 140;

export async function getShippedFromFeedbackSnapshot(
  userId: string,
): Promise<ShippedFeedbackSnapshot> {
  const [loop, rows] = await Promise.all([
    getFeedbackLoopMetrics(userId),
    db
      .select({
        suggestion: siteFeedback.suggestion,
        page: siteFeedback.page,
        project: entities.name,
        resolvedAt: siteFeedback.resolvedAt,
      })
      .from(siteFeedback)
      .innerJoin(entities, eq(siteFeedback.projectId, entities.id))
      .where(
        and(
          eq(siteFeedback.userId, userId),
          eq(siteFeedback.status, FEEDBACK_STATUS.RESOLVED),
          isNotNull(siteFeedback.featuredAt),
        ),
      )
      .orderBy(desc(sql`${siteFeedback.featuredAt}`))
      .limit(STRIP_MAX_ENTRIES),
  ]);

  return {
    resolvedCount: loop.resolved,
    medianResolutionHours: loop.medianResolutionHours,
    entries: rows.map((r) => ({
      excerpt: publicFeedbackExcerpt(r.suggestion, EXCERPT_LEN),
      page: r.page,
      project: r.project,
      resolvedAt: (r.resolvedAt ?? new Date()).toISOString(),
    })),
  };
}
