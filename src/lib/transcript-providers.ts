/** The AI tools whose own conversation log Loki reads (lib/session-transcript).
 *  and where each keeps it. Alone in a file: the page needs these, not the
 *  readers. */
const TRANSCRIPT_PROVIDERS = ["claude", "codex", "gemini", "cursor", "grok"] as const;
export type TranscriptProvider = (typeof TRANSCRIPT_PROVIDERS)[number];

export function isTranscriptProvider(value: unknown): value is TranscriptProvider {
  return (TRANSCRIPT_PROVIDERS as readonly unknown[]).includes(value);
}

/**
 * Claude Code names a project's log folder after its cwd with EVERY character
 * that is not a letter or digit turned into "-" (e.g. /a/b/.claude/x →
 * -a-b--claude-x). This used to replace only "/" and ".", which agreed for
 * most paths and silently missed the rest: workspace and worktree names may
 * carry "_" (box-workspace-path and worktree-workspace both allow it), and
 * for those the transcript stream, the usage collector and the auth canary
 * all looked in a folder that never exists.
 *
 * Paths whose slug passes CLAUDE_SLUG_MAX are truncated by Claude Code and
 * given a hash suffix we do not reproduce; callers that must find such a
 * folder match on the truncated prefix (see transcript-streamer.ts).
 */
export function claudeProjectSlug(dir: string): string {
  return dir.replace(/[^a-zA-Z0-9]/g, "-");
}

/** Beyond this length Claude Code truncates the folder name and adds a hash. */
export const CLAUDE_SLUG_MAX = 200;

// ── where each CLI keeps its log (relative to the home folder) ──────────────

/** "/home/u/.loki/x" → "home-u-loki-x", as Cursor names a project's folder. */
export const cursorProjectSlug = (cwd: string): string =>
  cwd.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Where a session's log is, for the runner to read and for a person to be told. */
export function transcriptLocation(
  provider: TranscriptProvider,
  input: { cwd: string; sessionId?: string | null; projectHash?: string },
): string {
  if (provider === "codex") {
    return `.codex/sessions/*/*/*/rollout-*${input.sessionId ? `-${input.sessionId}` : ""}.jsonl`;
  }
  if (provider === "gemini") return `.gemini/tmp/${input.projectHash ?? "<project_hash>"}/chats`;
  if (provider === "cursor") {
    const id = input.sessionId ?? "*";
    return `.cursor/projects/${cursorProjectSlug(input.cwd)}/agent-transcripts/${id}/${id}.jsonl`;
  }
  if (provider === "grok")
    return `.grok/sessions/${encodeURIComponent(input.cwd)}/${input.sessionId ?? "*"}/chat_history.jsonl`;
  return `.claude/projects/${claudeProjectSlug(input.cwd)}/${input.sessionId ?? "*"}.jsonl`;
}
