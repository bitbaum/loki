import { projectTitle } from "@/lib/project-display";
import type { FeedbackRead } from "@/lib/feedback/read-report";
import { and, count, desc, eq, getTableColumns, inArray, isNull, max, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  entities,
  siteFeedback,
  userProjects,
  projectMemberships,
  users,
  type SiteFeedback,
  type NewSiteFeedback,
} from "@/db/schema";
import { FEEDBACK_STATUS, type FeedbackStatus } from "@/lib/constants/statuses";
import { isReportToRead, isStale, waitingCounts } from "@/lib/feedback/waiting";
import { isNearDuplicate } from "@/lib/feedback/ingest-kind";
import { getProjectAccess } from "@/db/queries/project-access";
import { placeScreenshots, screenshotDataUrls } from "@/lib/feedback/screenshots";
import { forgetMedia } from "@/lib/media/r2";

/** Whether a row has screenshots, in the bucket or in the row (lib/feedback/screenshots.ts). */
const hasScreenshotsSql = () => sql<boolean>`(
  (${siteFeedback.screenshotKeys} IS NOT NULL AND jsonb_array_length(${siteFeedback.screenshotKeys}) > 0)
  OR (${siteFeedback.screenshots} IS NOT NULL AND jsonb_array_length(${siteFeedback.screenshots}) > 0)
)`;

export async function insertSiteFeedback(values: NewSiteFeedback): Promise<SiteFeedback | null> {
  const [created] = await db
    .insert(siteFeedback)
    .values(await placeScreenshots(values))
    .returning();
  return created ?? null;
}

/** The row an agent already filed under this retry key, if any. */
export async function findFeedbackByIdempotencyKey(
  projectId: string,
  idempotencyKey: string,
): Promise<SiteFeedback | null> {
  const [row] = await db
    .select()
    .from(siteFeedback)
    .where(
      and(eq(siteFeedback.projectId, projectId), eq(siteFeedback.idempotencyKey, idempotencyKey)),
    )
    .limit(1);
  return row ?? null;
}

/** Insert once per (project, idempotencyKey): a racing retry gets the winner's row. */
export async function insertAgentFeedback(
  values: NewSiteFeedback & { idempotencyKey: string },
): Promise<{ row: SiteFeedback; replayed: boolean } | null> {
  const placed = await placeScreenshots(values);
  const [created] = await db.insert(siteFeedback).values(placed).onConflictDoNothing().returning();
  if (created) return { row: created, replayed: false };
  // A replay: the winner's row keeps its own screenshots; these are nobody's.
  void forgetMedia({ keys: placed.screenshotKeys ?? [] });
  const existing = await findFeedbackByIdempotencyKey(values.projectId, values.idempotencyKey);
  return existing ? { row: existing, replayed: true } : null;
}

/** Link exactly one signed claim to the signed-in reporter. A claim already
 * owned by another account cannot be stolen by replaying its URL. */
export async function claimFeedbackForReporter(
  feedbackId: string,
  reporterUserId: string,
): Promise<"claimed" | "already-claimed" | "missing"> {
  const [claimed] = await db
    .update(siteFeedback)
    .set({ reporterUserId })
    .where(and(eq(siteFeedback.id, feedbackId), sql`${siteFeedback.reporterUserId} IS NULL`))
    .returning({ id: siteFeedback.id });
  if (claimed) return "claimed";
  const [existing] = await db
    .select({ reporterUserId: siteFeedback.reporterUserId })
    .from(siteFeedback)
    .where(eq(siteFeedback.id, feedbackId))
    .limit(1);
  if (!existing) return "missing";
  return existing.reporterUserId === reporterUserId ? "claimed" : "already-claimed";
}

export async function listReporterFeedback(
  reporterUserId: string,
  limit = 200,
): Promise<ReporterFeedbackListItem[]> {
  return reporterRows(eq(siteFeedback.reporterUserId, reporterUserId), limit);
}

/**
 * One report, in the reporter's shape — for the tracking link, which works
 * without an account: the signed link names the report, nothing else.
 */
export async function getReporterFeedbackById(
  feedbackId: string,
): Promise<ReporterFeedbackListItem | null> {
  const [row] = await reporterRows(eq(siteFeedback.id, feedbackId), 1);
  return row ?? null;
}

