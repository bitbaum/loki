import { CHAT_CHAIN, providerModels, usableChatChain } from "@/config/chat-models";
/**
 * Loki chat core — SSOT for the assistant logic behind the app.
 *
 * Order of preference, and the reasoning behind it:
 *
 *   1. IN-APP TOOL LOOP — context-first: the retrieval planner seeds the turn
 *      with the records the question is about, the model answers from them
 *      (one call, usually), and calls Loki's own tools only for depth. Every
 *      record is a verifiable Fact. This is the only path where grounding is
 *      actually enforceable, because it is the only one where we own retrieval.
 *   2. GATEWAY — the OpenClaw agent, kept as a fallback for when the loop
 *      cannot run (no key, loop disabled, loop threw). It gets the SAME seed
 *      and the same post-hoc verification, but its retrieval is outside our
 *      control. That is precisely why it is no longer first.
 *   3. GROQ single-shot — last resort, clearly labelled.
 *
 * Every path returns the same envelope: the text, which path served it, the
 * model, the sources retrieved, the tools used, the grounding verdict, and
 * the real elapsed time. The UI renders all of it. Until 2026-09-11 the
 * primary path's grounding flag was computed and then dropped by both routes,
 * so a turn that failed verification rendered pixel-identical to a clean one.
 *
 * Returns `{ status, body }` — the /api/loki route wraps it in NextResponse;
 * in-process callers (the Loki messages route) read `body.text`.
 */
import { withLiveFacts } from "@/lib/loki/chat-context";
import { askGatewayAgent, isGatewayConfigured } from "@/lib/openclaw-gateway";
import { callGroqText, GROQ_FAST_MODEL } from "@/lib/groq";
import { normaliseCitations, stripReasoning } from "@/lib/agent/llm";
import { getUserPreferences } from "@/db/queries/user-preferences";
import { effectiveTimeZone, isTimeZone } from "@/lib/agent/now-line";
import { inViewerZone } from "@/lib/agent/viewer-zone";
import { operatorClaims } from "@/lib/agent/general-knowledge";
import { isSiteOperator } from "@/db/queries/users";
import { buildGroundedTurn, directiveEvidence, type RetrievedSource } from "@/lib/agent/context";
import { runLokiTurn, type LokiTurnEvent } from "@/lib/agent/loop";
import type { ChatMessage } from "@/lib/agent/llm";
import type { LokiProvenance as ProvenanceShape, LokiVia } from "@/lib/loki/provenance";
import {
  verifyAnswer,
  buildRepairPrompt,
  directiveId,
  type Violation,
} from "@bitbaum/ai-kit/grounding";
import { NO_BASIS } from "@bitbaum/ai-kit/grounding";
import { rateLimitMessage } from "@/lib/agent/groq-error";
import { checkAiBudget, recordAiSpend } from "@/lib/ai-budget/gate";
import { getOwnModels } from "@/db/queries/user-model-keys";
import { routeTurn } from "@/lib/models/routing";
import {
  answeredLabel,
  ownModelFrom,
  ownModelSecrets,
  OWN_MODEL_SETTINGS_PATH,
  type OwnModel,
} from "@/lib/own-model";
import type { Fact } from "@bitbaum/ai-kit/grounding";
import { APP_NAME } from "@/config/brand";
import { ECOSYSTEM, ORANGECAT_CAPABILITIES } from "@/config/ecosystem";
import { HTTP_TIMEOUT_LONG_MS } from "@/lib/constants/time";
import { looksLikePlan, ANSWER_ONLY } from "@/lib/loki/plan-as-answer";
import { ADVISOR_BOUNDARY } from "@/lib/loki/advisor-boundary";
import { ANSWER_LANGUAGE } from "@/lib/loki/answer-language";
import { RICH_ANSWERS_INSTRUCTION, REPLIES_INSTRUCTION, extractReplies } from "@bitbaum/chatkit";

const LOKI_SYSTEM_PROMPT =
  `You are Loki, the assistant inside ${APP_NAME} — the operator's execution layer: the captain over their fleet of AI agents and projects, and the workspace holding the people, commitments and spending that work runs on. ` +
  `${ADVISOR_BOUNDARY} ` +
  `${ANSWER_LANGUAGE} ` +
  `When fleet context about the operator's projects is provided, treat it as current ground truth and answer specifically and accurately from it; if a question falls outside it, say so rather than inventing detail. Be concise and direct. ` +
  `You are here to get things built: when the operator is deciding what to do, recommend one concrete next build from their records and end with the bold line that starts it (**<project>: <task>** for an existing project, **create project <name> and build it: <first version in one sentence>** for a new one).`;

