/**
 * Provider-agnostic image analysis — replaces the hardcoded Groq vision call.
 *
 * Walks `usableVisionChain()` and returns the first real answer. "Real" is
 * doing work there: a model in this space can return HTTP 200 with EMPTY
 * content (observed with nvidia/nemotron-nano-12b-v2-vl), and a client that
 * accepts that reports a successful analysis of nothing — which reads to the
 * user as "the screenshot contained nothing notable" rather than as a failure.
 * Empty is therefore treated as a failed link and the chain continues.
 *
 * Every provider speaks the OpenAI chat-completions multimodal shape, so this
 * is one request builder rather than a client per vendor.
 */
import { usableVisionChain } from "@/config/vision-models";
import { HTTP_TIMEOUT_XL_MS } from "@/lib/constants/time";
import { recordAIHealthFailure, recordAIHealthSuccess } from "@/lib/ai/health";
import { recordVendorQuota } from "@/lib/ai/record-quota";
import { admitPayer, chargePayer, type AiPayer } from "@/lib/ai-budget/payer";
import { PICTURE_TOKENS_ESTIMATE } from "@/lib/feedback/verify-live-rules";

export type VisionImage = { mimeType: string; dataBase64: string; name?: string };

/** Providers reject `image/jpg`; normalise the one alias that shows up. */
function normalizeMime(mime: string): string {
  const m = mime.toLowerCase().trim();
  return m === "image/jpg" ? "image/jpeg" : m;
}

/** Most vision endpoints cap images per request; keep well inside every limit. */
const MAX_IMAGES = 5;

export type VisionResult = { text: string; model: string };

/**
 * Analyse images with the first model in the chain that answers.
 *
 * Throws only when EVERY link fails, with the per-link reasons joined — so the
 * caller can tell the user "no vision provider is configured" apart from "the
 * model rate-limited", which are very different things to act on.
 */
export async function analyzeImages(input: {
  /** Whose free answers this reading comes out of (lib/ai-budget/payer). */
  payer: AiPayer;
  prompt: string;
  images: VisionImage[];
  systemPrompt?: string;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<VisionResult> {
  await admitPayer(input.payer);
  const chain = usableVisionChain();
  if (chain.length === 0) {
    const error = new Error(
      "no vision model configured (set OPENROUTER_API_KEY, or GROQ_VISION_MODEL if Groq has one again)",
    );
    recordAIHealthFailure(error);
    throw error;
  }

  const content = [
    { type: "text", text: input.prompt },
    ...input.images.slice(0, MAX_IMAGES).map((img) => ({
      type: "image_url",
      image_url: { url: `data:${normalizeMime(img.mimeType)};base64,${img.dataBase64}` },
    })),
  ];
  const messages = [
    ...(input.systemPrompt ? [{ role: "system", content: input.systemPrompt }] : []),
    { role: "user", content },
  ];

  const failures: string[] = [];
  for (const { provider, model } of chain) {
    try {
      const res = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env[provider.keyEnv]}`,
        },
        body: JSON.stringify({ model, messages, max_tokens: input.maxTokens ?? 900 }),
        signal: AbortSignal.timeout(input.timeoutMs ?? HTTP_TIMEOUT_XL_MS),
      });

      // Vision draws on the SAME vendor pools as chat — a screenshot read
      // spends Groq tokens that then are not there for a Loki turn. Its own
      // chain, its own transport, but one budget, so it reports here too.
      // The vision chain carries no dailyTokens of its own — it spends the same
      // vendor budget the chat chain declares — so the meter is handed 0 rather
      // than a second, disagreeing number.
      recordVendorQuota(res.headers, { provider: { ...provider, dailyTokens: 0 }, model });

      if (!res.ok) {
        failures.push(`${model}: HTTP ${res.status}`);
        continue;
      }
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = (data.choices?.[0]?.message?.content ?? "").trim();
      if (!text) {
        // 200 with no content — a real, observed shape. Not an answer.
        failures.push(`${model}: empty response`);
        continue;
      }
      // Recorded once per top-level call — a later link answering is the
      // fallback doing its job, not a health problem.
      recordAIHealthSuccess();
      await chargePayer(input.payer, {
        tokens: PICTURE_TOKENS_ESTIMATE * Math.min(input.images.length, MAX_IMAGES),
        inputChars: 0,
        maxTokens: 0,
      });
      return { text, model: `${provider.id}/${model}` };
    } catch (e) {
      failures.push(`${model}: ${e instanceof Error ? e.message.slice(0, 60) : "error"}`);
    }
  }

  const exhausted = new Error(`all vision models failed — ${failures.join("; ")}`);
  recordAIHealthFailure(exhausted);
  throw exhausted;
}
