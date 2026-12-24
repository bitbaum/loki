/**
 * The model seam for Loki's tool loop — one call, two tool protocols.
 *
 * Loki must work on models that will not always be frontier. The hard part is
 * that tool calling is where cheap models diverge most: some support OpenAI's
 * native `tools` field, some accept it and ignore it, some emit a plausible
 * *description* of a call instead of the call, and some have no support at all.
 * A loop built on native tool calling alone simply stops working on half the
 * models it is supposed to run on.
 *
 * So both protocols are always live:
 *
 *   NATIVE  — `tools` + `tool_calls`, used when the provider returns them.
 *   TEXT    — a line protocol the model writes into its ordinary reply:
 *
 *                 TOOL: search_people
 *                 ARGS: {"query": "Elena"}
 *
 * Every response is scanned for BOTH, and the results are merged. That is not
 * belt-and-braces: it is the single highest-yield behaviour here, because a
 * model that "narrates" a tool call in prose while native calling is enabled is
 * the most common small-model failure, and under a native-only parser that
 * narration reaches the user as a hallucinated result. Reading it as a real
 * call turns the failure into a working turn.
 *
 * The text protocol is line-based rather than nested JSON on purpose. An 8B
 * model reliably reproduces `TOOL:` / `ARGS:` on their own lines; the same
 * model routinely breaks nested-JSON escaping. The format is chosen for the
 * weakest model expected to run it, not the strongest.
 */
import { SAMPLING_REFUSED } from "@/config/model-vendors";
import {
  HTTP_TIMEOUT_LONG_MS,
  MODEL_CALL_TOTAL_MS,
  MODEL_FIRST_BYTE_OWN_MS,
  MODEL_STREAM_IDLE_MS,
} from "@/lib/constants/time";
import { createCallTimeout } from "@/lib/agent/call-timeout";
import { classifyGroqLimit, groqRetryAfterSeconds, humanizeWait } from "@/lib/agent/groq-error";
import {
  chainFrom,
  linkOutputTokens,
  linkPromptCeilingTokens,
  type ChatLink,
} from "@/config/chat-models";
import { isOwnEndpointLink, keyForLink, type OwnModel } from "@/lib/own-model";
import { guardedFetch } from "@/lib/models/endpoint-guard";
import { appUrl } from "@/lib/email";
import { recordAIHealthFailure, recordAIHealthSuccess } from "@/lib/ai/health";
import { recordVendorQuota, recordPreflightSkip, recordRefusal } from "@/lib/ai/record-quota";
import { readSseChunks } from "@/lib/agent/sse-stream";

/**
 * Write one tool-loop call to the usage ledger.
 *
 * Lazy import for the same reason `record-quota.ts` uses one: `@/db` throws at
 * MODULE INIT with no connection string, and this module is imported by tests
 * that touch no database.
 */
function recordUsage(provider: string, model: string, feature: string, tokens: number): void {
  void import("@/db/queries/ai-usage")
    .then((m) => m.recordUsage({ provider, model, feature, tokens }))
    .catch(() => undefined);
}

/**
 * The same, for a call on the user's OWN key: counted to that person, at
 * their vendor, in a ledger of their own (own_model_usage) — never in Loki's
 * pool meters above. Skipped when the chain carries no owner (tests).
 */
function recordOwnUsage(own: OwnModel, vendor: string, model: string, tokens: number): void {
  if (!own.userId) return;
  const userId = own.userId;
  void import("@/db/queries/own-model-usage")
    .then((m) => m.recordOwnUsage({ userId, vendor, model, tokens }))
    .catch(() => undefined);
}

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** Native protocol bookkeeping — echoed back so the provider can match calls. */
  tool_call_id?: string;
  name?: string;
};

export type ToolCall = {
  /** Native id when the provider gave one; synthesised for text-protocol calls. */
  id: string;
  name: string;
  args: Record<string, unknown>;
};

export type ModelTurn = {
  /** Prose the model produced, with any text-protocol call lines stripped. */
  text: string;
  /** Calls found via either protocol, de-duplicated. */
  toolCalls: ToolCall[];
  model: string;
  /**
   * Tokens this call actually cost, as the PROVIDER counted them.
   *
   * Reported rather than estimated because the budget being rationed is the
   * provider's, and our own char/4 estimate is only good enough for deciding
   * what fits in a prompt — billing a user's daily share against a guess would
   * drift a little every turn and a lot by evening. 0 when the provider omits
   * `usage`, which reads as "unknown", never as "free".
   */
  usageTokens: number;
  /**
   * Why this answer is not whole, or null when it is whole or unknowable.
   *
   * Carried rather than only logged so a caller can decide what an operator
   * sees. Nothing renders it yet: what a severed answer should LOOK like is a
   * product decision, and the grounding `Violation` channel that would be its
   * natural home is owned by @bitbaum/ai-kit, so widening it is a change to
   * make there, deliberately, not a side effect of this one.
   */
  cutOff: string | null;
};

