/**
 * Shared text-completion client — SSOT for the default model and call pattern.
 * Dispatch strategist, prompt-merge, the frontier digest and Loki all use this.
 *
 * ── Why this is no longer Groq-only ──────────────────────────────────────────
 * It kept the name because sixteen call sites import it, but the transport now
 * walks the SAME cross-vendor chain Loki has used all along (`@bitbaum/ai-kit` via
 * config/chat-models). That is the whole fix for 2026-08-18: Groq retired
 * `llama-3.3-70b-versatile`, every direct caller here had exactly one vendor
 * and no fallback, and seven features went dark for eight days. Loki, which
 * already had the chain, degraded instead of dying.
 *
 * The chain is not an abstraction added for this — it already existed, was
 * already configured, and already had a second vendor keyed with its own
 * independent free budget. This deletes a special case rather than adding a
 * layer: there is now ONE way this app reaches a model.
 */

import { HTTP_TIMEOUT_SHORT_MS, HTTP_TIMEOUT_LONG_MS } from "@/lib/constants/time";
import { chainFrom, type ChatLink } from "@/config/chat-models";
import {
  createProseGate,
  normaliseCitations,
  stripReasoning,
  type StreamSink,
} from "@/lib/agent/llm";
import { recordAIHealthFailure, recordAIHealthSuccess } from "@/lib/ai/health";
import { recordRefusal, recordReadings } from "@/lib/ai/record-quota";
import { spokenSegments, spokenText, type WhisperVerbose } from "@/lib/voice/whisper-silence";
import { admitPayer, chargePayer, type AiPayer } from "@/lib/ai-budget/payer";
import {
  TurnUnanswered,
  complete,
  completeStream,
  createTurnMemory,
  retryAfterSeconds as groqRetryAfterSeconds,
  runTurn,
  speechChain,
  transcribe,
  type ChatMessage,
  type TurnMemory,
} from "@bitbaum/ai-kit";

/**
 * What this process remembers about its models between calls: which just
 * refused, answered empty or timed out, and how fast each served
 * (`@bitbaum/ai-kit` `runTurn`). Without it every call re-asked every dead
 * link from the top. On `globalThis`: Next bundles routes apart, and two
 * copies would each remember half.
 */
const TURN_MEMORY = Symbol.for("loki.turn-memory");
const turnMemory: TurnMemory = ((globalThis as unknown as Record<symbol, TurnMemory | undefined>)[
  TURN_MEMORY
] ??= createTurnMemory());

/** Forget what the models just did. For tests. */
export function resetTurnMemory(): void {
  turnMemory.reset();
}

/**
 * The default chat model for every direct Groq call in this app.
 *
 * Was `llama-3.3-70b-versatile` until 2026-08-25, when Groq's model list no
 * longer contained it and every call 404'd `model_not_found`. That had been
 * true since 2026-08-18 — eight days in which the frontier digest fell back to
 * a canned headline every night and no caller said a word, because each one
 * degrades on its own.
 *
 * `openai/gpt-oss-20b` is verified live and answers strict JSON cleanly. It is
 * a REASONING model, which is why `reasoningEffort` below defaults to "low":
 * on a trivial prompt the default effort burned 86 of 106 completion tokens on
 * hidden reasoning, and most callers here budget 200–300 max_tokens. At "low"
 * the same prompt costs 6 reasoning tokens. Raising the effort without raising
 * maxTokens is how you get silently truncated answers.
 *
 * Before changing this id, probe it: `npm run probe:models` for tool-call
 * behaviour, `npm run check:models` for mere existence.
 */
export const GROQ_FAST_MODEL = "openai/gpt-oss-20b";
/**
 * The larger sibling, for the few calls where judgement matters more than a
 * second of latency: the frontier judge panel, and the terminal's next-step
 * chips — where the 20B model answered "Yes, go ahead." to an agent that had
 * asked for data, not permission (2026-10-15). Same vendor, same budget.
 */
export const GROQ_STRONG_MODEL = "openai/gpt-oss-120b";
export const GROQ_WHISPER_MODEL = "whisper-large-v3-turbo";

