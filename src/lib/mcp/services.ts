/**
 * The real McpServices — each one the function the matching HTTP route calls.
 *
 *   ask               → askLoki            (POST /api/loki)
 *   pendingApprovals  → getPendingActions  (GET  /api/actions/pending)
 *   decide            → decideAction       (POST /api/actions/[id]/decision)
 *   dispatch          → injectPrompt       (POST /api/inject, as the skill calls it)
 *   book              → enqueueAction      (POST /api/actions/propose, as `book` calls it)
 *   projects          → getUserProjects    (the list inject resolves names against)
 *   sessions          → getRuntimeSnapshots (what GET /api/control/open-tabs reads)
 *   readSession       → a peek_tab command  (POST /api/control/peek-tab, then its result)
 *   readHandoffs, writeHandoff → lib/mcp/handoffs (project_states, the kept
 *                       handoffs, and the notes of /api/agents/handoffs)
 *   readPlan, writePlan → lib/mcp/plan (the project's PRD page and its changes)
 *   sites, watchSite  → loadBirthData     (what the website's watch page polls)
 *   startSite         → startFirstSite    (POST /api/first-site)
 *   retrySite         → retryFirstSite    (POST /api/sites/[id]/retry)
 *   changeSite        → startSiteChange   (POST /api/sites/[id]/change)
 *   siteContact       → saveSiteContact   (PUT /api/sites/[id]/contact)
 *   publishSite       → publishSite       (POST /api/sites/[id]/publish)
 *   browserTask       → browserTaskPath   (the /fill link the chat's fill_web_form gives too)
 *
 * With handoffs.ts and plan.ts, the only modules under lib/mcp that touch the database; the
 * route is the only importer, so the dispatcher and tools stay loadable without one.
 */
import { askLoki } from "@/lib/loki-core";
import { injectPrompt } from "@/lib/inject-core";
import { getPendingActions } from "@/db/queries/actions";
import { getUserProjects } from "@/db/queries/user-projects";
import { getProjectsLastDispatch } from "@/db/queries/projects";
import { decideAction } from "@/lib/actions/decide-action";
import { enqueueAction } from "@/lib/actions/enqueue-action";
import { enqueueReport } from "@/lib/actions/enqueue-report";
import { ACTION_TYPE } from "@/lib/constants/statuses";
import { APP_DOMAIN } from "@/config/brand";
import { browserTaskPath, resolveBrowserTask, type BrowserRecipeId } from "@/config/browser-tasks";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { enqueuePendingCommand, getCommandById } from "@/db/queries/pending-commands";
import { after } from "next/server";
import { sitesLokiWroteFor } from "@/db/queries/site-builds";
import { getSiteWithOwner } from "@/db/queries/sites";
import type { Site } from "@/db/schema";
import { loadBirthData } from "@/lib/sites/birth-data";
import { readHandoffs, writeHandoff } from "@/lib/mcp/handoffs";
import { readPlan, writePlan } from "@/lib/mcp/plan";
import {
  hourlyRefusal,
  publishSite,
  retryFirstSite,
  saveSiteContact,
  startFirstSite,
  startSiteChange,
} from "@/lib/sites/first-site";
import type { BookRequest, McpServices, SiteView } from "@/lib/mcp/types";
import { readFleetDevices } from "@/lib/machines/fleet-snapshot";
import { continueInCloud } from "@/lib/continue-in-cloud-run";

/** How long a read waits for a builder to answer, and how often it looks. */
const SESSION_READ_WAIT_MS = 20_000;
const SESSION_READ_POLL_MS = 1_000;

/**
 * The event payload the calendar drain books from — the same fields the
 * Telegram skill's `book` sends. A bare date is an all-day event.
 */
function eventPayload(req: BookRequest): Record<string, unknown> {
  const when = /^\d{4}-\d{2}-\d{2}$/.test(req.start)
    ? { eventDate: req.start, allDay: true }
    : { eventStart: req.start, ...(req.end ? { eventEnd: req.end } : {}) };
  return {
    eventTitle: req.title,
    ...when,
    ...(req.location ? { eventLocation: req.location } : {}),
  };
}

/** How long a look at a site waits for its build, and how often it checks. */
const SITE_WAIT_MS = 20_000;
const SITE_POLL_MS = 2_000;

/** The site, if this account owns it: the rule requireSiteOwner applies to a session. */
async function ownedSite(userId: string, siteId: string): Promise<Site | null> {
  const found = await getSiteWithOwner(siteId);
  return found && found.ownerId === userId && found.site.state !== "deleted" ? found.site : null;
}

async function siteView(userId: string, site: Site): Promise<SiteView> {
  const { site: s, build, canRetry, changesLeft, contact } = await loadBirthData(site, userId);
  const online = s.state === "published" && s.publishedN !== null;
  return {
    id: s.id,
    name: s.name,
    previewUrl: `https://${APP_DOMAIN}${s.previewPath}`,
    publicUrl: s.publicUrl,
    online,
    unpublishedChanges: online && s.previewN !== s.publishedN,
    build: build && {
      status: build.status,
      steps: build.steps.map(({ label, state }) => ({ label, state })),
      error: build.error,
    },
    canRetry,
    changesLeft,
    missingContact: contact?.missing ?? [],
  };
}

const NOT_YOURS = { ok: false, error: "There is no such site on this account." } as const;