async function reporterRows(
  where: ReturnType<typeof eq>,
  limit: number,
): Promise<ReporterFeedbackListItem[]> {
  const {
    screenshots: _screenshots,
    screenshotKeys: _keys,
    ...cols
  } = getTableColumns(siteFeedback);
  const rows = await db
    .select({
      ...cols,
      hasScreenshots: sql<boolean>`false`.as("has_screenshots"),
      projectName: entities.name,
      projectTitle: entities.title,
      projectDescription: entities.description,
      // The project's public origin, so the reporter can be sent to look at
      // the page they reported once a fix ships. Stubbed `null` until now,
      // which silently disabled "Check the live page" on the one surface whose
      // reader is the person best placed to confirm the fix.
      liveUrl: sql<string | null>`(
        SELECT ${userProjects.liveUrl} FROM ${userProjects}
        WHERE ${userProjects.entityProjectId} = ${entities.id}
          AND ${userProjects.userId} = ${siteFeedback.userId}
          AND ${userProjects.isActive} = true
        ORDER BY ${userProjects.createdAt} ASC LIMIT 1
      )`.as("live_url"),
      // Whether an agent COULD be launched is the owner's question, never the
      // reporter's — no button on this page dispatches anything.
      runnable: sql<boolean>`false`.as("runnable"),
      // The owner merges everything by hand (auto-ship OFF): a client's
      // "Make it live" is then not theirs to give (lib/feedback/auto-ship.ts).
      projectAutoShip: sql<boolean | null>`(
        SELECT ${userProjects.autoShip} FROM ${userProjects}
        WHERE ${userProjects.entityProjectId} = ${entities.id}
          AND ${userProjects.userId} = ${siteFeedback.userId}
          AND ${userProjects.isActive} = true
        ORDER BY ${userProjects.createdAt} ASC LIMIT 1
      )`.as("project_auto_ship"),
    })
    .from(siteFeedback)
    .innerJoin(entities, eq(siteFeedback.projectId, entities.id))
    .where(where)
    .orderBy(desc(siteFeedback.createdAt))
    .limit(limit);
  // The reporter reads the name a person uses for the project (projectTitle),
  // not its key: "on xhiva-art-refresh-300d…" was what a client saw (2026-10-19).
  return rows.map(({ projectTitle: title, projectDescription: description, ...row }) => ({
    ...row,
    projectName: projectTitle({ name: row.projectName, title, description }),
  }));
}

/**
 * Ingest dedupe: if an OPEN row (new/dispatched — not resolved, not archived)
 * with the same content hash exists for the project, bump its duplicate_count
 * and return its id; the caller then skips the insert. A complaint re-filed
 * AFTER its fix resolved the row is a fresh report (maybe a regression) and
 * gets a new row.
 */
export async function bumpDuplicateFeedback(
  projectId: string,
  contentHash: string,
): Promise<string | null> {
  const [bumped] = await db
    .update(siteFeedback)
    .set({ duplicateCount: sql`${siteFeedback.duplicateCount} + 1` })
    .where(
      and(
        eq(siteFeedback.projectId, projectId),
        eq(siteFeedback.contentHash, contentHash),
        inArray(siteFeedback.status, [FEEDBACK_STATUS.NEW, FEEDBACK_STATUS.DISPATCHED]),
      ),
    )
    .returning({ id: siteFeedback.id });
  return bumped?.id ?? null;
}

/**
 * A near-duplicate of an OPEN request on the same page (lib/feedback/ingest-kind):
 * the second sender follows the first request. Looks only at the project's
 * newest 30 open rows for that page; null when none is close.
 */
