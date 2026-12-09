/**
 * A Claude run refused at a usage limit: say so, or move it — never hang,
 * never switch something the caller asked for by name, never Grok.
 *
 * 2026-12-07 (DLE-27): every owner inject nobody pinned started on the
 * strongest model, Fable. Fable's weekly limit was spent; the builder
 * refused Solon's 11:41 run with "claude cannot generate because its usage
 * limit is exhausted…", and the caller (an agent posting to /api/inject with
 * a token) was told nothing: the refusal only reached the run row. The owner
 * default is Sonnet now (lib/session-model). This decides what a refusal
 * means, by the owner's rule (G, 13:15):
 *
 *   ONE MODEL'S limit (Fable's or Opus's own cap; Claude still answers on
 *   Sonnet) → the same request once more on Sonnet.
 *   CLAUDE'S limit (the shared one: every Claude model is out, Sonnet too)
 *   → the same request on Codex, said loudly: the run that failed names it,
 *   the new run carries reroutedFrom, and the prompt Codex sees opens with a
 *   line saying why it was moved. Never another Claude model, never Grok.
 *
 * TELLING THEM APART. The runner passes the agent's own line ("The agent
 * said: …", pty-runtime capacityFailureFromScreen — a runner restart ships
 * it). Claude Code words them differently:
 *   one model:  "You've reached your Fable limit. … switch models with /model"
 *   all Claude: "Claude usage limit reached. Your limit will reset at 9am",
 *               "5-hour limit reached ∙ resets 3pm", "You've hit your limit"
 * A refusal with no such line (an older runner) is read by the model the run
 * was on: on Fable/Opus it is treated as that model's limit and tried once on
 * Sonnet; if Sonnet is refused too, that IS Claude's limit and the third
 * step is Codex. One wasted Sonnet attempt (~35 s) is the price of never
 * moving work off Claude on a guess. Anything unclear fails loudly.
 *
 * Asked by name (modelSource "asked"): refused, the limit named and the way
 * on said. Switching it would answer a question the caller did not ask.
 */
import { looksLikeAgentCapacityIssue } from "@/lib/agent-resolution";
import { DEFAULT_CLAUDE_MODEL } from "@/lib/agents/claude-models";
import { CLAUDE_FAILOVER_AGENT } from "@/lib/claude-failover";

export const MODEL_LIMIT_CODE = "model-limit";
export const CLAUDE_LIMIT_CODE = "claude-limit";
export {
  CLAUDE_FAILOVER_AGENT,
  CLAUDE_FAILOVER_ORDER,
  type ClaudeFailoverAgent,
} from "@/lib/claude-failover";

type RunLike = {
  adapter?: string | null;
  payload?: {
    model?: string;
    modelSource?: string;
    modelFallbackFrom?: string;
    modelFallbackTo?: string;
    providerFailoverTo?: string;
  } | null;
};

export type ModelLimitDecision =
  | { kind: "none" }
  | { kind: "refuse"; family: string | null; scope: LimitScope; reason: string }
  | { kind: "fallback"; family: string; to: string; reason: string }
  | { kind: "failover"; to: typeof CLAUDE_FAILOVER_AGENT; reason: string; evidence: string };

export type LimitScope = "model" | "claude" | "unknown";