/**
 * Extract text-protocol calls.
 *
 * Forgiving by design — every leniency here is a small-model behaviour observed
 * in practice rather than a hypothetical:
 *   - wraps the block in ``` fences
 *   - omits ARGS entirely for a no-argument tool
 *   - writes `TOOL: search_people(...)` with the parens it saw in the example
 *   - emits several calls in one reply
 * Rejecting any of these would fail the turn over formatting, which is the
 * failure mode this protocol exists to avoid.
 */
export function parseTextToolCalls(text: string, validNames: string[]): ToolCall[] {
  const calls: ToolCall[] = [];
  const valid = new Set(validNames);
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*(?:[-*>]\s*)?(?:\*\*)?TOOL(?:\*\*)?\s*[:=]\s*(.+?)\s*$/i.exec(lines[i]);
    if (!m) continue;
    // Tolerate `name(...)`, backticks, and trailing punctuation copied from prose.
    const name = m[1]
      .replace(/[`*]/g, "")
      .replace(/\(.*$/, "")
      .replace(/[.,;]$/, "")
      .trim();
    if (!valid.has(name)) continue;

    // ARGS may sit on the next non-empty line, or a couple below if the model
    // inserted a fence. Scan a short window rather than requiring adjacency.
    let args: Record<string, unknown> = {};
    for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
      const a = /^\s*(?:[-*>]\s*)?(?:\*\*)?ARGS(?:\*\*)?\s*[:=]\s*(.*)$/i.exec(lines[j]);
      if (a) {
        // The object may continue past this line — a model that opens a ```json
        // fence puts the brace on the NEXT line, and a pretty-printed object
        // spans several. Join forward to the end of the window and let the
        // brace-matching parser find where it actually closes; taking only the
        // ARGS line would silently yield {} and drop the model's arguments.
        const rest = lines.slice(j, Math.min(j + 8, lines.length)).join("\n");
        args = safeJsonObject(a[1]) ?? safeJsonObject(rest.replace(/^[^:]*[:=]/, "")) ?? {};
        break;
      }
      // A new TOOL line means this call simply had no arguments.
      if (/^\s*(?:\*\*)?TOOL(?:\*\*)?\s*[:=]/i.test(lines[j])) break;
    }
    calls.push({ id: `text_${calls.length}_${name}`, name, args });
  }
  return calls;
}