export const lokiMcpServices: McpServices = {
  readHandoffs,
  writeHandoff,
  readPlan,
  writePlan,

  sites: async (userId) => {
    const wrote = await sitesLokiWroteFor(userId);
    wrote.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const sites = await Promise.all(wrote.map((w) => ownedSite(userId, w.siteId)));
    return Promise.all(sites.filter((s) => s !== null).map((s) => siteView(userId, s)));
  },

  watchSite: async (userId, siteId) => {
    const deadline = Date.now() + SITE_WAIT_MS;
    for (;;) {
      const site = await ownedSite(userId, siteId);
      if (!site) return null;
      const view = await siteView(userId, site);
      if (view.build?.status !== "running" || Date.now() >= deadline) return view;
      await new Promise((resolve) => setTimeout(resolve, SITE_POLL_MS));
    }
  },

  startSite: async (userId, input) => {
    const tooMany = hourlyRefusal("first-site", userId);
    if (tooMany) return { ok: false, error: tooMany.error };
    const started = await startFirstSite(userId, input);
    if (!started.ok) return { ok: false, error: started.error };
    after(started.run);
    return { ok: true, siteId: started.siteId };
  },

  retrySite: async (userId, siteId) => {
    const site = await ownedSite(userId, siteId);
    if (!site) return NOT_YOURS;
    const tooMany = hourlyRefusal("first-site", userId);
    if (tooMany) return { ok: false, error: tooMany.error };
    const started = await retryFirstSite(userId, site);
    if (!started.ok) return { ok: false, error: started.error };
    after(started.run);
    return { ok: true, siteId };
  },

  changeSite: async (userId, siteId, words) => {
    const site = await ownedSite(userId, siteId);
    if (!site) return NOT_YOURS;
    const tooMany = hourlyRefusal("site-change", userId);
    if (tooMany) return { ok: false, error: tooMany.error };
    const started = await startSiteChange(userId, site, words);
    if (!started.ok) return { ok: false, error: started.error };
    after(started.run);
    return { ok: true, siteId };
  },

  siteContact: async (userId, siteId, contact) => {
    const site = await ownedSite(userId, siteId);
    if (!site) return NOT_YOURS;
    const tooMany = hourlyRefusal("site-change", userId);
    if (tooMany) return { ok: false, error: tooMany.error };
    const saved = await saveSiteContact(userId, site, contact, { keep: true });
    return saved.ok ? { ok: true, siteId } : { ok: false, error: saved.error };
  },

  publishSite: async (userId, siteId) => {
    const site = await ownedSite(userId, siteId);
    if (!site) return NOT_YOURS;
    const published = await publishSite(site);
    return published.ok ? { ok: true, siteId } : { ok: false, error: published.error };
  },

  browserTask: async (_userId, recipe, params) => {
    const task = resolveBrowserTask(recipe, params);
    if (!task) return null;
    const link = `https://${APP_DOMAIN}${browserTaskPath(recipe as BrowserRecipeId, params)}`;
    return { link, title: task.title, button: task.handoff.button };
  },

  ask: (userId, message, { sessionKey, readOnly }) =>
    askLoki(message, { userId, sessionKey, readOnly }),

  pendingApprovals: async (userId) =>
    (await getPendingActions(userId)).map((a) => ({
      id: a.id,
      type: a.type,
      title: a.title,
      description: a.description,
      reasoning: a.reasoning,
      createdAt: a.createdAt,
      expiresAt: a.expiresAt,
    })),

  decide: (userId, actionId, decision, extra) => decideAction(userId, actionId, decision, extra),

  // notifyOnClose: the person is not watching a Loki tab — the outcome has to
  // come to them, exactly as it does for a dispatch asked for in Telegram.
  dispatch: (userId, project, task, opts) =>
    injectPrompt(
      {
        tab: project,
        customPrompt: task,
        notifyOnClose: true,
        session: opts?.session,
        ...(opts?.builderChannel ? { builderChannel: opts.builderChannel } : {}),
        ...(opts?.adapter ? { adapter: opts.adapter } : {}),
        ...(opts?.model ? { model: opts.model } : {}),
      },
      userId,
    ),

  // operatorRequested: the owner asked for this in words, just now, through
  // the app they connected — the per-item card is what they would expect.
  book: async (userId, req) =>
    enqueueReport(
      await enqueueAction(
        userId,
        { type: ACTION_TYPE.CREATE_EVENT, title: req.title, payload: eventPayload(req) },
        { origin: "operator", operatorRequested: true },
      ),
    ),

  sessions: async (userId) =>
    (await getRuntimeSnapshots(userId)).map((snap) => ({
      channel: snap.channel,
      reportedAt: snap.updatedAt ? snap.updatedAt.toISOString() : null,
      tabs: snap.openTabs ?? [],
    })),

  readSession: async (userId, tab, channel) => {
    const id = await enqueuePendingCommand({
      userId,
      type: "peek_tab",
      payload: { tab, ...(channel ? { channel } : {}) },
    });
    const deadline = Date.now() + SESSION_READ_WAIT_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, SESSION_READ_POLL_MS));
      const cmd = await getCommandById(id);
      if (!cmd?.executedAt) continue;
      const result = cmd.result as { ok?: boolean; text?: string; error?: string } | null;
      return result?.ok
        ? { status: "done", content: result.text ?? "" }
        : { status: "error", error: result?.error ?? "The builder could not read the session." };
    }
    return { status: "pending" };
  },

  machines: (userId) => readFleetDevices(userId),

  moveWork: (userId, input) => continueInCloud(userId, input),

  projects: async (userId) => {
    const [projects, lastDispatch] = await Promise.all([
      getUserProjects(userId),
      getProjectsLastDispatch(userId).catch(() => ({}) as Record<string, string>),
    ]);
    return projects.map((p) => ({
      name: p.name,
      description: p.description,
      liveUrl: p.liveUrl,
      builderPref: p.builderPref,
      lastDispatchAt: p.entityProjectId ? (lastDispatch[p.entityProjectId] ?? null) : null,
    }));
  },
};
