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
 * The request itself is the shared AI package's (`complete`), one link at a
 * time: Loki sent its own until 2026-12-26. Which models are asked, and in
 * what order, is still this product's table (`config/vision-models.ts`).
 */
import { complete, type ChatMessage, type ContentPart } from "@bitbaum/ai-kit";
import { usableVisionChain } from "@/config/vision-models";
import { HTTP_TIMEOUT_XL_MS } from "@/lib/constants/time";
import { recordAIHealthFailure, recordAIHealthSuccess } from "@/lib/ai/health";
import { recordReadings } from "@/lib/ai/record-quota";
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

  const content: ContentPart[] = [
    { type: "text", text: input.prompt },
    ...input.images.slice(0, MAX_IMAGES).map((img): ContentPart => ({
      type: "image_url",
      image_url: { url: `data:${normalizeMime(img.mimeType)};base64,${img.dataBase64}` },
    })),
  ];
  const messages: ChatMessage[] = [
    ...(input.systemPrompt ? [{ role: "system" as const, content: input.systemPrompt }] : []),
    { role: "user", content },
  ];

  const failures: string[] = [];
  for (const { provider, model } of chain) {
    let refused: (Error & { status?: number }) | undefined;
    try {
      const answer = await complete({
        messages,
        // Vision draws on the SAME vendor pools as chat, and carries no
        // dailyTokens of its own, so the meter is handed 0 rather than a
        // second, disagreeing number.
        chain: [{ provider: { ...provider, dailyTokens: 0 }, model }],
        env: process.env,
        app: "LOKI",
        feature: "vision",
        maxTokens: input.maxTokens ?? 900,
        timeoutMs: input.timeoutMs ?? HTTP_TIMEOUT_XL_MS,
        // A screenshot read spends Groq tokens that then are not there for a
        // Loki turn: what the vendor discloses is recorded like a chat's.
        onQuota: recordReadings,
        onLinkFailure: (_link, error) => {
          refused = error;
        },
      });
      const data = answer.raw as { choices?: Array<{ message?: { content?: string } }> };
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
      if (refused?.status !== undefined && refused.status >= 400)
        failures.push(`${model}: HTTP ${refused.status}`);
      else if (refused?.status !== undefined) failures.push(`${model}: empty response`);
      else {
        const cause = refused ?? e;
        failures.push(`${model}: ${cause instanceof Error ? cause.message.slice(0, 60) : "error"}`);
      }
    }
  }

  const exhausted = new Error(`all vision models failed — ${failures.join("; ")}`);
  recordAIHealthFailure(exhausted);
  throw exhausted;
}