/** "fable", "opus[1m]", "claude-opus-5-5" → "opus"; anything else → null. */
export function claudeModelFamily(model: string | null | undefined): string | null {
  const m = model?.trim().toLowerCase();
  if (!m) return null;
  return /(?:^|-)(fable|mythos|opus|sonnet|haiku)(?:$|[-[])/.exec(m)?.[1] ?? null;
}

const STRONG = new Set(["fable", "mythos", "opus"]);
const label = (family: string) => family[0]!.toUpperCase() + family.slice(1);

/** One model's own cap: Claude Code names the model and offers /model. */
const MODEL_LIMIT_RE = /\breached your (fable|mythos|opus|sonnet|haiku)(?: usage)? limit\b/i;
/** Claude's shared limit: no model named, a reset time, or the plan's windows. */
const CLAUDE_LIMIT_RE =
  /claude(?: ai)? usage limit|hit your (?:usage )?limit|(?:5|five)[- ]hour limit|weekly limit (?:reached|hit)|session limit reached|limit will reset|out of (?:extra )?usage/i;

/**
 * Which limit the refusal names, from the agent's own words when the runner
 * passed them. `family` is the model a per-model refusal names.
 */
export function claudeLimitScope(error: string | null | undefined): {
  scope: LimitScope;
  family: string | null;
} {
  const text = error ?? "";
  const named = MODEL_LIMIT_RE.exec(text)?.[1]?.toLowerCase() ?? null;
  // Sonnet's or Haiku's "own" limit is the shared one in practice.
  if (named && STRONG.has(named)) return { scope: "model", family: named };
  if (named || CLAUDE_LIMIT_RE.test(text)) return { scope: "claude", family: named };
  return { scope: "unknown", family: null };
}

/** Pure: what a refused run's model and the agent's words say to do next. */
export function decideModelLimit(
  error: string | null | undefined,
  run: RunLike | null,
): ModelLimitDecision {
  if (!run || !error) return { kind: "none" };
  if ((run.adapter ?? "claude") !== "claude") return { kind: "none" };
  if (!looksLikeAgentCapacityIssue(error)) return { kind: "none" };
  const p = run.payload ?? {};
  const runFamily = claudeModelFamily(p.model);
  // No model on the run (another account's CLI default): the existing
  // provider failover answers it, as before.
  if (!runFamily) return { kind: "none" };
  if (p.providerFailoverTo) return { kind: "none" };
  const said = claudeLimitScope(error);
  const alreadyOnFallback = Boolean(p.modelFallbackFrom || p.modelFallbackTo);
  // Unknown words: on a strong model, its own cap first; on Sonnet/Haiku (or
  // after Sonnet was tried) there is nothing left on Claude.
  const scope: LimitScope =
    said.scope !== "unknown"
      ? said.scope
      : STRONG.has(runFamily) && !alreadyOnFallback
        ? "model"
        : "claude";
  const family = said.family ?? runFamily;

  if (p.modelSource === "asked") {
    const name = label(family);
    return {
      kind: "refuse",
      family,
      scope,
      reason:
        scope === "model"
          ? `Claude's ${name} usage limit is reached, so this run never started. ` +
            `It asked for "${p.model}" by name, so Loki did not switch models: ` +
            `send it again with model "${DEFAULT_CLAUDE_MODEL}" (or with no model), or wait for the ${name} limit to reset.`
          : `Claude's usage limit is reached — it is shared by every Claude model, Sonnet included — so this run never started. ` +
            `It asked for "${p.model}" by name, so Loki did not move it: send it again with adapter "${CLAUDE_FAILOVER_AGENT}", or wait for Claude's limit to reset.`,
    };
  }
  if (scope === "model" && STRONG.has(family) && !alreadyOnFallback) {
    return {
      kind: "fallback",
      family,
      to: DEFAULT_CLAUDE_MODEL,
      reason:
        `Claude's ${label(family)} usage limit is reached, so this run never started. ` +
        `No model was asked for, so Loki sent the same request again on ${label(DEFAULT_CLAUDE_MODEL)}.`,
    };
  }
  const evidence =
    said.scope === "claude"
      ? "Claude said its usage limit is reached"
      : alreadyOnFallback
        ? `Claude refused on ${label(family)} after ${label(p.modelFallbackFrom ?? "the stronger model")} had already hit its limit`
        : `Claude refused on ${label(runFamily)}, which shares Claude's limit`;
  return {
    kind: "failover",
    to: CLAUDE_FAILOVER_AGENT,
    evidence,
    reason:
      `Claude's usage limit is reached (${evidence}); every Claude model shares it, so this run never started on Claude. ` +
      `Loki moved the same request to Codex.`,
  };
}

/** The first line Codex reads: the switch is said in the session itself. */
export function failoverBanner(evidence: string): string {
  return (
    `[Loki] This task was moved from Claude Code to Codex: Claude's usage limit is reached (${evidence}). ` +
    `Every Claude model shares that limit, so it goes to Codex until it resets. The task follows.`
  );
}

type SendResult = { ok: true; runId: string | null } | { ok: false; error: string };

async function sendAgain(
  userId: string,
  failedRunId: string,
  how: {
    adapter: "claude" | "codex";
    model?: string;
    banner?: string;
    newRunPayload: Record<string, unknown>;
    failedRunKey: "modelFallbackRunId" | "providerFailoverRunId";
    errorKey: "modelFallbackError" | "providerFailoverError";
  },
): Promise<SendResult> {
  const { getOrchestrationRunById, mergeRunPayload } =
    await import("@/db/queries/orchestration-runs");
  const fail = async (error: string) => {
    await mergeRunPayload(failedRunId, { [how.errorKey]: error }).catch(() => false);
    return { ok: false as const, error };
  };
  try {
    const { getProjectCore } = await import("@/db/queries/projects");
    const { lastPromptFor } = await import("@/lib/project-retry");
    const { injectPrompt } = await import("@/lib/inject-core");
    const run = await getOrchestrationRunById(userId, failedRunId);
    const project = run?.projectId ? await getProjectCore(userId, run.projectId) : null;
    const prompt = run ? await lastPromptFor(userId, run.id) : null;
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
        customPrompt: how.banner ? `${how.banner}\n\n${prompt}` : prompt,
        adapter: how.adapter,
        // Named, so a live session still on the spent model is reopened on
        // it (the runner's applyModel) instead of typed into again.
        ...(how.model ? { model: how.model } : {}),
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
      await mergeRunPayload(runId, { priorRunId: failedRunId, ...how.newRunPayload }).catch(
        () => false,
      );
    }
    await mergeRunPayload(failedRunId, { [how.failedRunKey]: runId ?? "" }).catch(() => false);
    return { ok: true, runId };
  } catch (e) {
    return await fail(e instanceof Error ? e.message : String(e));
  }
}

