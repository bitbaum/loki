/**
 * The model and effort a session uses NOW (R35), from the AI tool's own log.
 * What it was started with stops being true the moment somebody types /model
 * in it. Claude Code names both on every answer, a tool call included; Codex
 * writes a `turn_context` line before every turn.
 */
export type SessionSettings = { model?: string; effort?: string };

type Line = Record<string, unknown> & {
  payload?: Record<string, unknown>;
  message?: Record<string, unknown>;
};

// An id a restart can start the tool with again: never "<synthetic>", which
// Claude Code writes on the lines it answers itself.
const id = (v: unknown) =>
  typeof v === "string" && v.length <= 80 && /^[a-z0-9]\S*$/i.test(v) ? v : undefined;

/** Which line names the settings, by a cheap test first and then its fields. */
const READERS: Record<string, { mark: string; read: (line: Line) => SessionSettings }> = {
  codex: {
    mark: '"turn_context"',
    read: (l) =>
      l.type === "turn_context"
        ? { model: id(l.payload?.model), effort: id(l.payload?.effort) }
        : {},
  },
  claude: {
    mark: '"assistant"',
    // A subagent may be on another model than the session.
    read: (l) =>
      l.type === "assistant" && l.isSidechain !== true
        ? { model: id(l.message?.model), effort: id(l.effort) }
        : {},
  },
};

/** What the end of a session's log says; empty when it does not say. */
export function sessionSettingsOf(agent: string, jsonl: string): SessionSettings {
  const reader = READERS[agent];
  if (!reader) return {};
  const lines = jsonl.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i]!.includes(reader.mark)) continue;
    try {
      const { model, effort } = reader.read(JSON.parse(lines[i]!) as Line);
      if (model) return { model, ...(effort ? { effort } : {}) };
    } catch {
      // A line cut off at either end of what was read.
    }
  }
  return {};
}

/** Is `asked` ("opus", or a full id) the model the session is on? */
export function isSameModel(current: string | undefined, asked: string): boolean {
  if (!current) return false;
  if (current === asked) return true;
  return (
    /^[a-z]+$/.test(asked) && current.startsWith("claude-") && current.split("-").includes(asked)
  );
}
