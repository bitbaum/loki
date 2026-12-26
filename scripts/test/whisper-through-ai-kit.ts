/**
 * Loki's transcription is the shared AI package's request, with Loki's reading
 * of the answer.
 * Run: npx tsx scripts/test/whisper-through-ai-kit.ts
 *
 * Loki sent its own Whisper request beside `@bitbaum/ai-kit`'s until
 * 2026-12-26. What must survive the move, each pinned here:
 *   1. segments are asked for, and a segment Whisper put to silence is dropped
 *   2. a failure still reads `groq transcribe <status>`, the words
 *      `src/lib/transcribe.ts` uses to tell a dead key from a full pool
 *   3. the fast model failing is followed by the full one (new: there was no
 *      second attempt before)
 */
import assert from "node:assert/strict";

process.env.GROQ_API_KEY = "test-groq-key";

import { callGroqTranscribeTimed } from "../../src/lib/groq";

const realFetch = globalThis.fetch;
type Call = { url: string; model: string; format: string; auth: string };
const calls: Call[] = [];

function stub(answer: (model: string) => Response) {
  calls.length = 0;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const form = init?.body as FormData;
    const model = String(form.get("model"));
    calls.push({
      url: String(url),
      model,
      format: String(form.get("response_format")),
      auth: new Headers(init?.headers).get("authorization") ?? "",
    });
    return answer(model);
  }) as typeof fetch;
}

const verbose = (
  segments: Array<{ start: number; text: string; no_speech_prob: number; avg_logprob?: number }>,
) =>
  new Response(JSON.stringify({ text: segments.map((s) => s.text).join(""), segments }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

async function main() {
  const audio = new Blob([new Uint8Array(2048)], { type: "audio/webm" });

  // 1. Segments asked for; the silent one dropped.
  stub(() =>
    verbose([
      { start: 0, text: " Deploy the site.", no_speech_prob: 0.01, avg_logprob: -0.2 },
      { start: 4, text: " Thank you.", no_speech_prob: 0.95, avg_logprob: -1.6 },
    ]),
  );
  const heard = await callGroqTranscribeTimed(audio, "audio/webm;codecs=opus");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "https://api.groq.com/openai/v1/audio/transcriptions");
  assert.equal(calls[0]!.format, "verbose_json");
  assert.equal(calls[0]!.auth, "Bearer test-groq-key");
  assert.equal(heard.text, "Deploy the site.");
  assert.deepEqual(
    heard.segments.map((s) => s.text.trim()),
    ["Deploy the site."],
  );

  // 2. A refusal keeps the words transcribe.ts reads.
  stub(() => new Response('{"error":{"message":"Rate limit reached"}}', { status: 429 }));
  await assert.rejects(callGroqTranscribeTimed(audio), /groq transcribe 429/);
  stub(() => new Response('{"error":{"message":"Invalid API Key"}}', { status: 401 }));
  await assert.rejects(callGroqTranscribeTimed(audio), /groq transcribe 401/);

  // 3. The fast model failing is followed by the full one.
  stub((model) =>
    model === "whisper-large-v3-turbo"
      ? new Response("model overloaded", { status: 503 })
      : verbose([{ start: 0, text: " Still here.", no_speech_prob: 0.02, avg_logprob: -0.2 }]),
  );
  const second = await callGroqTranscribeTimed(audio);
  assert.deepEqual(
    calls.map((c) => c.model),
    ["whisper-large-v3-turbo", "whisper-large-v3"],
  );
  assert.equal(second.text, "Still here.");

  console.log("✓ whisper through ai-kit: segments, silence, failure words, second model");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    globalThis.fetch = realFetch;
  });