export async function bumpNearDuplicateFeedback(
  projectId: string,
  page: string | null,
  text: string,
): Promise<string | null> {
  if (!page) return null;
  const open = await db
    .select({ id: siteFeedback.id, suggestion: siteFeedback.suggestion })
    .from(siteFeedback)
    .where(
      and(
        eq(siteFeedback.projectId, projectId),
        eq(siteFeedback.page, page),
        inArray(siteFeedback.status, [FEEDBACK_STATUS.NEW, FEEDBACK_STATUS.DISPATCHED]),
        sql`(${siteFeedback.source} is null or ${siteFeedback.source} in ('visitor','client','member'))`,
      ),
    )
    .orderBy(desc(siteFeedback.createdAt))
    .limit(30);
  const hit = open.find((r) => isNearDuplicate(r.suggestion, text));
  if (!hit) return null;
  await db
    .update(siteFeedback)
    .set({ duplicateCount: sql`${siteFeedback.duplicateCount} + 1` })
    .where(eq(siteFeedback.id, hit.id));
  return hit.id;
}

/**
 * The same dedupe for a Watch remark, by its key: an OPEN row that started
 * from the same finding on the same page is the row, however the watched
 * steps appended to the suggestion differ this time. Null when none is open —
 * a finding fixed (resolved) or closed (archived) and noticed again is a
 * fresh report, and the widget says so ("it's back").
 */
export async function bumpDuplicateFeedbackByNotice(
  projectId: string,
  noticeKey: string,
): Promise<string | null> {
  const [bumped] = await db
    .update(siteFeedback)
    .set({ duplicateCount: sql`${siteFeedback.duplicateCount} + 1` })
    .where(
      and(
        eq(siteFeedback.projectId, projectId),
        eq(siteFeedback.noticeKey, noticeKey),
        inArray(siteFeedback.status, [FEEDBACK_STATUS.NEW, FEEDBACK_STATUS.DISPATCHED]),
      ),
    )
    .returning({ id: siteFeedback.id });
  return bumped?.id ?? null;
}

/** Inbox row: everything except the screenshot bytes (kept out of list
 *  payloads), plus a flag so the UI can offer the images on demand. */
export type FeedbackListItem = Omit<SiteFeedback, "screenshots" | "screenshotKeys"> & {
  hasScreenshots: boolean;
  /** The person who reported it, when they are a Loki account that claimed
   *  the report — and their role on the project, so the owner can tell a
   *  collaborator's note from a stranger's. Null for anonymous visitors. */
  reporterName?: string | null;
  reporterRole?: string | null;
  /** The project's public URL (user_projects.live_url) — where "Check live"
   *  opens, with the reported path. The reported host is only a fallback. */
  liveUrl: string | null;
  /** The project has somewhere for an agent to work (a folder or a
   *  repository). False = Implement would launch an agent into nothing, so the
   *  row says so instead of letting the run fail later. */
  runnable: boolean;
};

/** Inbox for one project, newest first. Owner-scoped by userId. */
export async function listProjectFeedback(
  userId: string,
  projectId: string,
  limit = 200,
): Promise<FeedbackListItem[]> {
  return db.query.siteFeedback.findMany({
    where: and(eq(siteFeedback.userId, userId), eq(siteFeedback.projectId, projectId)),
    orderBy: [desc(siteFeedback.createdAt)],
    limit,
    columns: { screenshots: false, screenshotKeys: false },
    extras: {
      hasScreenshots: hasScreenshotsSql().as("has_screenshots"),
      liveUrl: sql<string | null>`(
        SELECT ${userProjects.liveUrl} FROM ${userProjects}
        WHERE ${userProjects.entityProjectId} = ${siteFeedback.projectId}
          AND ${userProjects.userId} = ${siteFeedback.userId}
          AND ${userProjects.isActive} = true
        ORDER BY ${userProjects.createdAt} ASC LIMIT 1
      )`.as("live_url"),
      // Same flag the cross-project inbox carries. Without it this surface
      // offered Implement on a project with nowhere for an agent to work and
      // the operator got a 422 toast instead of the sentence telling them to
      // connect a repository — the same row behaving differently in two places.
      runnable: sql<boolean>`EXISTS (
        SELECT 1 FROM ${userProjects}
        WHERE ${userProjects.entityProjectId} = ${siteFeedback.projectId}
          AND ${userProjects.userId} = ${siteFeedback.userId}
          AND ${userProjects.isActive} = true
          AND (${userProjects.dirPath} IS NOT NULL OR ${userProjects.gitUrl} IS NOT NULL)
      )`.as("runnable"),
    },
  });
}

