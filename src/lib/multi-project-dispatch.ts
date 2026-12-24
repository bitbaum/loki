/**
 * One task, several projects — the dispatching half.
 *
 * Every project goes through injectPrompt, the same dispatcher /api/inject,
 * Loki chat and the MCP `dispatch` tool use, so a project reached this way is
 * routed, serialised, tracked and announced exactly as if it had been sent on
 * its own. Nothing here decides which builder runs what.
 *
 * Names are resolved BEFORE anything is sent. A coordinated task that reaches
 * two of its three repositories is worse than one that reaches none: the two
 * agents are told a third is handling its part, and nobody is. So an unknown
 * name refuses the whole task, and the refusal lists the names that would
 * have worked — the caller fixes one word instead of guessing. A project with
 * no place for code refuses the whole task for the same reason.
 */
import { ensureUserProjectEntityLinks, getOrgProjects } from "@/db/queries/user-projects";
import { isProjectBusy } from "@/db/queries/orchestration-runs";
import type { RunnerChannel } from "@/db/schema/pending-commands";
import { APP_URL } from "@/config/brand";
import { injectPrompt } from "@/lib/inject-core";
import { refuseWithoutPlace } from "@/lib/no-place-check";
import { isQueuedForLokiCode } from "@/lib/execution-status";
import { tellOwnerQueuedForLoki } from "@/lib/kickoff/queued-for-loki";
import { NO_PLACE_FOR_CODE } from "@/lib/no-place-for-code";
import type { OrangeCatRunOrigin } from "@/lib/integrations/orangecat-run-update";
import type { DispatchSession, WhenBusy } from "@/lib/orchestration/busy-placement";
import type { ORCHESTRATION_ADAPTER_IDS } from "@/lib/orchestration";
import {
  MAX_TASK_LENGTH,
  MAX_TASK_PROJECTS,
  buildProjectTaskPrompt,
  normalizeTaskProjects,
} from "@/lib/multi-dispatch-prompt";

export type ProjectTaskOutcome = {
  project: string;
  ok: boolean;
  /** "direct" = typed into a live session; "queued" = waiting for a builder. */
  mode?: "direct" | "queued";
  runId?: string;
  /** Where the run's live status and track are read (GET, the owner's session or token). */
  statusUrl?: string;
  commandId?: string;
  /** The dispatcher's own sentence when it refused or warned (runner offline). */
  message?: string;
  /** "runner-offline": saved, and no builder is there to take it now. */
  warning?: string;
  /** Behind the project's open run, which `waitingOn` names when it is known. */
  queuedBehind?: boolean;
  waitingOn?: Record<string, unknown>;
  /** Another AI tool than the project's own took it, and why. */
  agentNotice?: string;
  /** Kept, not running: the account has no builder, so a person at Loki starts
   *  it. Not a failure, and there is no run to follow yet. */
  queuedForLoki?: boolean;
};

export type MultiDispatchResult =
  | {
      ok: true;
      status: 200;
      results: ProjectTaskOutcome[];
      sent: number;
      failed: number;
      /** Kept for a person at Loki to start: neither sent nor failed. */
      saved: number;
    }
  | {
      ok: false;
      status: 400 | 404 | 409 | 422;
      error: string;
      unknown?: string[];
      available?: string[];
      /** On 409: the projects that already have an open run. */
      busy?: string[];
      /** On 422: the named projects have no folder and no repository. */
      code?: typeof NO_PLACE_FOR_CODE;
      noPlaceForCode?: string[];
      /** Where the person can put that right. */
      nextUrl?: string;
    };

export type MultiDispatchInput = {
  task: string;
  projects: string[];
  adapter?: (typeof ORCHESTRATION_ADAPTER_IDS)[number];
  /** Push each project's close outcome to the operator's chat. True for any
   *  caller whose person is not watching a Loki tab (OrangeCat, MCP). */
  notifyOnClose?: boolean;
  /** Set when OrangeCat sent the task, so each run reports back there. */
  orangecat?: OrangeCatRunOrigin;
  /** Prefer this builder where a project is not locked to one (inject-core). */
  builderChannel?: RunnerChannel;
  /**
   * Refuse the whole task, with a sentence, when a named project already has
   * an open run, instead of queueing behind it without saying so. For callers
   * whose person is not looking at Control (OrangeCat): they are told, and
   * ask again with `queueIfBusy` when behind-the-run is what they want.
   */
  refuseBusy?: boolean;
  /**
   * What a busy project does with the task when it is not refused: "queue"
   * (the default, behind the open run in the project's own session) or
   * "lane" (a separate agent session in its own worktree, for a one-off that
   * stands apart from the open run). orchestration/busy-placement.ts.
   */
  whenBusy?: WhenBusy;
  /**
   * "fresh": each project gets a one-off session of its own for this task (a
   * new agent in its own worktree, closed when it reports), whether or not
   * the project is busy, and never its shared session (busy-placement.ts).
   */
  session?: DispatchSession;
};

/** Where one run is read: the same address the run card polls. */
export function runStatusUrl(runId: string): string {
  return `${APP_URL}/api/orchestration/runs/${runId}`;
}

