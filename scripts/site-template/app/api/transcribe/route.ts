import { ChainExhaustedError, transcribe } from "@bitbaum/ai-kit";
import { addressKey, foreign, refuse } from "@/lib/http";
import { limits, tooMany } from "@/lib/limits";

/**
 * The microphone's server leg for every text box: `{ audio, locale }` in,
 * `{ text }` out. Nothing is kept or logged. Works without an account,
 * so it counts by address and takes a short recording only.
 */
export const dynamic = "force-dynamic";
const MAX_AUDIO = 3 * 1024 * 1024;

export async function POST(request: Request) {
  const stop = foreign(request);
  if (stop) return stop;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_AUDIO + 4_096) {
    return refuse("too_long", 413);
  }
  const limited = limits.takes.check(`takes:${addressKey(request)}`);
  if (!limited.allowed) return tooMany(limited);
  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  const locale = form?.get("locale");
  if (!(audio instanceof Blob) || audio.size === 0) return refuse("bad_request", 400);
  if (audio.size > MAX_AUDIO) return refuse("too_long", 413);
  try {
    const { text } = await transcribe({
      audio,
      filename: audio instanceof File && audio.name ? audio.name : undefined,
      language: typeof locale === "string" ? locale : undefined,
      env: process.env,
      signal: request.signal,
    });
    return Response.json({ text });
  } catch (error) {
    if (error instanceof ChainExhaustedError) return refuse("busy", 503);
    throw error;
  }
}