/**
 * The feedback loop in numbers: how much lands, how much ships, and how fast
 * report becomes fix. Median (not avg) via percentile_cont so one slow outlier
 * can't wreck the story. On-demand aggregate — no metrics infrastructure.
 */
export type FeedbackLoopMetrics = {
  total: number;
  open: number;
  resolved: number;
  resolved30d: number;
  /**
   * Reports that were filed away rather than fixed.
   *
   * Counted because without it the page does not add up. `open` is new +
   * dispatched and `resolved` is shipped, so a reader who subtracts is left
   * holding a remainder with no name: prod on 2026-09-20 showed "68 reports ·
   * 29 still open" beside "32 shipped", and 29 + 32 is 61. The missing seven
   * were archived, and nothing on screen said the state existed.
   */
  archived: number;
  medianResolutionHours: number | null;
};

export async function getFeedbackLoopMetrics(
  userId: string,
  projectId?: string,
): Promise<FeedbackLoopMetrics> {
  const where = projectId
    ? and(eq(siteFeedback.userId, userId), eq(siteFeedback.projectId, projectId))
    : eq(siteFeedback.userId, userId);
  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      open: sql<number>`count(*) filter (where ${siteFeedback.status} in (${FEEDBACK_STATUS.NEW}, ${FEEDBACK_STATUS.DISPATCHED}))::int`,
      resolved: sql<number>`count(*) filter (where ${siteFeedback.status} = ${FEEDBACK_STATUS.RESOLVED})::int`,
      resolved30d: sql<number>`count(*) filter (where ${siteFeedback.status} = ${FEEDBACK_STATUS.RESOLVED} and ${siteFeedback.resolvedAt} > now() - interval '30 days')::int`,
      archived: sql<number>`count(*) filter (where ${siteFeedback.status} = ${FEEDBACK_STATUS.ARCHIVED})::int`,
      medianResolutionHours: sql<
        number | null
      >`extract(epoch from percentile_cont(0.5) within group (order by (${siteFeedback.resolvedAt} - ${siteFeedback.createdAt})) filter (where ${siteFeedback.resolvedAt} is not null)) / 3600`,
    })
    .from(siteFeedback)
    .where(where);
  return {
    total: row?.total ?? 0,
    open: row?.open ?? 0,
    resolved: row?.resolved ?? 0,
    resolved30d: row?.resolved30d ?? 0,
    archived: row?.archived ?? 0,
    medianResolutionHours:
      row?.medianResolutionHours != null ? Number(row.medianResolutionHours) : null,
  };
}

/** Operator curation toggle for the public strip — resolved rows only. */
export async function setFeedbackFeatured(
  userId: string,
  id: string,
  featured: boolean,
): Promise<boolean> {
  const [updated] = await db
    .update(siteFeedback)
    .set({ featuredAt: featured ? new Date() : null })
    .where(
      and(
        eq(siteFeedback.id, id),
        eq(siteFeedback.userId, userId),
        eq(siteFeedback.status, FEEDBACK_STATUS.RESOLVED),
      ),
    )
    .returning({ id: siteFeedback.id });
  return !!updated;
}

/** The screenshots for one row (owner-scoped), as data URLs, from the bucket
 *  or the row — the ONLY reader of the screenshots columns. Throws when they
 *  are in the bucket and it cannot be read. */
export async function getFeedbackScreenshots(userId: string, id: string): Promise<string[] | null> {
  const [row] = await db
    .select({ screenshots: siteFeedback.screenshots, screenshotKeys: siteFeedback.screenshotKeys })
    .from(siteFeedback)
    .where(and(eq(siteFeedback.id, id), eq(siteFeedback.userId, userId)))
    .limit(1);
  return row ? screenshotDataUrls(row) : null;
}

/** The kept screenshots of one row (owner-scoped), for reading one of them. */
export async function getFeedbackScreenshotRefs(
  userId: string,
  id: string,
): Promise<{ screenshots: string[] | null; screenshotKeys: string[] | null } | null> {
  const [row] = await db
    .select({ screenshots: siteFeedback.screenshots, screenshotKeys: siteFeedback.screenshotKeys })
    .from(siteFeedback)
    .where(and(eq(siteFeedback.id, id), eq(siteFeedback.userId, userId)))
    .limit(1);
  return row ?? null;
}