/**
 * What the NEIGHBOURING product can do, and the line Loki must not cross.
 *
 * Added when OrangeCat shipped its Studio: an operator asking "can I make a
 * trailer for this project?" was being told no, which was wrong — and the
 * tempting fix (letting Loki sound capable) is exactly the failure the preface
 * below exists to prevent. So the facts come from the ecosystem SSOT and the
 * boundary is stated in the same breath.
 */
const NEIGHBOUR_CAPABILITIES = [
  `NEIGHBOURING PRODUCT — ${ECOSYSTEM.orangeCat.title}, the operator's economic layer. These are ITS capabilities, not yours:`,
  ...ORANGECAT_CAPABILITIES.lines.map((line) => `- ${line}`),
  `You cannot render, compose or publish any of it yourself. When the operator wants to MAKE something rather than build software, point them at ${ORANGECAT_CAPABILITIES.studioUrl} and say plainly that it happens there, not here.`,
].join("\n");

/**
 * Ground-truth of what Loki can actually DO, injected into every fallback
 * turn's context.
 *
 * Why a message preface and not just the system prompt: the gateway Loki is
 * the external OpenClaw agent — it never sees LOKI_SYSTEM_PROMPT. The only
 * reliable way to bind that brain per-turn is to prepend this to the message.
 *
 * This exists because Loki once told the operator a "security sandbox hard-blocked"
 * a calendar write and invented an Approve button that would book it — both false.
 */
const LOKI_CAPABILITIES = `CAPABILITIES — ground truth; never exceed or invent beyond this: You answer from the operator's Loki records (projects, agent runs, visitor feedback, approvals, people, goals, habits, commitments, notes). You have NO ability to send messages or emails. You cannot change Google Calendar yourself. Your only lever is the ${APP_NAME} approval queue — you PROPOSE actions and the operator must approve each one. Never claim a "security sandbox" blocked you, and never report a result (an event booked, a message sent) you did not receive confirmation of. If you cannot do something, say so plainly.

${NEIGHBOUR_CAPABILITIES}`;

/**
 * What this assistant can do, for the nightly chat review
 * (api/chat/review-export): the same words the model is given, never a second
 * description that could drift from them. The ground truth first, then the
 * role — the judge reads it to say what Loki could have given.
 */
export function lokiChatScope(): string {
  return `${LOKI_CAPABILITIES}\n\n${LOKI_SYSTEM_PROMPT}`;
}

function voiceClause(voice: string | null | undefined): string {
  const v = voice?.trim();
  return v ? ` Adopt this writing voice in your reply: ${v}` : "";
}

/** True when the gateway's text is not a real answer. */
function isUnusableGatewayText(text: string): boolean {
  const t = text.trim();
  return t.length === 0 || /couldn'?t generate a response/i.test(t);
}

/**
 * True when a modest model degenerated into restating the injected fleet index
 * (a bulleted list of most/all projects) instead of answering. Eight+
 * `- **Name**` bullets is a listing, not a focused answer. Applied to EVERY
 * path now — the tool loop's free OpenRouter links are as prone to it as the
 * gateway's model was.
 */
export function looksLikeFleetEcho(text: string): boolean {
  const bullets = text.match(/^\s*[-*]\s+\*\*[^*\n]+\*\*/gm);
  return (bullets?.length ?? 0) >= 8;
}