/** One model's limit: the same request once more on `to` (Sonnet). Never throws. */
export async function sendAgainOnFallbackModel(
  userId: string,
  failedRunId: string,
  to: string,
  fromModel: string,
): Promise<SendResult> {
  return sendAgain(userId, failedRunId, {
    adapter: "claude",
    model: to,
    failedRunKey: "modelFallbackRunId",
    errorKey: "modelFallbackError",
    newRunPayload: {
      modelFallbackFrom: fromModel,
      // Not asked for by the caller: Loki chose it.
      modelSource: "fallback",
      autoRetriedBecause: `Claude's ${fromModel} usage limit was reached`,
    },
  });
}

/**
 * Can the Claude failover agent take work for this project right now? Read
 * from the builder's own report (provider-choice). Null = yes; else why not.
 */
export async function failoverBlocker(
  userId: string,
  projectId: string | null,
): Promise<string | null> {
  try {
    if (!projectId) return "the project could not be found";
    const { getUserProjectByEntityId } = await import("@/db/queries/user-projects");
    const { providerChoiceFor } = await import("@/lib/provider-choice");
    const up = await getUserProjectByEntityId(userId, projectId).catch(() => null);
    if (!up) return "the project could not be found";
    const choice = await providerChoiceFor(userId, up, { current: "claude" });
    const codex = choice.options.find((o) => o.id === CLAUDE_FAILOVER_AGENT);
    if (!codex) return "Codex is not offered for this account";
    return codex.usable ? null : (codex.reason ?? "Codex cannot take work right now");
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** Claude's limit: the same request on Codex, the switch said in the session. */
export async function failOverToCodex(
  userId: string,
  failedRunId: string,
  decision: Extract<ModelLimitDecision, { kind: "failover" }>,
): Promise<SendResult> {
  return sendAgain(userId, failedRunId, {
    adapter: CLAUDE_FAILOVER_AGENT,
    banner: failoverBanner(decision.evidence),
    failedRunKey: "providerFailoverRunId",
    errorKey: "providerFailoverError",
    newRunPayload: {
      reroutedFrom: "claude",
      reroutedWhy: "spent",
      reroutedBecause: decision.reason,
      autoRetriedBecause: "Claude's usage limit was reached",
      providersTried: ["claude", CLAUDE_FAILOVER_AGENT],
    },
  });
}