/** The refusal a person reads when a project is already at work. */
export function busySentence(busy: string[]): string {
  const names = busy.join(", ");
  return `${names} ${busy.length === 1 ? "is" : "are"} already working on a run. Nothing was sent. Wait for it to finish, or send again saying either to queue it behind the open run or to ask it in a fresh session of its own.`;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

/**
 * What one project answered, from the dispatcher's own answer. Everything
 * that explains a wait is carried: a task behind another run, or on another
 * AI tool, used to come back as a plain "queued".
 */
export function projectTaskOutcome(
  project: string,
  { status, body }: { status: number; body: Record<string, unknown> },
): ProjectTaskOutcome {
  if (isQueuedForLokiCode(body.code)) {
    return {
      project,
      ok: true,
      mode: "queued",
      message: str(body.error),
      queuedForLoki: true,
    };
  }
  const ok = status < 300;
  const runId = str(body.runId);
  const agentNotice = str(body.agentNotice);
  const warning = str(body.warning);
  return {
    project,
    ok,
    mode: body.mode === "queued" ? "queued" : ok ? "direct" : undefined,
    runId,
    ...(runId ? { statusUrl: runStatusUrl(runId) } : {}),
    commandId: str(body.commandId),
    message: str(body.error) ?? str(body.message),
    ...(warning ? { warning } : {}),
    ...(body.queuedBehind === true ? { queuedBehind: true } : {}),
    ...(body.waitingOn && typeof body.waitingOn === "object"
      ? { waitingOn: body.waitingOn as Record<string, unknown> }
      : {}),
    ...(agentNotice ? { agentNotice } : {}),
  };
}

export async function dispatchToProjects(
  input: MultiDispatchInput,
  userId: string,
): Promise<MultiDispatchResult> {
  const task = input.task.trim();
  const requested = normalizeTaskProjects(input.projects);
  if (!task) return { ok: false, status: 400, error: "The task is empty." };
  if (task.length > MAX_TASK_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `The task is ${task.length} characters; the limit is ${MAX_TASK_LENGTH}. Shorten it or split it into two tasks.`,
    };
  }
  if (requested.length === 0) {
    return { ok: false, status: 400, error: "Name at least one project to send the task to." };
  }
  if (requested.length > MAX_TASK_PROJECTS) {
    return {
      ok: false,
      status: 400,
      error: `${requested.length} projects is more than ${MAX_TASK_PROJECTS} at once. Each one starts a whole agent — send the task in two batches.`,
    };
  }

  const [own, team] = await Promise.all([
    ensureUserProjectEntityLinks(userId).catch(() => []),
    getOrgProjects(userId).catch(() => []),
  ]);
  const byKey = new Map<string, (typeof own)[number]>();
  for (const p of [...team, ...own]) byKey.set(p.name.toLowerCase(), p);

  const unknown = requested.filter((name) => !byKey.has(name.toLowerCase()));
  if (unknown.length > 0) {
    const available = [...new Set([...byKey.values()].map((p) => p.name))].sort((a, b) =>
      a.localeCompare(b),
    );
    return {
      ok: false,
      status: 404,
      error: `No project named ${unknown.map((n) => `"${n}"`).join(", ")}. Nothing was sent. Projects you can send to: ${available.join(", ") || "none yet — add one in Loki first"}.`,
      unknown,
      available,
    };
  }

  // Canonical spelling from here on, so the preamble names projects the way
  // the agents and the Control rail do.
  const targets = requested.map((name) => byKey.get(name.toLowerCase())!);
  const canonical = targets.map((p) => p.name);

  const refusals = (
    await Promise.all(
      targets.map(async (project) => ({
        project: project.name,
        refusal: await refuseWithoutPlace(userId, project, { fresh: input.session === "fresh" }),
      })),
    )
  ).flatMap((r) => (r.refusal ? [{ project: r.project, body: r.refusal.body }] : []));
  if (refusals.length > 0) {
    return {
      ok: false,
      status: 422,
      error: [
        ...refusals.map((r) => r.body.error),
        // Named together with a project that could have taken it.
        ...(canonical.length > 1 ? ["Nothing was sent to any of them."] : []),
      ].join(" "),
      code: NO_PLACE_FOR_CODE,
      noPlaceForCode: refusals.map((r) => r.project),
      nextUrl: refusals.length === 1 ? refusals[0].body.nextUrl : `${APP_URL}/projects`,
    };
  }

  // A fresh session never touches the project's open run, so a busy project
  // is no reason to refuse it.
  if (input.refuseBusy && input.session !== "fresh") {
    const flags = await Promise.all(
      canonical.map((project) => isProjectBusy(userId, project).catch(() => false)),
    );
    const busy = canonical.filter((_, i) => flags[i]);
    if (busy.length > 0) {
      return { ok: false, status: 409, error: busySentence(busy), busy };
    }
  }

  const results = await Promise.all(
    canonical.map(async (project): Promise<ProjectTaskOutcome> => {
      try {
        const answer = await injectPrompt(
          {
            tab: project,
            customPrompt: buildProjectTaskPrompt(task, project, canonical),
            adapter: input.adapter,
            notifyOnClose: input.notifyOnClose,
            ...(input.builderChannel ? { builderChannel: input.builderChannel } : {}),
            ...(input.whenBusy ? { whenBusy: input.whenBusy } : {}),
            ...(input.session ? { session: input.session } : {}),
            ...(input.orangecat ? { orangecat: input.orangecat } : {}),
            // One request, so the operator hears of it once, below.
            forLoki: "save",
          },
          userId,
        );
        return projectTaskOutcome(project, answer);
      } catch (err) {
        return {
          project,
          ok: false,
          message: err instanceof Error ? err.message : "Dispatch failed.",
        };
      }
    }),
  );

  const waiting = targets.filter((_, i) => results[i].queuedForLoki);
  await tellOwnerQueuedForLoki(
    userId,
    waiting.map((p) => ({ id: p.entityProjectId, name: p.name })),
  );

  const failed = results.filter((r) => !r.ok).length;
  const saved = waiting.length;
  return {
    ok: true,
    status: 200,
    results,
    sent: results.length - failed - saved,
    failed,
    saved,
  };
}