/** Cross-project inbox row: the list shape plus which project it belongs to. */
export type UserFeedbackListItem = FeedbackListItem & { projectName: string };
/** A reporter's row: the project's auto-ship switch decides whether a
 *  client's "Make it live" is theirs to give. */
export type ReporterFeedbackListItem = UserFeedbackListItem & { projectAutoShip?: boolean | null };

/**
 * Every project's inbox in one read — the lens behind /feedback. Same
 * screenshots exclusion as the per-project list; the join supplies the project
 * name so the UI never needs a second lookup. Newest first across the fleet.
 */
export async function listUserFeedback(
  userId: string,
  limit = 400,
): Promise<UserFeedbackListItem[]> {
  const {
    screenshots: _screenshots,
    screenshotKeys: _keys,
    ...cols
  } = getTableColumns(siteFeedback);
  return db
    .select({
      ...cols,
      hasScreenshots: hasScreenshotsSql().as("has_screenshots"),
      projectName: entities.name,
      reporterName: sql<string | null>`(
        SELECT COALESCE(${users.name}, ${users.username}) FROM ${users}
        WHERE ${users.id} = ${siteFeedback.reporterUserId}
      )`.as("reporter_name"),
      reporterRole: sql<string | null>`(
        SELECT ${projectMemberships.role} FROM ${projectMemberships}
        WHERE ${projectMemberships.projectId} = ${siteFeedback.projectId}
          AND ${projectMemberships.userId} = ${siteFeedback.reporterUserId}
        LIMIT 1
      )`.as("reporter_role"),
      liveUrl: sql<string | null>`(
        SELECT ${userProjects.liveUrl} FROM ${userProjects}
        WHERE ${userProjects.entityProjectId} = ${entities.id}
          AND ${userProjects.userId} = ${siteFeedback.userId}
          AND ${userProjects.isActive} = true
        ORDER BY ${userProjects.createdAt} ASC LIMIT 1
      )`.as("live_url"),
      runnable: sql<boolean>`EXISTS (
        SELECT 1 FROM ${userProjects}
        WHERE ${userProjects.entityProjectId} = ${entities.id}
          AND ${userProjects.userId} = ${siteFeedback.userId}
          AND ${userProjects.isActive} = true
          AND (${userProjects.dirPath} IS NOT NULL OR ${userProjects.gitUrl} IS NOT NULL)
      )`.as("runnable"),
    })
    .from(siteFeedback)
    .innerJoin(entities, eq(siteFeedback.projectId, entities.id))
    .where(
      sql`(${siteFeedback.userId} = ${userId} OR EXISTS (
        SELECT 1 FROM ${projectMemberships}
        WHERE ${projectMemberships.projectId} = ${siteFeedback.projectId}
          AND ${projectMemberships.userId} = ${userId}
          AND ${projectMemberships.role} = 'editor'
      ))`,
    )
    .orderBy(desc(siteFeedback.createdAt))
    .limit(limit);
}

export type ProjectFeedbackSummary = {
  projectId: string;
  projectName: string;
  newCount: number;
  /** new + dispatched — what the Control strip keys on so a project doesn't
   *  vanish mid-watch the moment its last NEW item is implemented. */
  openCount: number;
  /** New reports older than STALE_DAYS: offered for archive, never counted as waiting. */
  staleCount: number;
  latestAt: string;
};

/** One report waiting for the owner, as the Home list shows it. */
export type WaitingReport = {
  id: string;
  projectId: string;
  projectName: string;
  text: string;
  page: string | null;
  source: string | null;
  createdAt: string;
  /** Older than STALE_DAYS: shown under "archive?", not counted. */
  stale: boolean;
  /** People who sent the same ask (duplicate_count). */
  people: number;
  /** Pictures came with it (GET /api/feedback/[id]/screenshot). */
  hasPictures: boolean;
  /** Loki's read, when it has one. */
  size: string | null;
  meaning: string | null;
  risk: string | null;
};

/**
 * Fleet-wide lens over the per-project inboxes: projects with NEW feedback,
 * busiest first. Deliberately a QUERY, not a second store — the token binds
 * every row to its project and that stays the only source of truth.
 */
