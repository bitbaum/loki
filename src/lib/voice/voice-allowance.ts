/**
 * How much speech one account may have turned into text, or text into speech,
 * in a day. Both run on one shared free service that is counted in seconds of
 * sound, not in the tokens the chat share is counted in, so they carry their
 * own ceiling. Generous for a person talking to Loki all day; far below what
 * would leave everyone else without a microphone.
 */
import { hitActionRateLimit } from "@/db/queries/action-rate-limits";
import { isOperatorId } from "@/lib/auth/operator";
import { DAY_MS } from "@/lib/constants/time";

/** Past this size a recording is a memo of ten minutes or more, not a mic take. */
export const LONG_RECORDING_BYTES = 10 * 1024 * 1024;

export const VOICE_PER_DAY = { take: 300, long: 6, speak: 300 } as const;
export type VoiceUse = keyof typeof VOICE_PER_DAY;

const REFUSAL: Record<VoiceUse, string> = {
  take: "That is all the speech Loki can write down for you today. Type instead, or try again tomorrow.",
  long: "That is all the long recordings Loki can write down for you today. Short ones still work.",
  speak: "The studio voice has read all it can for you today. Your phone's own voice goes on.",
};

export function voiceUseOf(bytes: number): VoiceUse {
  return bytes > LONG_RECORDING_BYTES ? "long" : "take";
}

type Hit = (key: string, limit: number, windowMs: number) => Promise<boolean>;

/**
 * Count one use. Null when it may go ahead, else the sentence to show. A
 * counter that cannot be read never takes the microphone away.
 */
export async function voiceRefusal(
  userId: string,
  use: VoiceUse,
  hit: Hit = hitActionRateLimit,
): Promise<string | null> {
  if (isOperatorId(userId)) return null;
  const ok = await hit(`voice-${use}:${userId}`, VOICE_PER_DAY[use], DAY_MS).catch(() => true);
  return ok ? null : REFUSAL[use];
}