async function callGroq(
  userId: string | undefined,
  message: string,
  voice: string | null,
  onEvent?: (event: LokiTurnEvent) => void,
): Promise<{ text: string; model: string }> {
  const ask = (prompt: string) =>
    callGroqText(prompt, {
      feature: "loki-chat-fallback",
      // The turn was let in before the first path was tried.
      payer: userId ? { userId, admitted: true } : "loki",
      systemPrompt: LOKI_SYSTEM_PROMPT + voiceClause(voice),
      // A chat turn with the whole fleet in context needs room, and the model
      // must be allowed to think in its HIDDEN channel rather than out loud in
      // the answer: at "low" effort gpt-oss narrated its plan into the reply
      // and ran out of tokens before answering. Raised together, as groq.ts
      // documents — effort spends from the same budget.
      maxTokens: 2048,
      reasoningEffort: "medium",
      timeoutMs: HTTP_TIMEOUT_LONG_MS,
      // The fallback streams too. It is tempting to treat this path as "degraded,
      // so it can be silent" — but it is the path that runs precisely when the
      // free tiers are drained and the tool loop cannot start, which is to say on
      // the slowest days. Leaving it unstreamed meant the operator saw no
      // streaming at all exactly when they most needed to see progress.
      ...(onEvent
        ? {
            sink: {
              delta: (text: string) => onEvent({ type: "delta", text }),
              reset: () => onEvent({ type: "reset" }),
            },
          }
        : {}),
    });
  let text = await ask(message);
  if (looksLikePlan(text)) {
    // One retry, with the instruction the first attempt showed it needed. The
    // reset event clears what was streamed so the operator does not keep the
    // plan on screen above the answer.
    onEvent?.({ type: "reset" });
    console.warn("[loki] groq fallback returned a plan instead of an answer — retrying once");
    text = await ask(message + ANSWER_ONLY);
  }
  return { text, model: `groq/${GROQ_FAST_MODEL}` };
}

export type AskLokiResult = { status: number; body: Record<string, unknown> };

/**
 * Per-turn grounding report, returned to the client alongside the answer.
 *
 * `checked: false` means the turn had no records to check against, which is
 * honestly different from "checked and clean".
 */
export function groundingMeta(factCount: number, violations: Violation[]) {
  return {
    checked: factCount > 0,
    ok: violations.length === 0,
    factCount,
    unsupported: violations.map((v) => ({ kind: v.kind, text: v.text })),
  };
}

/** Everything the UI needs to say where an answer came from — shape SSOT in lib/loki/provenance.ts. */
type LokiProvenance = Omit<ProvenanceShape, "retrieved"> & { retrieved: RetrievedSource[] };

function toolLoopEnabled(userId?: string): boolean {
  return Boolean(userId) && process.env.LOKI_TOOL_LOOP !== "0" && usableChatChain().length > 0;
}

/**
 * One journal line per served turn. Before, a turn that WORKED logged nothing
 * and a turn that fell back logged only its failure — so "how is Loki doing"
 * had no answer short of asking the operator. This is the line the next
 * investigation greps for.
 */
function logTurn(p: LokiProvenance & { userId?: string; textLength: number }) {
  const retrieved = p.retrieved
    .filter((r) => r.count > 0)
    .map((r) => `${r.source}:${r.count}`)
    .join(",");
  console.info(
    `[loki] turn via=${p.via} model=${p.model} ms=${p.durationMs} rounds=${p.rounds} facts=${p.grounding.factCount} retrieved=${retrieved || "-"} tools=${p.toolsUsed.join(",") || "-"} grounded=${p.grounding.checked ? (p.grounding.ok ? "ok" : `FLAGGED(${p.grounding.unsupported.length})`) : "unchecked"} chars=${p.textLength}`,
  );
}

export type AskLokiOpts = {
  sessionKey?: string;
  userId?: string;
  /** Prior turns of this conversation, oldest first. The loop trims them. */
  history?: ChatMessage[];
  /**
   * Present when an operator is watching the turn happen: the loop streams its
   * prose and reports each tool it runs, instead of going quiet until it is
   * finished. Only the tool-loop path can honour it — the fallbacks below
   * produce their answer in one piece — so a turn that falls back simply stops
   * emitting, which is the truth about what it is doing.
   */
  onEvent?: (event: LokiTurnEvent) => void;
  /**
   * The asker may talk to Loki but not act through it — an MCP client granted
   * `loki.chat` without `loki.act`. The tool loop runs without its propose
   * tools, and the gateway fallback is skipped: that path is the OpenClaw
   * agent, whose own skills dispatch and approve with the operator's full
   * token, so a chat-only grant must not be able to reach it by asking.
   */
  readOnly?: boolean;
  /** Where the free chain starts (the composer's model picker). Until this
   *  existed the picker's choice reached dispatched agents but never the chat
   *  turn itself, which always started at LOKI_MODEL. */
  model?: string;
  /**
   * "free": answer on Loki's free chain even though the user brought keys.
   * The one-tap way out under a turn their own model failed — chosen by the
   * person for this turn, never silently by the server (which would spend
   * the pool they opted out of and hide that their key stopped working).
   */
  pool?: "free";
  /**
   * The answer lands in a chat that shows suggested replies under it. The
   * model is asked for them, and they come back as `body.replies` — never
   * inside `body.text`, which is what gets stored, copied, spoken and titled.
   * Leave it off for anything that is not such a chat (MCP, voice, a prompt
   * run): there the block would only be noise in the answer.
   */
  replies?: boolean;
  /** The zone the asker's device is in ("Europe/Zurich"). */
  timeZone?: string;
};