/**
 * Groq model ids that accept the `reasoning_effort` values this app sends
 * ("low" | "medium" | "high"). Sending it to a model that does not understand
 * it is a 400, so this stays an allow-list.
 *
 * qwen/ was removed 2026-08-27. Groq now answers qwen3.6-27b with
 * `reasoning_effort must be one of "none" or "default"`, so every call carrying
 * "low" 400s. That model is the frontier judge panel's SECOND lineage, and a
 * judge that cannot be called abstains — leaving proposals scored only by
 * gpt-oss-120b while the GENERATOR is gpt-oss-20b. Same lineage judging its own
 * output, and the veto floor (one lineage can veto what another loves) silently
 * stopped existing. The panel's whole value is uncorrelated errors.
 *
 * Verified against the live API: with the parameter omitted the model answers
 * normally and emits its <think> preamble, which stripReasoning already handles
 * and the judge's 3500-token budget already accommodates.
 *
 * Exported because the model-rot probe MUST build its request from this exact
 * predicate. A probe that decided separately which models get the parameter
 * would be a second source of truth, and would pass while the real call 400s.
 */
export function supportsReasoningEffort(model: string): boolean {
  return model.startsWith("openai/gpt-oss");
}
export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
/**
 * Thrown for a `priority: "background"` call when its models are refusing
 * somewhere on this machine. Nothing was asked: the next free answer is left
 * for a person who is waiting.
 */
export class AiDeferredError extends Error {
  constructor() {
    super("deferred: the free models are refusing, and nobody waits for this answer");
    this.name = "AiDeferredError";
  }
}

type GroqOptions = {
  /**
   * `background`: nobody is waiting for this answer (a caption, a summary).
   * All of this fleet's apps share one free allowance, so such a call asks no
   * model that is refusing here, or that an app on this machine saw refuse in
   * the last two minutes (`@bitbaum/ai-kit` `runTurn`, read from the shared
   * usage log), and is not made at all when that leaves none
   * (`AiDeferredError`). Default: a person is waiting.
   */
  priority?: "waiting" | "background";
  /**
   * WHO is asking, as a stable slug the capacity page can show a person:
   * "activity-digest", "form-assist", "calendar-extract".
   *
   * REQUIRED, with no default, and that is the entire point. Fifteen callers
   * reached the vendor through this module without the ledger knowing any of
   * them existed; a default here would let the sixteenth do the same. A new
   * caller must now name itself or fail the build.
   */
  feature: string;
  /**
   * WHOSE free answers this one comes out of. REQUIRED for the reason `feature`
   * is: a default would let the next caller spend the day everyone shares with
   * no account to show for it. An account whose share is spent gets an
   * AiShareSpentError before any vendor is called.
   */
  payer: AiPayer;
  /**
   * Present when an operator is watching: stream the answer instead of
   * buffering it. A link that fails after emitting calls `reset` so the next
   * link's answer replaces what was shown rather than continuing it.
   */
  sink?: StreamSink;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  systemPrompt?: string;
  /** Override the model (defaults to GROQ_FAST_MODEL). Lets a verifier run on a
   *  different model than the generator — the first step of cross-model checking. */
  model?: string;
  /** How much hidden reasoning the model may spend before answering. Reasoning
   *  tokens come out of `maxTokens`, so "low" is the default: it keeps every
   *  existing caller's budget honest. Raise it only together with maxTokens. */
  reasoningEffort?: "low" | "medium" | "high";
  /**
   * Try the next vendor in the chain when this one fails. Default TRUE — the
   * absence of this behaviour is what made a single vendor's model retirement
   * a seven-feature outage.
   *
   * Pass FALSE when WHICH model answered is part of your contract. The frontier
   * judge panel is the case that matters: its value comes from uncorrelated
   * model lineages, so silently substituting judge B's model for judge A would
   * turn two independent votes into one voter counted twice — while still
   * reporting two distinct names. An abstaining judge is honest; a duplicated
   * one is a lie that also disables the veto floor.
   */
  fallback?: boolean;
};

/** What answered, alongside what it said. */
export type TextCompletion = {
  text: string;
  /** The model that actually produced this — NOT the one that was requested.
   *  Callers that record provenance (the frontier digest stores a `model`
   *  column) must persist this, or a fallback silently makes the record wrong. */
  model: string;
  provider: string;
  /** Links that failed before this one answered. Empty on a first-try success. */
  attempts: { model: string; error: string }[];
  /** The vendor's OWN token count. 0 means it did not say, never "free". */
  tokens: number;
};