/** Parse a JSON object, tolerating fences and trailing prose. Null if hopeless. */
function safeJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  // `null` and `{}` must stay distinguishable. Returning `{}` for "nothing
  // parseable here" would satisfy the caller's `??` fallback and silently
  // discard arguments that were merely on the NEXT line — which is exactly what
  // a model does when it opens a ```json fence after `ARGS:`.
  if (!cleaned) return null;
  if (cleaned === "{}") return {};
  const start = cleaned.indexOf("{");
  if (start === -1) return null;
  // Walk to the matching brace so trailing commentary does not break the parse.
  let depth = 0;
  for (let i = start; i < cleaned.length; i++) {
    if (cleaned[i] === "{") depth++;
    else if (cleaned[i] === "}") {
      depth--;
      if (depth === 0) {
        try {
          const parsed: unknown = JSON.parse(cleaned.slice(start, i + 1));
          return parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Drop a reasoning model's `<think>…</think>` preamble.
 *
 * ── Why this lives here, at the model seam ───────────────────────────────────
 * This repo already knew the trick — TWICE, in `frontier/propose.ts` and
 * `orchestration/dod-gate.ts` — and both copies exist to make JSON parse. The
 * one path where a HUMAN reads the text had none, so a turn on a reasoning
 * model persisted its own chain-of-thought and rendered it as the answer:
 *
 *     ...`.
 *
 *     Everything is clean and strictly compliant.
 *     </think>An opinion or assessment is: Not in your data.
 *
 * A fix applied at three call sites is a fix waiting to be forgotten at the
 * fourth. Cleaning the model's output belongs at the boundary where it ENTERS
 * the system, next to `stripToolCallLines`, which is the same category of job.
 *
 * `lastIndexOf` rather than a regex is deliberate and not laziness: the leak
 * above has a CLOSING tag and no opening one, because the head of the reasoning
 * was lost before it reached us. A `<think>[\s\S]*?</think>` pattern matches
 * nothing there and would have left the whole thing on screen. Taking
 * everything after the last close tag is correct whether or not the opener
 * survived.
 *
 * It also protects the grounding check, which was being run over the model's
 * private reasoning as though it were the answer.
 */
export function stripReasoning(text: string): string {
  const end = text.lastIndexOf("</think>");
  return end === -1 ? text : text.slice(end + "</think>".length).trimStart();
}

/**
 * Rewrite a citation the model wrote in FULLWIDTH brackets as ASCII.
 *
 * Observed live on nemotron: `【F16】` instead of `[F16]`. Both readers of a
 * citation are ASCII-only, so the two failures compound and neither is loud:
 *
 *   - the VERIFIER matches `/\[[FD]\d+\]/`, so it sees no citations at all and
 *     the `unknown-citation` check silently has nothing to check;
 *   - the RENDERER matches the same shape, so the handle is not recognised as a
 *     citation and is printed verbatim — a raw `【F16】` sitting in the prose,
 *     which the transcript's own rule calls "strictly worse than clean prose".
 *
 * Normalising at the seam fixes both at once, and has to happen BEFORE
 * verification rather than in the renderer, or the check stays blind.
 */
export function normaliseCitations(text: string): string {
  return text.replace(/[【［]\s*([FD]\d+(?:\s*,\s*[FD]\d+)*)\s*[】］]/gi, (_m, ids: string) =>
    `[${ids.replace(/\s+/g, "")}]`.toUpperCase(),
  );
}

/**
 * Remove text-protocol lines from prose so a call the model narrated never
 * reaches the operator as if it were an answer.
 */
export function stripToolCallLines(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((l) => !/^\s*(?:[-*>]\s*)?(?:\*\*)?(?:TOOL|ARGS)(?:\*\*)?\s*[:=]/i.test(l))
    .join("\n")
    .replace(/```(?:json)?\s*```/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type NativeToolCall = { id?: string; function?: { name?: string; arguments?: string } };

export type ModelCallInput = {
  messages: ChatMessage[];
  tools: Array<Record<string, unknown>>;
  validToolNames: string[];
  /**
   * WHO is asking, for the spend ledger — "loki-chat", "loki-e2e".
   *
   * REQUIRED, and the reason is a hole this file had. `groq.ts` was metered and
   * called "one door"; it is not the door chat comes through. Every tool-loop
   * turn — the bulk of the traffic, and the only path Gemini serves — spent
   * tokens that `ai_usage` never saw, so the capacity page listed background
   * features only and a vendor that answers exclusively here could never appear
   * as having served at all.
   */
  feature: string;
  model?: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  /**
   * Estimated prompt size. Links whose per-call budget is smaller are SKIPPED
   * before any request is made — a preflight, not a failure. Without it a
   * prompt sized for a 128k-context vendor is first sent to Groq, refused as
   * "request too large", and the loop sheds facts to fit the vendor it should
   * simply have walked past.
   */
  promptTokens?: number;
  /**
   * The user's own model (see src/lib/own-model.ts). Present = walk ONLY that
   * chain, with its key from `own.env`, and keep it out of every record Loki
   * keeps about its OWN vendors: the quota page, refusals, usage, AI health.
   * A user's Anthropic account running dry is not Loki's Groq pool draining.
   */
  own?: OwnModel;
  /**
   * Present = stream this call and hand prose to the operator as it arrives.
   *
   * Absent = the old buffered behaviour, which every non-interactive caller
   * (probes, scheduled prompts, the form assist) still wants: there is nobody
   * watching a screen, and a stream is only more moving parts.
   */
  sink?: StreamSink;
};

/**
 * Where a streamed call sends prose while it is still being written.
 *
 * `reset` exists because a link can die AFTER it has emitted. The walker then
 * hands the turn to the next link, which starts the answer over from nothing —
 * so whatever the operator has already read is void and must be taken back,
 * not appended to. Without it a vendor failing at 80% of an answer produces a
 * visible splice of two different answers and nobody can tell which half is
 * real.
 */
export type StreamSink = {
  /** A chunk of prose that is safe to show. Tool-protocol lines never reach it. */
  delta: (text: string) => void;
  /** Discard everything emitted so far — another link is answering from scratch. */
  reset: () => void;
};

/**
 * Why one link refused, in the only terms the walker can act on.
 *
 * `size` and `daily` are separated from ordinary `capacity` because they demand
 * different moves, and conflating them has broken this loop twice — see
 * `groq-error.ts` for the full account.
 */
type FailureKind = "size" | "daily" | "capacity" | "other";

class LinkError extends Error {
  constructor(
    readonly kind: FailureKind,
    message: string,
  ) {
    super(message);
  }
}

/** One request to one (provider, model). Throws LinkError; never retries. */
async function callOneLink(
  link: ChatLink,
  input: ModelCallInput,
  tools: Array<Record<string, unknown>>,
  sampling = true,
): Promise<ModelTurn> {
  // Bounded by silence, not a stopwatch: a reasoning model on the user's own
  // key may think for a minute before its first token, and a long answer may
  // stream for two. What a hung vendor looks like is no byte at all, or bytes
  // that stop — see call-timeout.ts. The free chain keeps its 30 s first byte:
  // those are fast models, and 30 s of nothing there already means "down".
  const timeout = createCallTimeout({
    firstByteMs: input.timeoutMs ?? (input.own ? MODEL_FIRST_BYTE_OWN_MS : HTTP_TIMEOUT_LONG_MS),
    idleMs: MODEL_STREAM_IDLE_MS,
    totalMs: MODEL_CALL_TOTAL_MS,
  });
  try {
    return await callOneLinkWithin(link, input, tools, timeout, sampling);
  } catch (e) {
    const why = timeout.reason();
    if (why) throw new LinkError("other", `${link.model} ${why}`);
    throw e;
  } finally {
    timeout.done();
  }
}

async function callOneLinkWithin(
  link: ChatLink,
  input: ModelCallInput,
  tools: Array<Record<string, unknown>>,
  timeout: ReturnType<typeof createCallTimeout>,
  sampling = true,
): Promise<ModelTurn> {
  const key = keyForLink(link, input.own);
  // undefined = no key to send (the link is refused); "" = a user's keyless
  // endpoint, which gets no Authorization header rather than "Bearer ".
  if (key === undefined) {
    throw new LinkError(
      "other",
      input.own ? "your key is not available" : `${link.provider.keyEnv} not set`,
    );
  }

  // A person's own endpoint is the one host that is data, not config, and it
  // goes through the gated dialer (lib/models/endpoint-guard.ts). Every other
  // link's host is a fixed vendor from the table.
  const doFetch = isOwnEndpointLink(link) ? guardedFetch : fetch;
  const res = await doFetch(`${link.provider.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
      // OpenRouter attributes a call to an app only from these two headers.
      // Without them 7.6M of last month's 7.8M tokens on the fleet's shared
      // key read "Unknown" (2026-12-08), and nobody could tell which product
      // was using the free pool.
      ...(link.provider.baseUrl.includes("openrouter.ai")
        ? { "HTTP-Referer": appUrl(), "X-Title": "Loki" }
        : {}),
      ...(input.own?.extraHeaders ?? {}),
    },
    body: JSON.stringify({
      model: link.model,
      messages: input.messages,
      // Advertised, not depended on. Providers that reject an unknown field are
      // handled by the retry in the walker rather than by feature-detection
      // tables that would go stale the moment a provider ships a change.
      ...(tools.length > 0 ? { tools, tool_choice: "auto" } : {}),
      // `include_usage` is what keeps a streamed turn billable. Without it the
      // final chunk carries no `usage` and the turn would be charged 0 — the
      // day's ration would drain for free on exactly the turns an operator
      // watches, which are the expensive ones.
      ...(input.sink ? { stream: true, stream_options: { include_usage: true } } : {}),
      max_tokens: input.maxTokens ?? linkOutputTokens(link),
      ...(sampling ? { temperature: input.temperature ?? 0.2 } : {}),
    }),
    signal: timeout.signal,
  });
  // Headers are the first byte: the vendor is alive and answering.
  timeout.sawByte();

  // Learn what is left at this vendor from the answer we already paid for.
  // Success AND refusal both disclose it, and the refusal is the more valuable
  // reading — it corrects a local counter that had drifted optimistic. Never
  // awaited and never able to throw: a telemetry write must not be able to fail
  // an answer the operator is waiting for.
  // A person's own key is read too, into a row of their own — it is how
  // Settings can say what is left on THEIR account. Without a user id there is
  // nowhere to put it that is not the pool's row, so it is not recorded.
  const quotaOwner = input.own?.userId;
  const recordsQuota = !input.own || quotaOwner !== undefined;
  if (recordsQuota) recordVendorQuota(res.headers, link, quotaOwner);

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    // A 400 mentioning tools means this model cannot take the native field. The
    // walker retries the SAME link without it — the text protocol is already in
    // the prompt, so the turn still works. This is why the loop degrades to weak
    // models instead of failing on them.
    if (res.status === 400 && /tool/i.test(body) && tools.length > 0) {
      throw new LinkError("other", `native tools rejected: ${body.slice(0, 120)}`);
    }
    // Same shape for sampling: Anthropic's current models refuse any
    // `temperature` ("`temperature` is deprecated for this model"), which
    // failed every Claude turn on a person's own key (2026-12-07). Retried on
    // the same link without it, not looked up in a table of who accepts what.
    if (res.status === 400 && sampling && SAMPLING_REFUSED.test(body)) {
      throw new LinkError("other", `sampling rejected: ${body.slice(0, 120)}`);
    }
    if (res.status === 429) {
      const kind = classifyGroqLimit(body);
      const retryAfter = groqRetryAfterSeconds(body);
      const wait = humanizeWait(retryAfter);
      // The headers were already recorded above, and for Groq they are not the
      // whole story: the per-day TOKEN pool is stated only here, in the prose of
      // the refusal. Skipping this left the capacity page drawing a healthy
      // provider through an outage. A "size" 429 is deliberately excluded — it
      // reports THIS prompt being too big, which is a fact about the prompt and
      // not about how much allowance is left.
      if (kind !== "size" && recordsQuota) {
        recordRefusal(link, body, retryAfter, kind === "daily" ? "tokens" : "requests", quotaOwner);
      }
      // Keep the wording the shed ladder greps for — `loop.ts` recognises
      // "request too large" and retries with fewer facts.
      if (kind === "size") {
        throw new LinkError("size", `${link.model} 429 request too large: ${body.slice(0, 160)}`);
      }
      if (kind === "daily") {
        throw new LinkError(
          "daily",
          `${link.provider.id} 429 daily quota exhausted${wait ? ` (retry in ${wait})` : ""}: ${body.slice(0, 160)}`,
        );
      }
      throw new LinkError(
        "capacity",
        `${link.model} 429 rate-limited${wait ? ` (retry in ${wait})` : ""}`,
      );
    }
    throw new LinkError(
      "other",
      `${link.model} ${res.status}${body ? `: ${body.slice(0, 120)}` : ""}`,
    );
  }

  const raw = input.sink
    ? await readStreamedBody(res, input.sink, timeout.sawByte)
    : await readBufferedBody(res);
  // Reasoning first, then tool lines. Order matters: a model's `<think>` block
  // routinely REHEARSES the call it is about to make ("I should use TOOL:
  // search_people…"), and parsing that rehearsal as a real call runs a tool the
  // model only considered.
  const rawText = normaliseCitations(stripReasoning(raw.text)).trim();

  const native: ToolCall[] = raw.toolCalls
    .map((tc, i) => ({
      id: tc.id ?? `native_${i}`,
      name: tc.function?.name ?? "",
      args: safeJsonObject(tc.function?.arguments ?? "{}") ?? {},
    }))
    .filter((tc) => tc.name && input.validToolNames.includes(tc.name));

  // Merge, preferring native. A model sometimes emits BOTH — the native call and
  // a prose echo of it — and running the tool twice wastes a round trip and can
  // double-propose an action, so dedupe on name+args.
  const seen = new Set(native.map((c) => `${c.name}:${JSON.stringify(c.args)}`));
  const fromText = parseTextToolCalls(rawText, input.validToolNames).filter((c) => {
    const k = `${c.name}:${JSON.stringify(c.args)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const cutOff = cutOffReason(raw.finishReason);
  // Said out loud, because until now it was said nowhere: the answer above is
  // not the whole answer, and every other signal on this path — no throw, a
  // 200, a plausible-looking paragraph — says it is. Warn only when there is
  // prose to be severed; a tool-call round legitimately carries no text.
  if (cutOff && rawText.length > 0) {
    console.warn(
      `[loki] ${link.provider.id}/${link.model} cut the answer off: ${cutOff} ` +
        `(${rawText.length} chars kept)`,
    );
  }

  return {
    text: stripToolCallLines(rawText),
    toolCalls: [...native, ...fromText],
    model: `${link.provider.id}/${link.model}`,
    cutOff,
    usageTokens: Math.max(0, Math.round(raw.usageTokens)),
  };
}

/**
 * Did the vendor say it cut the answer off?
 *
 * Returns a human reason when the answer is NOT whole, null when it is — or
 * when we cannot tell, which is a third state and must not be reported as a
 * problem: a vendor that omits `finish_reason` has told us nothing, and
 * warning on silence would cry wolf on every provider that stays quiet.
 *
 * Why this exists at all: nothing in this repo read `finish_reason` — the
 * field arrives in the very frames already parsed for `usage` and was dropped,
 * so a severed answer was stored and rendered exactly like a complete one. Seen
 * in prod on 2026-09-18: a reply ending mid-word, at `running on \`research-`,
 * with an unclosed backtick and no indication anywhere that anything was
 * missing. `frontier/propose.ts` carries a comment about the same thing
 * ("a third was cut in half") worked around by raising a number rather than by
 * noticing the condition.
 */
export function cutOffReason(finishReason: string | null | undefined): string | null {
  if (!finishReason) return null; // absent — unknown, not broken
  switch (finishReason) {
    // A finished answer, and a model that stopped to call a tool: both whole.
    case "stop":
    case "tool_calls":
    case "function_call":
    case "end_turn":
      return null;
    case "length":
    case "max_tokens":
    case "MAX_TOKENS":
      return "ran out of output budget";
    case "content_filter":
    case "safety":
    case "SAFETY":
    case "recitation":
    case "RECITATION":
      return `stopped by the AI company's filter (${finishReason})`;
    default:
      // Unrecognised is reported VERBATIM rather than swallowed or guessed at.
      // Vendors add reasons; a new one meaning "cut off" must not read as
      // "fine" just because this switch predates it.
      return `unrecognised stop reason (${finishReason})`;
  }
}

/** What both body readers produce, before either protocol is parsed. */
type RawBody = {
  text: string;
  toolCalls: NativeToolCall[];
  usageTokens: number;
  /** Null when the vendor omitted it — unknown, never assumed complete. */
  finishReason: string | null;
};

/** The whole reply at once — the shape every non-streaming caller gets. */
async function readBufferedBody(res: Response): Promise<RawBody> {
  const data = (await res.json()) as {
    choices?: Array<{
      message?: { content?: string; tool_calls?: NativeToolCall[] };
      finish_reason?: string | null;
    }>;
    usage?: { total_tokens?: number };
  };
  const msg = data.choices?.[0]?.message;
  return {
    text: msg?.content ?? "",
    toolCalls: msg?.tool_calls ?? [],
    usageTokens: data.usage?.total_tokens ?? 0,
    finishReason: data.choices?.[0]?.finish_reason ?? null,
  };
}

/** Matches a text-protocol call line in either of the shapes models emit. */
const TOOL_LINE_RE = /^\s*(?:[-*>]\s*)?(?:\*\*)?(?:TOOL|ARGS)(?:\*\*)?\s*[:=]/i;
/** The start of a line that can only be prose: words, and not a call's. */
const PROSE_START_RE = /^(?:[-*>]\s+)?(?:\*\*)?(?!TOOL|ARGS)[\p{L}\p{N}"'(„«“][^\n]{4,}/iu;

/** How much of an unfinished line is safe to show: whole words of plain prose. */
function safeLength(line: string): number {
  if (!PROSE_START_RE.test(line)) return 0;
  const holds = [
    line.indexOf("<"),
    line.lastIndexOf("[") > line.lastIndexOf("]") ? line.lastIndexOf("[") : -1,
    line.lastIndexOf("【") > line.lastIndexOf("】") ? line.lastIndexOf("【") : -1,
  ].filter((at) => at !== -1);
  return line.slice(0, Math.min(line.length, ...holds)).lastIndexOf(" ") + 1;
}

/**
 * Releases prose to a watching operator, and nothing else.
 *
 * Extracted from the stream reader so the one rule that can leak plumbing onto
 * someone's screen is testable without a provider, a socket, or a model. Two
 * properties, both load-bearing:
 *
 *   NO HALF CALLS  — a chunk ending in `TOO` could still become `TOOL:`, so
 *                      a line is held until its first words prove it is prose.
 *                      From then on its whole words go out as they arrive (a
 *                      one-paragraph answer has no newline before its end, and
 *                      used to appear all at once after ten silent seconds).
 *                      A `<` holds the rest until its line is done (it may open
 *                      `<think>`), an open `[` until its bracket closes. The buffered path
 *                      strips call lines before anyone sees them; a naive
 *                      stream would show them and delete them a second later.
 *   ONCE SHUT, SHUT  — a call's `ARGS:` object spans several lines and a model
 *                      may fence it, so after a TOOL/ARGS line the rest of this
 *                      call is the call, not the answer.
 *
 * `end()` releases the final line, which has no newline to prove it complete —
 * the stream ending is that proof.
 */
export function createProseGate(
  emit: (text: string) => void,
  /**
   * Take back everything shown so far.
   *
   * Needed for the leak shape actually seen in production: reasoning that
   * arrives with NO opening tag, because its head was lost upstream. Nothing
   * can tell that text is a model thinking out loud until `</think>` finally
   * appears — so the gate shows it, then retracts it the moment the tag proves
   * what it was. Without this the operator reads the reasoning and it stays on
   * screen until the persisted turn replaces it at the very end.
   */
  onReset?: () => void,
) {
  let pending = "";
  let shut = false;
  let sawOpen = false;
  let released = false;
  // A reasoning model opens with `<think>` and writes for several seconds
  // before the answer begins. Streaming that is worse than streaming nothing:
  // it shows the operator the model talking to itself, then deletes it when the
  // real answer replaces it.
  let thinking = false;
  // How much of the line now arriving is already on screen.
  let shown = 0;

  const release = (line: string) => {
    const already = shown;
    shown = 0;
    if (shut) return;

    // A close tag ends the reasoning wherever it appears — including on a line
    // that never had an opener, which is exactly how the leak arrived. Whatever
    // precedes it on this line is reasoning; whatever follows is the answer.
    const close = line.lastIndexOf("</think>");
    if (close !== -1) {
      // A close tag with no opener means everything already shown was
      // reasoning. Retract it rather than leaving it above the real answer.
      if (!sawOpen && released) {
        onReset?.();
        released = false;
      }
      thinking = false;
      sawOpen = false;
      const after = line.slice(close + "</think>".length);
      if (after.trim()) release(after);
      return;
    }
    if (thinking) return;
    if (line.includes("<think>")) {
      thinking = true;
      sawOpen = true;
      // Anything before the opener is ordinary prose and is owed to the reader.
      const before = line.slice(0, line.indexOf("<think>"));
      if (before.trim()) {
        emit(`${before.slice(already)}\n`);
        released = true;
      }
      return;
    }

    if (TOOL_LINE_RE.test(line)) {
      shut = true;
      return;
    }
    emit(`${line.slice(already)}\n`);
    released = true;
  };

  /** The whole words of a line that is still being written. */
  const releasePart = () => {
    if (shut || thinking) return;
    const safe = safeLength(pending);
    if (safe <= shown) return;
    emit(pending.slice(shown, safe));
    shown = safe;
    released = true;
  };

  return {
    push(chunk: string) {
      pending += chunk;
      const parts = pending.split("\n");
      pending = parts.pop() ?? "";
      for (const part of parts) release(part);
      releasePart();
    },
    end() {
      if (pending) release(pending);
      pending = "";
    },
  };
}

/**
 * The reply as it is written, forwarding prose to the sink.
 *
 * Two things make this more than a `for await` over lines:
 *
 * 1. **Tool-protocol lines must never reach the operator.** A weak model
 *    narrates its calls as `TOOL:` / `ARGS:` lines (see `parseTextToolCalls`),
 *    and the buffered path strips them before anyone sees them. A naive stream
 *    would show the operator the plumbing first and delete it a second later.
 *    So a line is held until it is plainly prose — a half-arrived `TOO` can
 *    still turn out to be `TOOL:` — and once a `TOOL:` line appears the rest of
 *    the message is that call (its `ARGS:` object spans several lines), so the
 *    gate shuts for the remainder of the call.
 *
 * 2. **The stream is a preview, never the record.** What is persisted is the
 *    buffered text put through `stripToolCallLines`, and the client swaps the
 *    streamed preview for it when the turn lands. The two agree in the ordinary
 *    case; where they disagree the persisted text wins, because it is the one
 *    that was parsed rather than guessed at line boundaries.
 */
// Exported for scripts/test/cut-off-answer.ts, which drives it with real SSE
// frames. The rule worth pinning is an ORDERING one and is invisible to review:
// the frame carrying `finish_reason` usually carries no delta, so reading the
// stop reason after the `if (!delta) return` guard throws away the only field
// that says whether the prose above is whole.
export async function readStreamedBody(
  res: Response,
  sink: StreamSink,
  onByte?: () => void,
): Promise<RawBody> {
  const body = res.body;
  if (!body) throw new LinkError("other", "streamed response had no body");

  let text = ""; // everything the model wrote, gate or no gate
  let usageTokens = 0;
  // Rides the last chunk of the choice, like `usage`. Kept as LAST-WINS rather
  // than first: a vendor that repeats it must not have an early null stick.
  let finishReason: string | null = null;
  const calls = new Map<number, { id?: string; name: string; args: string }>();
  const gate = createProseGate(sink.delta, sink.reset);

  await readSseChunks(
    body,
    (chunk) => {
      // Usage rides the final chunk (stream_options.include_usage) and is what
      // the day's budget is charged against — never estimated.
      if (chunk.usage?.total_tokens) usageTokens = chunk.usage.total_tokens;

      const stop = chunk.choices?.[0]?.finish_reason;
      if (stop) finishReason = stop;

      const delta = chunk.choices?.[0]?.delta;
      // NB: read the stop reason BEFORE this guard. The frame that carries
      // `finish_reason` routinely carries an empty delta, so returning early on a
      // missing delta would throw away the only field that says whether the
      // answer above is whole.
      if (!delta) return;

      if (delta.content) {
        text += delta.content;
        gate.push(delta.content);
      }

      // Native calls arrive in fragments keyed by index: the name lands in the
      // first fragment and the JSON arguments accumulate across many.
      for (const tc of delta.tool_calls ?? []) {
        const idx = tc.index ?? 0;
        const slot = calls.get(idx) ?? { name: "", args: "" };
        if (tc.id) slot.id = tc.id;
        if (tc.function?.name) slot.name += tc.function.name;
        if (tc.function?.arguments) slot.args += tc.function.arguments;
        calls.set(idx, slot);
      }
    },
    onByte,
  );

  // The trailing line has no newline to prove it complete, but the stream
  // ending proves it.
  gate.end();

  return {
    text,
    toolCalls: [...calls.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, c]) => ({ id: c.id, function: { name: c.name, arguments: c.args } })),
    usageTokens,
    finishReason,
  };
}

/**
 * One link, with NO fallback — for probes and diagnostics.
 *
 * Production uses the chain walker below. This exists because a walk cannot give
 * a verdict PER MODEL: it reports whoever answered, so probing "is gemma usable?"
 * through it would happily return a Groq success and call gemma fine. Pinning a
 * model into the chain on that evidence is how free-model rot goes unnoticed.
 */
export async function callModelLinkOnce(link: ChatLink, input: ModelCallInput): Promise<ModelTurn> {
  let tools = input.tools;
  let sampling = true;
  for (let attemptNo = 0; ; attemptNo++) {
    try {
      return await callOneLink(link, input, tools, sampling);
    } catch (e) {
      if (attemptNo < 2 && e instanceof LinkError) {
        if (/native tools rejected/.test(e.message) && tools.length > 0) {
          tools = [];
          continue;
        }
        if (/sampling rejected/.test(e.message) && sampling) {
          sampling = false;
          continue;
        }
      }
      throw e;
    }
  }
}

/**
 * One model turn, taken by the first link in the chain that answers.
 *
 * The walk encodes what each refusal actually means:
 *
 *   size     — this prompt exceeds THIS vendor's per-request allowance. Another
 *              vendor may have a far larger window (Groq meters ~12k tokens per
 *              minute; the OpenRouter free models carry 128k–1M context), so the
 *              walk continues. Only when EVERY link says size is the size error
 *              surfaced — that is the signal `loop.ts` sheds facts on, and it
 *              must not fire while a link that could have answered remains.
 *   daily    — this VENDOR is done until its budget resets. Every remaining
 *              model of that vendor draws on the same exhausted pool, so they
 *              are skipped wholesale rather than tried one by one.
 *   capacity — a momentary window. Advance; a different model or vendor has its
 *              own window.
 *
 * If the whole chain refuses on capacity alone, the windows are short by
 * definition, so wait ONCE, bounded, and walk it again: a 20s-slower right
 * answer beats falling back to a path that cannot read the tables the question
 * is about.
 */
export async function callModelWithTools(
  input: ModelCallInput & { /** Internal: set after the one bounded wait. */ waited429?: boolean },
): Promise<ModelTurn> {
  const chain = input.own ? input.own.chain : chainFrom(input.model ?? process.env.LOKI_MODEL);
  if (chain.length === 0) {
    const error = new Error("no chat model configured (set GROQ_API_KEY or OPENROUTER_API_KEY)");
    recordAIHealthFailure(error);
    throw error;
  }

  const failures: string[] = [];
  const kinds = new Set<FailureKind>();
  const drained = new Set<string>();

  const skipped: string[] = [];
  for (const link of chain) {
    if (drained.has(link.provider.id)) continue;
    // The budgets below are Loki's FREE-tier windows. A user's own key is sized
    // by their vendor, which says so itself if a prompt is too big.
    if (input.promptTokens !== undefined && !input.own) {
      // The CEILING, not the sizing budget: skipping a link that would have
      // answered costs a 25-second detour and one of 50 daily free requests,
      // while trying one that refuses costs a 1-second 429. See
      // linkPromptCeilingTokens for the measurement behind that asymmetry.
      const budget = linkPromptCeilingTokens(link);
      if (input.promptTokens > budget) {
        skipped.push(
          `${link.provider.id}/${link.model} (prompt ~${input.promptTokens} > ${budget})`,
        );
        // Record the skip, because "never called" and "called and empty" look
        // identical on a dashboard and mean opposite things. Without this the
        // settings page told the operator Groq was waiting to be measured,
        // while every turn was walking past it for a reason they could fix.
        recordPreflightSkip(link, input.promptTokens, budget);
        continue;
      }
    }
    // At most three attempts on one link: as asked; without the native
    // `tools` field for a model that rejected it; without `temperature` for
    // one that refuses sampling parameters. Each refusal drops only what it
    // named, so a model refusing both still gets its turn.
    let tools: Array<Record<string, unknown>> = input.tools;
    let sampling = true;
    for (let attemptNo = 0; attemptNo < 3; attemptNo++) {
      // Per-ATTEMPT emission tracking. A link can fail after it has already
      // written prose to the screen; the next link then answers from scratch,
      // so what the operator has read is void and has to be taken back rather
      // than appended to (see StreamSink.reset).
      let emitted = false;
      const outer = input.sink;
      const attempt: ModelCallInput = outer
        ? {
            ...input,
            sink: {
              delta: (t) => {
                emitted = true;
                outer.delta(t);
              },
              reset: outer.reset,
            },
          }
        : input;
      try {
        const turn = await callOneLink(link, attempt, tools, sampling);
        if (failures.length > 0 || skipped.length > 0) {
          console.warn(
            `[loki] answered on ${turn.model}` +
              (skipped.length ? ` after skipping ${skipped.join(", ")}` : "") +
              (failures.length
                ? ` after ${failures.length} refusal(s): ${failures.join("; ")}`
                : ""),
          );
        }
        // Recorded once per top-level call — a later link answering is the
        // fallback doing its job, not a health problem.
        // What it cost, charged to the caller that asked. Fire-and-forget and
        // caught, like every other write on this path: telemetry must not be
        // able to fail an answer someone is waiting for. Neither applies to a
        // user's own key — it is their vendor's meter, not Loki's.
        if (!input.own) {
          recordAIHealthSuccess();
          recordUsage(link.provider.id, link.model, input.feature, turn.usageTokens);
        } else {
          recordOwnUsage(input.own, link.provider.id, link.model, turn.usageTokens);
        }
        return turn;
      } catch (e) {
        if (emitted) outer?.reset();
        const err =
          e instanceof LinkError
            ? e
            : new LinkError("other", e instanceof Error ? e.message : String(e));
        // Retry this same link without what it refused, once each.
        if (err.kind === "other" && /native tools rejected/.test(err.message) && tools.length > 0) {
          tools = [];
          continue;
        }
        if (err.kind === "other" && /sampling rejected/.test(err.message) && sampling) {
          sampling = false;
          continue;
        }
        failures.push(err.message);
        kinds.add(err.kind);
        if (err.kind === "daily") drained.add(link.provider.id);
        break;
      }
    }
  }

  // Every link refused on a momentary window — the one case where waiting is
  // the right move rather than a wasted 25 seconds.
  if (!input.waited429 && kinds.has("capacity") && !kinds.has("size")) {
    console.warn(`[loki] whole chain rate-limited — waiting 15s for a window`);
    await new Promise((r) => setTimeout(r, 15_000));
    return callModelWithTools({ ...input, waited429: true });
  }

  // Every link was skipped on size and none was even tried: that is a `size`
  // outcome too — the caller's one move is to shed and retry. Not a health
  // failure, for the same reason a provider-side size refusal is not.
  if (failures.length === 0 && skipped.length > 0) {
    throw new Error(`request too large on every model: skipped ${skipped.join(", ")}`);
  }

  // Surface the most ACTIONABLE failure, not the last one. Only `size` gives the
  // caller something to do (shed facts and retry), so it wins when present.
  const summary = [...failures, ...skipped.map((s) => `skipped ${s}`)].join("; ");
  const exhausted = kinds.has("size")
    ? new Error(`request too large on every model: ${summary}`)
    : kinds.has("daily")
      ? new Error(`daily quota exhausted: ${summary}`)
      : new Error(`no chat model answered: ${summary}`);
  // `size` is a request-shape problem, not a vendor outage — recording it as
  // AI-down would make /api/health flap on prompts that are simply too big,
  // which is a caller bug (see loop.ts's shedding), not a chain failure.
  if (!kinds.has("size") && !input.own) recordAIHealthFailure(exhausted);
  throw exhausted;
}
