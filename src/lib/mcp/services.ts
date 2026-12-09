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
 *   browserTask       → browserTaskPath   (the /fill link the chat's fill_web_form gives too)
 *
 * The only module under lib/mcp that touches the database; the route is its
 * only importer, so the dispatcher and tools stay loadable without one.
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
import type { BookRequest, McpServices } from "@/lib/mcp/types";
import { ORCHESTRATION_ADAPTER_IDS, type AdapterId } from "@/lib/orchestration/contract";

/** A dispatch names an engine only when it is one Loki can launch. */
function engineAdapter(id: string | undefined): AdapterId | undefined {
  if (!id) return undefined;
  return (ORCHESTRATION_ADAPTER_IDS as readonly string[]).includes(id)
    ? (id as AdapterId)
    : undefined;
}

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

export const lokiMcpServices: McpServices = {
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
  dispatch: (userId, project, task, opts) => {
    const adapter = engineAdapter(opts?.adapter);
    return injectPrompt(
      {
        tab: project,
        customPrompt: task,
        notifyOnClose: true,
        session: opts?.session,
        ...(opts?.builderChannel ? { builderChannel: opts.builderChannel } : {}),
        ...(adapter ? { adapter } : {}),
        ...(opts?.model ? { model: opts.model } : {}),
      },
      userId,
    );
  },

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