export async function listFeedbackSummary(userId: string): Promise<ProjectFeedbackSummary[]> {
  // OPEN rows (new + dispatched) for presence. NEW-only here made the Control
  // strip's project chip vanish the moment "Implement" flipped its last NEW
  // row to dispatched — exactly while the operator was watching the fix run
  // it promised to show.
  const [rows, waiting] = await Promise.all([
    db
      .select({
        projectId: siteFeedback.projectId,
        projectName: entities.name,
        openCount: count(siteFeedback.id),
        latestAt: max(siteFeedback.createdAt),
      })
      .from(siteFeedback)
      .innerJoin(entities, eq(siteFeedback.projectId, entities.id))
      .where(
        and(
          canReadFeedbackSql(userId),
          inArray(siteFeedback.status, [FEEDBACK_STATUS.NEW, FEEDBACK_STATUS.DISPATCHED]),
        ),
      )
      .groupBy(siteFeedback.projectId, entities.name)
      .orderBy(desc(count(siteFeedback.id)), desc(sql`max(${siteFeedback.createdAt})`)),
    // Waiting = new, filed by a person, with words, fresh: counted by the one
    // rule in lib/feedback/waiting.ts, over the same rows the Home list reads.
    // The count used to be its own SQL filter, which is how "5 to read" stood
    // over a list of three.
    waitingCandidates(userId),
  ]);
  const byProject = new Map<string, typeof waiting>();
  for (const w of waiting) {
    const list = byProject.get(w.projectId);
    if (list) list.push(w);
    else byProject.set(w.projectId, [w]);
  }
  const now = Date.now();
  return rows.map((r) => {
    const counts = waitingCounts(byProject.get(r.projectId) ?? [], now);
    return {
      projectId: r.projectId,
      projectName: r.projectName,
      newCount: counts.fresh,
      openCount: Number(r.openCount),
      staleCount: counts.stale,
      latestAt: (r.latestAt ?? new Date()).toISOString(),
    };
  });
}

/** The reports this person may read: their own projects' and those they edit. */
const canReadFeedbackSql = (userId: string) => sql`(${siteFeedback.userId} = ${userId} OR EXISTS (
  SELECT 1 FROM ${projectMemberships}
  WHERE ${projectMemberships.projectId} = ${siteFeedback.projectId}
    AND ${projectMemberships.userId} = ${userId}
    AND ${projectMemberships.role} = 'editor'
))`;

/** How much of a report's text a list carries: enough to decide on. */
const WAITING_TEXT_MAX = 4000;
/** A ceiling on one read. Newest first, so what is cut off is the oldest of
 *  the stale rows, which are offered for archive and never counted. */
const WAITING_SCAN_MAX = 2000;

/**
 * Every NEW report filed by a person on a project this user may read, newest
 * first, with what `isReportToRead` looks at. The count and the list are both
 * made from this, then filtered by that one rule. The text is cut in SQL: a
 * report can be pages long and only its start is shown.
 */
async function waitingCandidates(userId: string) {
  return db
    .select({
      id: siteFeedback.id,
      projectId: siteFeedback.projectId,
      projectName: entities.name,
      // Enough to judge whether it is a test; the rows that are shown get all of it.
      text: sql<string>`left(${siteFeedback.suggestion}, 400)`,
      page: siteFeedback.page,
      source: siteFeedback.source,
      createdAt: siteFeedback.createdAt,
      people: siteFeedback.duplicateCount,
      userAgent: siteFeedback.userAgent,
      reporterUserId: siteFeedback.reporterUserId,
      ownerUserId: siteFeedback.userId,
      read: siteFeedback.read,
    })
    .from(siteFeedback)
    .innerJoin(entities, eq(siteFeedback.projectId, entities.id))
    .where(
      and(
        canReadFeedbackSql(userId),
        eq(siteFeedback.status, FEEDBACK_STATUS.NEW),
        sql`(${siteFeedback.source} is null or ${siteFeedback.source} in ('visitor','client','member'))`,
      ),
    )
    .orderBy(desc(siteFeedback.createdAt))
    .limit(WAITING_SCAN_MAX);
}

