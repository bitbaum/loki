/**
 * What Loki remembers of a session for whoever goes on with it: the end of the
 * conversation when the runner sent it, else the last screen, else nothing.
 */
import { conversationExcerpt, screenExcerpt } from "@/lib/continue-in-cloud";
import { lastScreen, lastTranscript } from "@/lib/sse-bus";

export type Remembered = { excerpt: string; excerptKind: "conversation" | "screen" | "none" };

export function rememberedOf(userId: string, tab: string, channel: "cloud" | "local"): Remembered {
  const transcript = lastTranscript(userId, tab, channel) ?? lastTranscript(userId, tab);
  const conversation = transcript ? conversationExcerpt(transcript.items) : "";
  if (conversation) return { excerpt: conversation, excerptKind: "conversation" };
  const screen = lastScreen(userId, tab, channel) ?? lastScreen(userId, tab);
  const shown = screen ? screenExcerpt(screen.frame) : "";
  return shown ? { excerpt: shown, excerptKind: "screen" } : { excerpt: "", excerptKind: "none" };
}