/**
 * Write one call to the usage ledger.
 *
 * The database is imported LAZILY for the same reason `record-quota.ts` does
 * it: `@/db` throws at MODULE INIT with no connection string, and this module
 * is imported by tests that touch no database at all. Fire-and-forget, and
 * every path caught — a ledger that cannot be written is a stale page, which is
 * survivable; an exception here would fail an answer, which is not.
 */
function recordUsage(provider: string, model: string, feature: string, tokens: number): void {
  void import("@/db/queries/ai-usage")
    .then((m) => m.recordUsage({ provider, model, feature, tokens }))
    .catch(() => undefined);
}

/** What the vendor said when it refused: the words callers and the turn's memory read. */
function linkError(
  link: ChatLink,
  failure: (Error & { status?: number; retryAfter?: number | null }) | undefined,
  fallback: unknown,
): Error {
  if (!failure) return fallback instanceof Error ? fallback : new Error(String(fallback));
  if (failure.status === undefined) return failure;
  // A 200 the package refused (an empty answer) is not the vendor saying no.
  if (failure.status < 400)
    return Object.assign(new Error(`${link.provider.id} returned empty content`), {
      status: failure.status,
    });
  // Which limit was hit and how long to wait is in the body the package quotes.
  // Without it a rate-limited caller cannot tell "retry in 12s" from "you are
  // out for the day".
  recordRefusal(
    link,
    failure.message,
    failure.retryAfter ?? groqRetryAfterSeconds(failure.message),
    "requests",
  );
  // `status` is for the turn's memory: a 429 is "busy", not broken.
  return Object.assign(
    new Error(`${link.provider.id} ${failure.status}: ${failure.message.slice(0, 300)}`),
    {
      status: failure.status,
    },
  );
}

/**
 * One request to one link, sent by the shared AI package (`complete`,
 * `completeStream`): the address, the key, the deadline that also covers the
 * reply, the money rule and the free-call loop guard are its own. Loki sent
 * this request itself until 2026-12-26. Which link is asked, and what happens
 * after it fails, stays with `runTurn` in the caller: the chain handed over
 * here is this one link.
 */
async function callOneLink(
  link: ChatLink,
  prompt: string,
  o: Required<Pick<GroqOptions, "maxTokens" | "temperature" | "timeoutMs" | "reasoningEffort">> &
    Pick<GroqOptions, "systemPrompt" | "sink"> & { feature: string },
): Promise<{ text: string; tokens: number }> {
  const key = process.env[link.provider.keyEnv];
  if (!key) throw new Error(`${link.provider.keyEnv} not set`);

  const messages: ChatMessage[] = [];
  if (o.systemPrompt) messages.push({ role: "system", content: o.systemPrompt });
  messages.push({ role: "user", content: prompt });

  let failure: (Error & { status?: number; retryAfter?: number | null }) | undefined;
  const request = {
    messages,
    chain: [link],
    env: process.env,
    app: "LOKI",
    feature: o.feature,
    maxTokens: o.maxTokens,
    temperature: o.temperature,
    timeoutMs: o.timeoutMs,
    ...(supportsReasoningEffort(link.model)
      ? { extraBody: { reasoning_effort: o.reasoningEffort } }
      : {}),
    // What is left at this vendor, learned from the answer we already paid
    // for. Success AND refusal both disclose it, and the refusal is the more
    // valuable reading: it corrects a counter that had drifted optimistic.
    onQuota: recordReadings,
    onLinkFailure: (_link: unknown, error: Error) => {
      failure = error;
    },
  };

  let text: string;
  let tokens = 0;
  if (o.sink) {
    // Streamed: forward prose through the same gate the tool loop uses, so a
    // model that narrates a tool call cannot leak the plumbing here either.
    // This path matters more than it looks — when the free tiers are drained
    // the tool loop cannot run and EVERY turn arrives here, so a fallback that
    // did not stream meant the operator saw no streaming at all on exactly the
    // days the answers were slowest.
    let acc = "";
    const gate = createProseGate(o.sink.delta, o.sink.reset);
    try {
      for await (const delta of completeStream(request)) {
        if (delta.type !== "text") continue;
        acc += delta.text;
        gate.push(delta.text);
      }
    } catch (error) {
      throw linkError(link, failure, error);
    }
    gate.end();
    text = normaliseCitations(stripReasoning(acc)).trim();
  } else {
    let raw: unknown;
    try {
      raw = (await complete(request)).raw;
    } catch (error) {
      throw linkError(link, failure, error);
    }
    const data = raw as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { total_tokens?: number };
    };
    text = normaliseCitations(stripReasoning(data?.choices?.[0]?.message?.content ?? "")).trim();
    // The vendor's OWN count, never an estimate. Absent on some links, which is
    // why the ledger reads 0 as "did not say" rather than "cost nothing".
    tokens = Number(data?.usage?.total_tokens) || 0;
  }
  // A 200 with empty content is a failure for every caller here (they all parse
  // the text). Treating it as success would spend the fallback budget on
  // nothing and hand the caller an empty string to misparse.
  if (!text) throw new Error(`${link.provider.id} returned empty content`);
  return { text, tokens };
}