const clipText = (text: string) =>
  text.length > WAITING_TEXT_MAX ? `${text.slice(0, WAITING_TEXT_MAX)}…` : text;

/**
 * The reports waiting for the owner, one row each, fresh first — the Home
 * list. Same rows, same rule and same access as the summary's count
 * (waitingCandidates, lib/feedback/waiting.ts).
 */
export async function listWaitingReports(userId: string, limit = 40): Promise<WaitingReport[]> {
  const rows = (await waitingCandidates(userId)).filter(isReportToRead).slice(0, limit);
  const now = Date.now();
  const bodies = new Map(
    rows.length === 0
      ? []
      : (
          await db
            .select({
              id: siteFeedback.id,
              text: sql<string>`left(${siteFeedback.suggestion}, ${sql.raw(String(WAITING_TEXT_MAX + 1))})`,
              hasPictures: hasScreenshotsSql(),
            })
            .from(siteFeedback)
            .where(
              inArray(
                siteFeedback.id,
                rows.map((r) => r.id),
              ),
            )
        ).map((b) => [b.id, b] as const),
  );
  return rows.map((r) => ({
    id: r.id,
    projectId: r.projectId,
    projectName: r.projectName,
    text: clipText(bodies.get(r.id)?.text ?? r.text),
    hasPictures: bodies.get(r.id)?.hasPictures ?? false,
    page: r.page,
    source: r.source,
    createdAt: r.createdAt.toISOString(),
    stale: isStale(r.createdAt, now),
    people: r.people,
    size: r.read?.size ?? null,
    meaning: r.read?.meaning ?? null,
    risk: r.read?.risk ?? null,
  }));
}

/** Feedback plus its registered worker project. An entity alone cannot execute work. */
export async function getFeedbackWithProject(
  actorUserId: string,
  id: string,
): Promise<{
  feedback: SiteFeedback;
  projectName: string;
  userProjectId: string | null;
  agentPref: string | null;
  /** The project's public site, when it has one (null = not deployed). */
  liveUrl: string | null;
  /** A folder or a repository — somewhere for the agent to work. */
  hasWorkspace: boolean;
  ownerUserId: string;
  canEdit: boolean;
} | null> {
  const [identity] = await db
    .select({ projectId: siteFeedback.projectId })
    .from(siteFeedback)
    .where(eq(siteFeedback.id, id))
    .limit(1);
  if (!identity) return null;
  const access = await getProjectAccess(actorUserId, identity.projectId);
  if (!access) return null;
  const [row] = await db
    .select({
      feedback: siteFeedback,
      projectName: entities.name,
      userProjectName: userProjects.name,
      userProjectId: userProjects.id,
      agentPref: userProjects.agentPref,
      liveUrl: userProjects.liveUrl,
      hasWorkspace: sql<boolean>`(${userProjects.dirPath} IS NOT NULL OR ${userProjects.gitUrl} IS NOT NULL)`,
    })
    .from(siteFeedback)
    .innerJoin(entities, eq(siteFeedback.projectId, entities.id))
    .leftJoin(
      userProjects,
      and(
        eq(userProjects.entityProjectId, siteFeedback.projectId),
        eq(userProjects.userId, access.ownerUserId),
        eq(userProjects.isActive, true),
      ),
    )
    .where(and(eq(siteFeedback.id, id), eq(siteFeedback.userId, access.ownerUserId)))
    .limit(1);
  if (!row) return null;
  // The name is display/transport context; dispatch addresses feedback.projectId.
  return {
    feedback: row.feedback,
    projectName: row.userProjectName ?? row.projectName,
    userProjectId: row.userProjectId,
    agentPref: row.agentPref ?? null,
    liveUrl: row.liveUrl ?? null,
    hasWorkspace: row.hasWorkspace === true,
    ownerUserId: access.ownerUserId,
    canEdit: access.canEdit,
  };
}

/**
 * Bulk NEW→dispatched with run linkage — used when a digester DISPATCH_PROMPT
 * executes, so close-the-loop can auto-resolve the clustered items when the
 * run succeeds. Only rows still 'new' flip (an item the operator triaged in
 * the meantime is not clobbered).
 */
