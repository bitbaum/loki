/**
 * A Claude run refused at a MODEL's usage limit: say so, or send it again on
 * Sonnet — never hang, never switch a model the caller asked for.
 *
 * 2026-12-07 (DLE-27): every owner inject nobody pinned started on the
 * strongest model, Fable. Fable's weekly limit was spent; the builder
 * refused Solon's 11:41 run with "claude cannot generate because its usage
 * limit is exhausted. Switch this project to a provider…", which is wrong
 * twice over — Claude itself could answer on Sonnet, and the caller (an
 * agent posting to /api/inject with a token) was told nothing at all, since
 * the refusal only reached the run row. The owner default is Sonnet now
 * (lib/session-model); this covers what is still on Opus or Fable:
 *
 *   - no model was asked for (a project's stored choice, the owner default
 *     set to something stronger): sent again ONCE on Sonnet, the same
 *     request in the same kind of session, and the first run says so;
 *   - a model asked for by name: refused, the limit named, the way on said.
 *     Switching it behind the caller's back would answer a question they did
 *     not ask.
 *
 * Sonnet and Haiku at their limit are Claude out of quota: the provider
 * failover (project-retry, auto-reimplement) answers that, not this.
 */
import { looksLikeAgentCapacityIssue } from "@/lib/agent-resolution";
import { DEFAULT_CLAUDE_MODEL } from "@/lib/agents/claude-models";

export const MODEL_LIMIT_CODE = "model-limit";

type RunLike = {
  adapter?: string | null;
  payload?: {
    model?: string;
    modelSource?: string;
    modelFallbackFrom?: string;
    modelFallbackTo?: string;
  } | null;
};

export type ModelLimitDecision =
  | { kind: "none" }
  | { kind: "refuse"; family: string; reason: string }
  | { kind: "fallback"; family: string; to: string; reason: string };

/** "fable", "opus[1m]", "claude-opus-5-5" → "opus"; anything else → null. */
export function claudeModelFamily(model: string | null | undefined): string | null {
  const m = model?.trim().toLowerCase();
  if (!m) return null;
  return /(?:^|-)(fable|mythos|opus|sonnet|haiku)(?:$|[-[])/.exec(m)?.[1] ?? null;
}

const label = (family: string) => family[0]!.toUpperCase() + family.slice(1);

/** Pure: what a refused run's model says about the next step. */
export function decideModelLimit(
  error: string | null | undefined,
  run: RunLike | null,
): ModelLimitDecision {
  if (!run || !error) return { kind: "none" };
  if ((run.adapter ?? "claude") !== "claude") return { kind: "none" };
  if (!looksLikeAgentCapacityIssue(error)) return { kind: "none" };
  const family = claudeModelFamily(run.payload?.model);
  // Unknown model, or Claude's everyday ones: this is the provider's limit.
  if (!family || family === "sonnet" || family === "haiku") return { kind: "none" };
  const name = label(family);
  if (run.payload?.modelSource === "asked") {
    return {
      kind: "refuse",
      family,
      reason:
        `Claude's ${name} usage limit is reached, so this run never started. ` +
        `It asked for "${run.payload.model}" by name, so Loki did not switch models: ` +
        `send it again with model "${DEFAULT_CLAUDE_MODEL}" (or with no model), or wait for the ${name} limit to reset.`,
    };
  }
  // The second attempt is never sent again: Sonnet at its limit is Claude's.
  if (run.payload?.modelFallbackFrom || run.payload?.modelFallbackTo) return { kind: "none" };
  return {
    kind: "fallback",
    family,
    to: DEFAULT_CLAUDE_MODEL,
    reason:
      `Claude's ${name} usage limit is reached, so this run never started. ` +
      `No model was asked for, so Loki sent the same request again on ${label(DEFAULT_CLAUDE_MODEL)}.`,
  };
}

/**
 * Send a refused run again on the fallback model. Never throws; the first
 * run is already closed. Returns the new run's id, or the reason it could not.
 */
export async function sendAgainOnFallbackModel(
  userId: string,
  failedRunId: string,
  to: string,
  fromModel: string,
): Promise<{ ok: true; runId: string | null } | { ok: false; error: string }> {
  try {
    const { getOrchestrationRunById, mergeRunPayload } =
      await import("@/db/queries/orchestration-runs");
    const { getProjectCore } = await import("@/db/queries/projects");
    const { lastPromptFor } = await import("@/lib/project-retry");
    const { injectPrompt } = await import("@/lib/inject-core");
    const run = await getOrchestrationRunById(userId, failedRunId);
    const project = run?.projectId ? await getProjectCore(userId, run.projectId) : null;
    const prompt = run ? await lastPromptFor(userId, run.id) : null;
    const fail = async (error: string) => {
      await mergeRunPayload(failedRunId, { modelFallbackError: error }).catch(() => false);
      return { ok: false as const, error };
    };
    if (!run || !project) return await fail("the project could not be found");
    if (!prompt) return await fail("the original request was not recorded");
    const p = run.payload;
    const channel =
      p?.oneOffChannel === "cloud" || p?.oneOffChannel === "local" ? p.oneOffChannel : undefined;
    const { status, body } = await injectPrompt(
      {
        tab: project.name,
        projectId: run.projectId!,
        allowHostedFallback: false,
        customPrompt: prompt,
        adapter: "claude",
        // Named, so a live session still on the spent model is reopened on
        // Sonnet (the runner's applyModel) instead of typed into again.
        model: to,
        ...(p?.oneOff === true ? { session: "fresh" as const } : {}),
        ...(channel ? { builderChannel: channel } : {}),
        ...(p?.notifyOnClose ? { notifyOnClose: true } : {}),
        ...(p?.conversationId ? { conversationId: p.conversationId } : {}),
        ...(p?.sessionTitle ? { title: p.sessionTitle } : {}),
      },
      userId,
    );
    if (status >= 400 || !body.ok) {
      return await fail(typeof body.error === "string" ? body.error : `refused (${status})`);
    }
    const runId = typeof body.runId === "string" ? body.runId : null;
    if (runId) {
      await mergeRunPayload(runId, {
        priorRunId: failedRunId,
        modelFallbackFrom: fromModel,
        // It was not asked for by the caller: Loki chose it.
        modelSource: "fallback",
        autoRetriedBecause: `Claude's ${fromModel} usage limit was reached`,
      }).catch(() => false);
    }
    await mergeRunPayload(failedRunId, { modelFallbackRunId: runId ?? "" }).catch(() => false);
    return { ok: true, runId };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
