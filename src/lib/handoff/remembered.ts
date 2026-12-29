/**
 * What Loki remembers of a session for whoever goes on with it: the end of the
 * conversation when the runner sent it.
 */
import { conversationExcerpt } from "@/lib/continue-in-cloud";
import { lastTranscript } from "@/lib/sse-bus";

export type Remembered = { excerpt: string; excerptKind: "conversation" | "screen" | "none" };

export function rememberedOf(userId: string, tab: string, channel: "cloud" | "local"): Remembered {
  const transcript = lastTranscript(userId, tab, channel);
  const conversation = transcript ? conversationExcerpt(transcript.items) : "";
  if (conversation) return { excerpt: conversation, excerptKind: "conversation" };
  return { excerpt: "", excerptKind: "none" };
}