/**
 * Call the model chain and return the completion text plus WHAT ANSWERED.
 *
 * Throws only when every link failed — and the error names each attempt, so a
 * total outage reports which vendors were tried and why each refused, instead
 * of a single vendor's message standing in for the whole chain.
 */
export async function callTextDetailed(
  prompt: string,
  options: GroqOptions,
): Promise<TextCompletion> {
  const {
    maxTokens = 200,
    temperature = 0.2,
    timeoutMs = HTTP_TIMEOUT_SHORT_MS,
    systemPrompt,
    model = GROQ_FAST_MODEL,
    reasoningEffort = "low",
    fallback = true,
    sink,
    feature,
    payer,
  } = options;

  await admitPayer(payer);

  const chain = chainFrom(model);
  // `chainFrom` returns [] when no vendor key is configured at all, and drops
  // links whose key is absent. Falling back to the requested model keeps the
  // "no key" error identical to the one callers have always seen.
  const links: ChatLink[] =
    chain.length === 0
      ? [
          {
            provider: {
              id: "groq",
              baseUrl: GROQ_BASE_URL,
              keyEnv: "GROQ_API_KEY",
              models: [model],
              dailyTokens: 0,
            },
            model,
          },
        ]
      : fallback
        ? chain
        : [chain[0]];

  // Which link is asked first, what is skipped because it just refused or
  // answered empty, and who steps back when nobody waits: the package's turn.
  // The time is as before: each link gets the caller's `timeoutMs`.
  const attempts: { model: string; error: string }[] = [];
  try {
    const turn = await runTurn<TextCompletion>({
      chain: links,
      memory: turnMemory,
      priority: options.priority,
      linkMs: timeoutMs,
      lastMs: timeoutMs,
      budgetMs: timeoutMs * links.length,
      // The chain's own order is the rating: a model that is merely quicker never jumps the queue.
      standing: (model) => links.findIndex((l) => l.model === model),
      attempt: async (link, ask) => {
        try {
          // Per-ATTEMPT emission tracking: a link can die after writing to the
          // screen, and the next link answers from scratch, so what was read is
          // void and must be taken back rather than appended to.
          let emitted = false;
          const attemptSink: StreamSink | undefined = sink
            ? {
                delta: (t) => {
                  emitted = true;
                  sink.delta(t);
                },
                reset: sink.reset,
              }
            : undefined;
          const answered = await callOneLink(link, prompt, {
            maxTokens,
            temperature,
            timeoutMs: ask.timeoutMs,
            systemPrompt,
            reasoningEffort,
            sink: attemptSink,
            feature,
          }).catch((e) => {
            if (emitted) sink?.reset();
            throw e;
          });
          const text = answered.text;
          // What it cost, and who asked. Never awaited and never able to throw:
          // telemetry must not add latency to an answer someone is waiting for, nor
          // turn a good answer into a failed one.
          recordUsage(link.provider.id, link.model, feature, answered.tokens);
          await chargePayer(payer, {
            tokens: answered.tokens,
            inputChars: prompt.length + (systemPrompt?.length ?? 0),
            maxTokens,
          });
          // A fallback that fires SILENTLY hides the very fault it is compensating
          // for: the feature still works, so nothing looks wrong, while the primary
          // is dead. That is how the 2026-08-18 rot survived eight days. Real
          // traffic already knows — this just makes it say so, at zero token cost.
          if (attempts.length > 0) {
            console.warn(
              `[ai] fallback: ${link.provider.id}/${link.model} answered after ` +
                `${attempts.length} failed link(s) — ${attempts.map((a) => `${a.model}: ${a.error}`).join(" | ")}`,
            );
          }
          // Recorded once per call, not per link: a success on a later link is
          // still a success for the caller, and flagging it "degraded" here would
          // report the fallback doing its job as if it were a problem.
          recordAIHealthSuccess();
          return {
            text,
            model: link.model,
            provider: link.provider.id,
            attempts,
            tokens: answered.tokens,
          };
        } catch (err) {
          attempts.push({
            model: link.model,
            error: err instanceof Error ? err.message : String(err),
          });
          throw err;
        }
      },
    });
    return turn.value;
  } catch (err) {
    if (err instanceof TurnUnanswered && err.reason === "deferred") throw new AiDeferredError();
    if (!(err instanceof TurnUnanswered)) throw err;
  }

  const exhausted = new Error(
    `all ${attempts.length} model link(s) failed: ` +
      attempts.map((a) => `${a.model} → ${a.error}`).join(" | "),
  );
  recordAIHealthFailure(exhausted);
  throw exhausted;
}