/**
 * Ask Loki a question. Every time in the answer is on the asker's clock: the
 * one their device reports, else the one in their settings.
 */
export async function askLoki(message: string, opts?: AskLokiOpts): Promise<AskLokiResult> {
  const device = opts?.timeZone;
  const timeZone = isTimeZone(device)
    ? device
    : effectiveTimeZone(
        opts?.userId ? await getUserPreferences(opts.userId).catch(() => null) : null,
      );
  return inViewerZone(timeZone, async () =>
    answerTurn(opts?.userId ? await withLiveFacts(opts.userId, message, timeZone) : message, {
      ...opts,
      timeZone,
    }),
  );
}

async function answerTurn(
  message: string,
  opts: AskLokiOpts & { timeZone: string },
): Promise<AskLokiResult> {
  const startedAt = Date.now();

  // Own keys answer first unless the person explicitly chooses a shared
  // model or pool. On an own-key turn: their vendor, their bill.
  // None of the free-pool machinery applies — not the ration, not the
  // spend ledger, and not the fallback to the shared chain when their key
  // fails, which would quietly spend the pool they opted out of and hide the
  // one thing they need to hear: that their key stopped working.
  // Resolved here from the database, never accepted from the caller: whether
  // this turn may reach the operator's own OpenClaw agent (the ask_openclaw
  // tool, and the gateway fallback below) is a fact about the account, and
  // an option a route could set would be a way to claim it.
  const operator = await isOperatorTurn(opts?.userId);

  const own =
    opts?.userId && opts.pool !== "free"
      ? await loadOwnModel(opts.userId, opts?.model, message, opts.history ?? [])
      : null;
  if (own && opts?.userId) {
    return askLokiOnOwnModel(message, { ...opts, userId: opts.userId }, own, startedAt, operator);
  }

  // Ration BEFORE any provider is called, and only for identified users —
  // an anonymous caller has no ledger to charge, and the paths they can reach
  // do not draw on the rationed pool. The whole turn is gated once, not each
  // path: admitting a turn here and refusing it three fallbacks later would
  // burn the budget it was meant to protect and still say no.
  if (opts?.userId) {
    const verdict = await checkAiBudget(opts.userId);
    if (!verdict.allowed) {
      return {
        status: 429,
        body: {
          error: verdict.message,
          ...(verdict.retryAfterSeconds !== undefined
            ? { retryAfterSeconds: verdict.retryAfterSeconds }
            : {}),
        },
      };
    }
  }

  if (toolLoopEnabled(opts?.userId)) {
    try {
      const prefs = await getUserPreferences(opts!.userId!).catch(() => null);
      const result = await runLokiTurn({
        userId: opts!.userId!,
        message,
        voice: prefs?.writingVoice ?? null,
        timeZone: opts.timeZone,
        history: opts?.history,
        onEvent: opts?.onEvent,
        readOnly: opts?.readOnly,
        operator,
        model: opts?.model,
        replies: opts?.replies,
      });
      // Booked whether or not the turn produced usable text: the tokens were
      // spent either way, and only charging for successes would let a run of
      // empty answers drain the day for free.
      await recordAiSpend(opts!.userId!, result.usageTokens);
      if (result.text.trim() && !looksLikeFleetEcho(result.text)) {
        const provenance: LokiProvenance = {
          via: "tool-loop",
          model: `loki/${result.model}`,
          durationMs: Date.now() - startedAt,
          toolsUsed: result.toolsUsed,
          work: result.work,
          rounds: result.rounds,
          retrieved: result.retrieved,
          grounding: groundingMeta(result.facts.length, result.violations),
        };
        logTurn({ ...provenance, userId: opts?.userId, textLength: result.text.length });
        return {
          status: 200,
          body: {
            ok: true,
            text: result.text,
            replies: result.replies,
            ...provenance,
            // Sent so the transcript can resolve [F8] to the record it names.
            sources: result.sources,
          },
        };
      }
      console.warn(
        `[loki] tool loop produced ${result.text.trim() ? "a fleet echo" : "no text"} — falling back to gateway`,
      );
    } catch (e) {
      // Never let the loop take the turn down with it. A fallback that answers
      // is better than an error that does not, and the gateway path below is
      // fully grounded too — just not tool-driven.
      console.error("[loki] tool loop failed:", e instanceof Error ? e.message : e);
    }
  }

  return askLokiViaGateway(message, opts, startedAt, operator);
}

