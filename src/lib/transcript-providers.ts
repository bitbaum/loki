/** The AI tools whose own conversation log Loki reads (lib/session-transcript).
 *  Alone in a file: the page needs the list, not the readers. */
const TRANSCRIPT_PROVIDERS = ["claude", "codex", "gemini", "cursor", "grok"] as const;
export type TranscriptProvider = (typeof TRANSCRIPT_PROVIDERS)[number];

export function isTranscriptProvider(value: unknown): value is TranscriptProvider {
  return (TRANSCRIPT_PROVIDERS as readonly unknown[]).includes(value);
}