/**
 * Call the model chain and return the completion text.
 * Throws if every link fails, no key is set, or the timeouts fire.
 */
export async function callGroqText(prompt: string, options: GroqOptions): Promise<string> {
  return (await callTextDetailed(prompt, options)).text;
}

export async function callGroqTranscribe(
  audio: Blob,
  mimeType = "audio/webm",
  // A mic take answers in seconds; a twenty-minute memo segment does not.
  timeoutMs = HTTP_TIMEOUT_LONG_MS,
): Promise<string> {
  return (await callGroqTranscribeTimed(audio, mimeType, timeoutMs)).text;
}

/**
 * The same call, keeping WHEN each sentence was said (seconds from the start)
 * — what lets the site widget put a sentence under the part of the page that
 * was on screen while it was spoken.
 */
export async function callGroqTranscribeTimed(
  audio: Blob,
  mimeType = "audio/webm",
  timeoutMs = HTTP_TIMEOUT_LONG_MS,
): Promise<{ text: string; segments: Array<{ start: number; text: string }> }> {
  if (!process.env.GROQ_API_KEY) throw new Error("GROQ_API_KEY not set");

  // The request is the shared AI package's (`transcribe` over `speechChain`):
  // its address, its models, and the step from the fast model to the full one
  // when the fast one fails. Loki sent its own until 2026-12-26, for two things
  // the package could not do and now does (1.44): the vendor's segments, and
  // what it discloses about its limits.
  const ext = mimeType.split("/")[1]?.split(";")[0] ?? "webm";
  let last: (Error & { status?: number }) | undefined;
  let result;
  try {
    result = await transcribe({
      audio,
      filename: `audio.${ext}`,
      chain: speechChain(),
      env: process.env,
      app: "LOKI",
      feature: "transcribe",
      // Segments: per-segment no-speech estimates, so silence Whisper put words
      // to ("Thank you.") is dropped instead of sent as the person's turn.
      segments: true,
      timeoutMs,
      // transcribe-quota: Whisper draws on the same account as chat. An
      // unmetered transport is how a pool empties for reasons the page cannot
      // explain.
      onQuota: recordReadings,
      onLinkFailure: (_link, error) => {
        last = error;
      },
    });
  } catch (error) {
    // The words `transcribe.ts` reads to tell a dead key from a full pool.
    const cause = last ?? (error as Error);
    throw new Error(`groq transcribe ${last?.status ?? "failed"}: ${cause.message.slice(0, 200)}`);
  }
  const data = result.raw as WhisperVerbose;
  return { text: spokenText(data), segments: spokenSegments(data) };
}