/**
 * Does this turn belong to the person who runs this Loki instance?
 *
 * The OpenClaw gateway is that person's own agent: it connects with their
 * token at `operator.write` scope and remembers their Telegram and WhatsApp
 * threads. Loki is multi-user, so every other account must be kept off it —
 * before this, any signed-in user whose tool loop stumbled fell through to
 * the gateway, and any user could call ask_openclaw outright. Fails closed:
 * no user, or a database error, is "not the operator".
 */
async function isOperatorTurn(userId: string | undefined): Promise<boolean> {
  if (!userId) return false;
  return isSiteOperator(userId).catch(() => false);
}

/**
 * The person's own chain for THIS turn. With a model picked in the composer
 * the chain starts there; on Auto, the turn's difficulty and the person's
 * stance choose the pick (lib/models/routing.ts) and the rest of their keys
 * follow as the fallback. When Auto has nothing to decide with (no catalogue
 * yet, keys the catalogue cannot see) the keys are walked as stored.
 */
async function loadOwnModel(
  userId: string,
  startAt: string | undefined,
  message: string,
  history: ReadonlyArray<{ role: string; content: string }>,
): Promise<OwnModel | null> {
  try {
    const configs = await getOwnModels(userId);
    if (configs.length === 0) return null;
    // Picking a listed shared model is an explicit choice of that pool,
    // rather than permission to bill the default model on an unrelated key.
    // Own ids win when present in both lists, matching the picker's one row.
    const picksOwn = configs.some(
      (c) => c.model === startAt || `${c.vendor}/${c.model}` === startAt,
    );
    const picksShared =
      startAt &&
      CHAT_CHAIN.some((p) =>
        providerModels(p).some((model) => model === startAt || `${p.id}/${model}` === startAt),
      );
    if (picksShared && !picksOwn) return null;
    if (startAt) return { ...ownModelFrom(configs, { startAt }), userId };
    const route = await routeTurn(userId, configs, message, history).catch(() => null);
    if (!route) return { ...ownModelFrom(configs), userId };
    return {
      ...ownModelFrom(configs, { links: route.links }),
      userId,
      turn: { level: route.difficulty.level, reason: route.difficulty.reason, tier: route.tier },
    };
  } catch (e) {
    // A read failure means "use the free chain as before", never "no answer".
    console.error("[loki] own model unavailable:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * A turn on the user's own model: the tool loop only, on their chain.
 *
 * Their failure is theirs to see. A revoked key, an empty balance or a model
 * their account cannot use comes back as a sentence naming their vendor and
 * what it said — with where to fix it — instead of an answer from somewhere
 * else that would leave them thinking their key works.
 */
async function askLokiOnOwnModel(
  message: string,
  opts: AskLokiOpts & { userId: string },
  own: OwnModel,
  startedAt: number,
  operator: boolean,
): Promise<AskLokiResult> {
  try {
    const prefs = await getUserPreferences(opts.userId).catch(() => null);
    const result = await runLokiTurn({
      userId: opts.userId,
      message,
      voice: prefs?.writingVoice ?? null,
      timeZone: opts.timeZone,
      history: opts.history,
      onEvent: opts.onEvent,
      readOnly: opts.readOnly,
      operator,
      own,
      replies: opts.replies,
    });
    if (!result.text.trim()) {
      throw new Error("it returned an empty answer");
    }
    const said = answeredLabel(own, result.model);
    const provenance: LokiProvenance = {
      via: "tool-loop",
      model: own.turn
        ? `your key: ${said} — ${own.turn.level} turn (${own.turn.reason})`
        : `your key: ${said}`,
      durationMs: Date.now() - startedAt,
      toolsUsed: result.toolsUsed,
      work: result.work,
      rounds: result.rounds,
      retrieved: result.retrieved,
      grounding: groundingMeta(result.facts.length, result.violations),
    };
    logTurn({ ...provenance, userId: opts.userId, textLength: result.text.length });
    return {
      status: 200,
      body: {
        ok: true,
        text: result.text,
        replies: result.replies,
        ...provenance,
        sources: result.sources,
      },
    };
  } catch (e) {
    // Vendors usually mask a key they echo; the ones that don't must not have
    // it shown, logged or sent back — for every key in the chain.
    const raw = e instanceof Error ? e.message : String(e);
    const detail = ownModelSecrets(own).reduce(
      (text, key) => text.split(key).join(`…${key.slice(-4)}`),
      raw,
    );
    console.error(`[loki] own model (${own.label}) failed:`, detail);
    // The walker's own wrapper ("no chat model answered: ") is plumbing: with
    // one vendor in the chain the sentence is about that vendor, and the
    // reader should get the vendor's part — "grok-4.7 no answer within 90 s".
    const said = detail.replace(/^no chat model answered:\s*/, "").slice(0, 240);
    return {
      status: 502,
      body: {
        error:
          `Your model (${own.label}) didn't answer: ${said}. ` +
          "Try again, answer on the free models this once, or check the key in Settings → AI.",
        settingsUrl: OWN_MODEL_SETTINGS_PATH,
        // The thread offers "answer with the free models" under this turn.
        fallbackFree: true,
      },
    };
  }
}

/** The fallback path: the same grounded seed + gateway/Groq. */
async function askLokiViaGateway(
  message: string,
  opts: AskLokiOpts | undefined,
  startedAt: number,
  operator: boolean,
): Promise<AskLokiResult> {
  // Arriving here means the tool loop did not produce the answer — and it may
  // have streamed prose before giving up. That text is void: this path answers
  // from scratch, so it must REPLACE what is on screen, never continue it.
  // Without this a loop that died at 80% of a sentence would splice into the
  // fallback's opening words and the operator could not tell where one answer
  // ended and the other began.
  opts?.onEvent?.({ type: "reset" });

  const [voice, grounded] = await Promise.all([
    opts?.userId
      ? getUserPreferences(opts.userId)
          .then((p) => p.writingVoice)
          .catch(() => null)
      : Promise.resolve(null),
    opts?.userId
      ? buildGroundedTurn(opts.userId, message).catch(() => null)
      : Promise.resolve(null),
  ]);

  const facts: Fact[] = grounded?.facts ?? [];
  const retrieved = grounded?.retrieved ?? [];
  const evidence = grounded ? directiveEvidence(grounded.directives) : [];
  // The computed briefs are rendered into the context as [D1]…[Dn], so the
  // model cites them — and the verifier must be told those handles are real.
  // Without this every directive citation is flagged `unknown-citation`, which
  // triggers a repair pass on a CORRECT answer. Observed live on the first
  // production turn after this shipped: five flags, all `[D5]`, all legitimate.
  // The tool loop always passed these; this path never did.
  const citationIds = (grounded?.directives ?? []).map((_, i) => directiveId(i));

  const background = grounded?.context
    ? `${LOKI_CAPABILITIES}\n\n---\n\n${grounded.context}`
    : LOKI_CAPABILITIES;
  // The fallbacks have no system prompt of ours that every brain reads (the
  // gateway never sees one), so the replies instruction rides in the message.
  const repliesAsk = opts?.replies
    ? `\n\n---\n\n${RICH_ANSWERS_INSTRUCTION}\n\n${REPLIES_INSTRUCTION}`
    : "";
  const contextualMessage = `${background}${repliesAsk}\n\n---\n\n${message}`;

  /**
   * Check an answer and, if it makes unsupported claims, give the model exactly
   * one chance to delete them. What survives a failed repair is returned WITH
   * its violations attached rather than suppressed.
   */
  async function groundOrRepair(
    text: string,
    regenerate: (repair: string) => Promise<string>,
  ): Promise<{ text: string; violations: Violation[] }> {
    if (facts.length === 0) return { text, violations: [] };
    const first = verifyAnswer({
      answer: operatorClaims(text, facts, message),
      facts,
      userMessage: message,
      extraEvidence: evidence,
      extraCitationIds: citationIds,
    });
    if (first.ok) return { text, violations: [] };

    console.warn(
      "[loki] ungrounded claims, repairing:",
      first.violations
        .map((v) => `${v.kind}:${v.text}`)
        .join(", ")
        .slice(0, 300),
    );
    const repaired = (
      await regenerate(buildRepairPrompt(first.violations, NO_BASIS)).catch(() => "")
    ).trim();
    if (!repaired) return { text, violations: first.violations };

    const second = verifyAnswer({
      answer: operatorClaims(repaired, facts, message),
      facts,
      userMessage: message,
      extraEvidence: evidence,
      extraCitationIds: citationIds,
    });
    // A repair is a deletion: keep it only if it removed claims without
    // introducing different ones.
    const before = new Set(first.violations.map((v) => v.text));
    const inventedNew = second.violations.some((v) => !before.has(v.text));
    if (second.violations.length < first.violations.length && !inventedNew) {
      return { text: repaired, violations: second.violations };
    }
    return { text, violations: first.violations };
  }

  /** The answer without its replies block, which is checked and stored apart. */
  const answerOf = (text: string) => extractReplies(text);

  const finish = (
    text: string,
    via: LokiVia,
    model: string,
    violations: Violation[],
    replies: string[],
  ): AskLokiResult => {
    const provenance: LokiProvenance = {
      via,
      model,
      durationMs: Date.now() - startedAt,
      toolsUsed: [],
      work: [],
      rounds: 1,
      retrieved,
      grounding: groundingMeta(facts.length, violations),
    };
    logTurn({ ...provenance, userId: opts?.userId, textLength: text.length });
    return {
      status: 200,
      body: { ok: true, text, replies: opts?.replies ? replies : [], ...provenance },
    };
  };

  // Only the operator's turns may reach their own agent (see isOperatorTurn);
  // everyone else falls through to the shared Groq path below.
  if (isGatewayConfigured() && !opts?.readOnly && operator) {
    const v = voice?.trim();
    const prefaced = v
      ? `[Voice for this reply — ${v}]\n\n${contextualMessage}`
      : contextualMessage;
    const res = await askGatewayAgent(prefaced, { sessionKey: opts?.sessionKey });
    // The gateway is a third model seam, and the one that actually shipped a
    // `</think>` block into the transcript: its agent runs whatever model it
    // likes (gemini-flash-latest at the time), so reasoning output is not
    // hypothetical here — it is the observed case.
    const answer = answerOf(normaliseCitations(stripReasoning(res.text ?? "")).trim());
    const text = answer.text;
    if (res.ok && !isUnusableGatewayText(text) && !looksLikeFleetEcho(text)) {
      const checked = await groundOrRepair(text, async (repair) => {
        const again = await askGatewayAgent(repair, { sessionKey: opts?.sessionKey });
        return again.ok ? answerOf(normaliseCitations(stripReasoning(again.text ?? ""))).text : "";
      });
      return finish(
        checked.text,
        "gateway",
        res.model ?? "openclaw/main",
        checked.violations,
        answer.replies,
      );
    }
    const reason = !res.ok
      ? (res.error ?? "gateway error")
      : looksLikeFleetEcho(text)
        ? "the model restated the fleet instead of answering"
        : "the model returned an empty/incomplete response";
    console.error("[loki] gateway unusable:", reason);
    if (usableChatChain().length === 0) {
      return { status: 503, body: { error: `Loki is offline: ${reason}.` } };
    }
    console.warn("[loki] degraded: falling back to the free model chain");
  }

  // Groq fallback — DEGRADED, labelled. Still grounded, still verified: the
  // fallback path is a SMALLER model, so it is the path most likely to
  // fabricate and the last one that should skip the check.
  try {
    const first = await callGroq(opts?.userId, contextualMessage, voice, opts?.onEvent);
    const { model } = first;
    const { text, replies } = answerOf(first.text);
    const checked = await groundOrRepair(text, async (repair) => {
      opts?.onEvent?.({ type: "status", label: "verifying" });
      const { text: fixed } = await callGroq(
        opts?.userId,
        `${contextualMessage}\n\n---\n\nYour previous answer:\n${text}\n\n---\n\n${repair}`,
        voice,
      );
      return answerOf(fixed).text;
    });
    return finish(checked.text, "groq-fallback", model, checked.violations, replies);
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e);
    const hint = /\b401\b|invalid.api.key/i.test(raw)
      ? "Groq API key is invalid"
      : /\b429\b/.test(raw)
        ? rateLimitMessage(raw)
        : /\b5\d\d\b/.test(raw)
          ? "Groq server error"
          : /timeout|abort/i.test(raw)
            ? "Groq timed out"
            : `Loki is unavailable right now (${raw.slice(0, 80)})`;
    console.error("[loki] Groq fallback failed:", raw);
    return { status: 503, body: { error: `Loki is offline: ${hint}.` } };
  }
}
