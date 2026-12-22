/**
 * The model and effort a session uses NOW (R35), from the AI tool's own log.
 * What it was started with stops being true the moment somebody types /model
 * in it. Claude Code names both on every answer and writes down a change;
 * Codex writes a `turn_context` line before every turn.
 */
import {
  newTranscriptState,
  reduceTranscriptLine,
  sessionEffort,
  sessionModel,
  type TranscriptItem,
} from "@/lib/claude-transcript";

export type SessionSettings = { model?: string; effort?: string };

const word = (v: unknown) =>
  typeof v === "string" && v.trim() && v.length <= 80 ? v.trim() : undefined;

function codexSettings(lines: readonly string[]): SessionSettings {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i]!.includes('"turn_context"')) continue;
    try {
      const line = JSON.parse(lines[i]!) as { type?: unknown; payload?: Record<string, unknown> };
      if (line.type !== "turn_context") continue;
      const model = word(line.payload?.model);
      const effort = word(line.payload?.effort);
      if (model) return { model, ...(effort ? { effort } : {}) };
    } catch {
      // A line cut off at the start of the tail.
    }
  }
  return {};
}

function claudeSettings(lines: readonly string[]): SessionSettings {
  const state = newTranscriptState();
  // The same item is written again as an answer grows; its last copy counts.
  const items = new Map<string, TranscriptItem>();
  for (const line of lines) {
    for (const item of reduceTranscriptLine(state, line)) items.set(item.id, item);
  }
  const all = [...items.values()];
  // Claude Code's reply to /model names it for people ("Opus 5.6"); the id a
  // restart can start it with again comes with the next answer.
  const said = word(sessionModel(all));
  const model = said && /^[a-z0-9][^\s]*$/.test(said) ? said : undefined;
  const effort = word(sessionEffort(all)?.id);
  return { ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
}

/** What the end of a session's log says; empty when it does not say. */
export function sessionSettingsOf(agent: string, jsonl: string): SessionSettings {
  const lines = jsonl.split("\n").filter((l) => l.trim());
  if (agent === "codex") return codexSettings(lines);
  if (agent === "claude") return claudeSettings(lines);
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
