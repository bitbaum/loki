import { claudePermission, codexPermission, type LaunchPermission } from "@/lib/permission-level";

/**
 * The model, effort and permission level a session uses NOW (R35, R57), from
 * the AI tool's own log. What it was started with stops being true the moment
 * somebody types /model in it. Codex writes a `turn_context` line before
 * every turn. Claude Code names the model and effort on every answer, a tool
 * call included, and the permission mode on every message it was sent.
 */
export type SessionSettings = { model?: string; effort?: string; permission?: LaunchPermission };

type Line = Record<string, unknown> & {
  payload?: Record<string, unknown>;
  message?: Record<string, unknown>;
};

// An id a restart can start the tool with again: never "<synthetic>", which
// Claude Code writes on the lines it answers itself.
const id = (v: unknown) =>
  typeof v === "string" && v.length <= 80 && /^[a-z0-9]\S*$/i.test(v) ? v : undefined;

/** Which lines name the settings, by a cheap test first and then their fields. */
const READERS: Record<string, { marks: string[]; read: (line: Line) => SessionSettings }> = {
  codex: {
    marks: ['"turn_context"'],
    read: (l) =>
      l.type === "turn_context"
        ? {
            model: id(l.payload?.model),
            effort: id(l.payload?.effort),
            permission: codexPermission(l.payload?.approval_policy, l.payload?.sandbox_policy),
          }
        : {},
  },
  claude: {
    marks: ['"assistant"', '"permissionMode"'],
    // A subagent may be on another model than the session.
    read: (l) => {
      if (l.isSidechain === true) return {};
      if (l.type === "user") return { permission: claudePermission(l.permissionMode) };
      if (l.type !== "assistant") return {};
      const model = id(l.message?.model);
      return model ? { model, effort: id(l.effort) } : {};
    },
  },
};

/** What the end of a session's log says; empty when it does not say. */
export function sessionSettingsOf(agent: string, jsonl: string): SessionSettings {
  const reader = READERS[agent];
  if (!reader) return {};
  const lines = jsonl.split("\n");
  let found: SessionSettings = {};
  // From the newest line back, until both were named.
  for (let i = lines.length - 1; i >= 0 && !(found.model && found.permission); i--) {
    if (!reader.marks.some((mark) => lines[i]!.includes(mark))) continue;
    try {
      const { model, effort, permission } = reader.read(JSON.parse(lines[i]!) as Line);
      // Model and effort belong together: an older line's effort is not this model's.
      if (model && !found.model) found = { ...found, model, ...(effort ? { effort } : {}) };
      if (permission && !found.permission) found = { ...found, permission };
    } catch {
      // A line cut off at either end of what was read.
    }
  }
  return found;
}

/** Is `asked` ("opus", or a full id) the model the session is on? */
export function isSameModel(current: string | undefined, asked: string): boolean {
  if (!current) return false;
  if (current === asked) return true;
  return (
    /^[a-z]+$/.test(asked) && current.startsWith("claude-") && current.split("-").includes(asked)
  );
}