export async function markFeedbackDispatchedBulk(
  userId: string,
  ids: string[],
  runId?: string,
): Promise<number> {
  if (ids.length === 0) return 0;
  const rows = await db
    .update(siteFeedback)
    .set({
      status: FEEDBACK_STATUS.DISPATCHED,
      requiresReview: false,
      ...(runId ? { dispatchedRunId: runId } : {}),
    })
    .where(
      and(
        eq(siteFeedback.userId, userId),
        inArray(siteFeedback.id, ids),
        eq(siteFeedback.status, FEEDBACK_STATUS.NEW),
      ),
    )
    .returning({ id: siteFeedback.id });
  return rows.length;
}

/** Loki's read of the report (lib/feedback/read-report), written once. */
export async function setFeedbackRead(
  ownerUserId: string,
  id: string,
  read: FeedbackRead,
): Promise<void> {
  await db
    .update(siteFeedback)
    .set({ read })
    .where(and(eq(siteFeedback.id, id), eq(siteFeedback.userId, ownerUserId)));
}

/** Status transition (triage). Ownership enforced via userId in the WHERE. */
export async function setFeedbackStatus(
  userId: string,
  id: string,
  status: FeedbackStatus,
  dispatchedRunId?: string,
): Promise<SiteFeedback | null> {
  const [updated] = await db
    .update(siteFeedback)
    .set({
      status,
      ...(status === FEEDBACK_STATUS.DISPATCHED ? { requiresReview: false } : {}),
      ...(dispatchedRunId ? { dispatchedRunId } : {}),
      // Resolution evidence: stamp when the row resolves, clear on reopen so a
      // re-resolved row never shows a stale date.
      resolvedAt:
        status === FEEDBACK_STATUS.RESOLVED
          ? new Date()
          : status === FEEDBACK_STATUS.NEW
            ? null
            : undefined,
      // A person's own archive carries no reason; the night's does (below).
      // Either way a reopened row starts clean.
      archiveReason: status === FEEDBACK_STATUS.ARCHIVED ? undefined : null,
    })
    .where(and(eq(siteFeedback.id, id), eq(siteFeedback.userId, userId)))
    .returning();
  return updated ?? null;
}

/** File rows away with the sentence that explains it on the row. Only rows
 *  still `new` move: a row a person started or finished since is theirs. */
export async function archiveFeedbackWithReason(
  userId: string,
  ids: string[],
  reason: string,
): Promise<number> {
  if (ids.length === 0) return 0;
  const rows = await db
    .update(siteFeedback)
    .set({ status: FEEDBACK_STATUS.ARCHIVED, archiveReason: reason })
    .where(
      and(
        eq(siteFeedback.userId, userId),
        eq(siteFeedback.status, FEEDBACK_STATUS.NEW),
        inArray(siteFeedback.id, ids),
      ),
    )
    .returning({ id: siteFeedback.id });
  return rows.length;
}

/** The feedback item a run was dispatched for, if it was one. Owner-scoped. */
export async function getFeedbackByRunId(
  userId: string,
  runId: string,
): Promise<SiteFeedback | null> {
  const [row] = await db
    .select()
    .from(siteFeedback)
    .where(and(eq(siteFeedback.userId, userId), eq(siteFeedback.dispatchedRunId, runId)))
    .limit(1);
  return row ?? null;
}

/**
 * One feedback row by id, with no signed-in user — ONLY for callers that
 * already proved a right to it with a signed token (the fix walkthrough).
 */
export async function getFeedbackForTour(
  id: string,
): Promise<{ feedback: SiteFeedback; projectName: string } | null> {
  const [row] = await db
    .select({ feedback: siteFeedback, projectName: entities.name })
    .from(siteFeedback)
    .innerJoin(entities, eq(siteFeedback.projectId, entities.id))
    .where(eq(siteFeedback.id, id))
    .limit(1);
  return row ?? null;
}

/** "Make it live": the change may merge. Idempotent; the first yes is kept. */
export async function approveFeedbackLive(id: string, userId: string): Promise<void> {
  await db
    .update(siteFeedback)
    .set({ liveApprovedAt: new Date(), liveApprovedBy: userId })
    .where(and(eq(siteFeedback.id, id), isNull(siteFeedback.liveApprovedAt)));
}
