/**
 * A session's conversation as it can be read after the fact: role, text, a
 * tool summary, a time. One shape for every CLI, built from the CLI's OWN log
 * file (Claude Code's project log, Codex's rollout, Gemini's chat file,
 * Cursor's and Grok's own session files), so it
 * still answers when no viewer is attached and after the screen is gone.
 *
 * Pure: text in, items out. The runner finds and reads the file
 * (desktop/src/main/session-transcript-read.ts); the paths it looks in are
 * named here so the two cannot disagree.
 *
 * Nothing here is logged, and every text passes `filterSecrets` first.
 */
import { newTranscriptState, reduceTranscriptLine } from "@/lib/claude-transcript";
import type { TranscriptProvider } from "@/lib/transcript-providers";
import { claudeProjectSlug } from "@/lib/usage/claude-transcript-usage";

export type { TranscriptProvider };

export type SessionTranscriptItem = {
  role: "user" | "assistant" | "tool";
  text: string;
  /** The tool's name, on a `tool` item. */
  tool?: string;
  at: string | null;
};

export const TRANSCRIPT_DEFAULT_ITEMS = 20;
export const TRANSCRIPT_MAX_ITEMS = 200;
const ITEM_CHARS = 4000;

/** How many items a caller may ask for. */
export function clampTranscriptLast(value: unknown): number {
  const n = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(n) || n <= 0) return TRANSCRIPT_DEFAULT_ITEMS;
  return Math.min(Math.floor(n), TRANSCRIPT_MAX_ITEMS);
}

// ── secrets ─────────────────────────────────────────────────────────────────

const SECRET_SHAPES: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|pk|rk)-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{20,}/g,
  /\bck_[A-Za-z0-9]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s@/]{3,}@/gi,
];
/** `NAME=value` / `"name": "value"` where the name says it is a credential. */
const SECRET_ASSIGNMENT =
  /((?:api[_-]?key|access[_-]?key|secret|token|passw(?:or)?d|authorization|bearer|credential)[\w-]*["']?\s*[:=]\s*["']?)([^\s"',;]{6,})/gi;

/** Anything credential-shaped replaced before a transcript leaves the builder. */
export function filterSecrets(text: string): string {
  let out = text;
  for (const shape of SECRET_SHAPES) out = out.replace(shape, "[hidden]");
  return out.replace(SECRET_ASSIGNMENT, (_m, name: string) => `${name}[hidden]`);
}

function item(
  role: SessionTranscriptItem["role"],
  text: string,
  at: string | null,
  tool?: string,
): SessionTranscriptItem | null {
  const clean = filterSecrets(text).trim();
  if (!clean) return null;
  const clipped = clean.length > ITEM_CHARS ? `${clean.slice(0, ITEM_CHARS - 1)}…` : clean;
  return tool ? { role, text: clipped, tool, at } : { role, text: clipped, at };
}

const lastOf = (items: SessionTranscriptItem[], last: number) =>
  items.slice(Math.max(0, items.length - last));

function jsonLines(text: string): unknown[] {
  const out: unknown[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("{")) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // A line cut by the tail read, or still being written.
    }
  }
  return out;
}

const asRecord = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const asString = (v: unknown): string | null => (typeof v === "string" ? v : null);

// ── Claude Code: ~/.claude/projects/<cwd-dashed>/<uuid>.jsonl ───────────────

export function claudeTranscriptItems(jsonl: string, last: number): SessionTranscriptItem[] {
  const state = newTranscriptState();
  const byId = new Map<string, SessionTranscriptItem>();
  for (const raw of jsonl.split("\n")) {
    if (!raw.trim()) continue;
    for (const it of reduceTranscriptLine(state, raw)) {
      const made =
        it.kind === "tool"
          ? item("tool", it.summary || it.name, it.at, it.name)
          : it.kind === "setting"
            ? null
            : item(it.kind, it.text, it.at);
      // A tool's result updates its call: same id, same place in the order.
      if (made) byId.set(it.id, made);
    }
  }
  return lastOf([...byId.values()], last);
}

// ── Codex: ~/.codex/sessions/YYYY/MM/DD/rollout-*-<id>.jsonl ────────────────

function partsText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      const p = asRecord(part);
      return p
        ? (asString(p.text) ?? asString(p.content) ?? "")
        : typeof part === "string"
          ? part
          : "";
    })
    .filter(Boolean)
    .join("\n");
}

/** Codex wraps the harness's own notes in tags; they are not the person's words. */
const CODEX_HARNESS = /^<(?:environment_context|user_instructions|system-reminder)\b/;

export function codexTranscriptItems(jsonl: string, last: number): SessionTranscriptItem[] {
  const out: SessionTranscriptItem[] = [];
  for (const parsed of jsonLines(jsonl)) {
    const line = asRecord(parsed);
    if (!line) continue;
    const at = asString(line.timestamp);
    // Newer rollouts wrap each record: { timestamp, type, payload }.
    const body = asRecord(line.payload) ?? line;
    const type = asString(body.type);
    if (type === "message") {
      const role = asString(body.role);
      if (role !== "user" && role !== "assistant") continue;
      const text = partsText(body.content);
      if (role === "user" && CODEX_HARNESS.test(text.trim())) continue;
      const made = item(role, text, at);
      if (made) out.push(made);
    } else if (type === "function_call" || type === "local_shell_call") {
      const name = asString(body.name) ?? "shell";
      const args = asString(body.arguments) ?? JSON.stringify(body.action ?? "");
      const made = item("tool", args.slice(0, 300), at, name);
      if (made) out.push(made);
    }
  }
  return lastOf(out, last);
}

/** The folder a Codex rollout was recorded in, from its first line. */
export function codexRolloutCwd(firstLine: string): string | null {
  try {
    const line = asRecord(JSON.parse(firstLine));
    const meta = asRecord(line?.payload) ?? line;
    return asString(meta?.cwd);
  } catch {
    return null;
  }
}

// ── Gemini CLI: ~/.gemini/tmp/<project_hash>/chats/* ────────────────────────

function geminiMessage(raw: unknown): SessionTranscriptItem[] {
  const m = asRecord(raw);
  if (!m) return [];
  const kind = asString(m.type) ?? asString(m.role);
  const at = asString(m.timestamp);
  const role =
    kind === "user" ? "user" : kind === "gemini" || kind === "model" ? "assistant" : null;
  const out: SessionTranscriptItem[] = [];
  if (role) {
    const made = item(role, partsText(m.content ?? m.parts ?? m.text), at);
    if (made) out.push(made);
  }
  if (Array.isArray(m.toolCalls)) {
    for (const call of m.toolCalls) {
      const c = asRecord(call);
      if (!c) continue;
      const name = asString(c.name) ?? "tool";
      const made = item("tool", JSON.stringify(c.args ?? {}).slice(0, 300), at, name);
      if (made) out.push(made);
    }
  }
  return out;
}

/** A chat file is one JSON document ({ messages: [...] }) or one record a line. */
export function geminiTranscriptItems(text: string, last: number): SessionTranscriptItem[] {
  let messages: unknown[] | null = null;
  try {
    const doc = asRecord(JSON.parse(text));
    if (doc && Array.isArray(doc.messages)) messages = doc.messages;
  } catch {
    // Not one document: read it by line.
  }
  return lastOf((messages ?? jsonLines(text)).flatMap(geminiMessage), last);
}

// ── Cursor and Grok: one message a line, the person's words in a tag ────────

const HARNESS_NOTE =
  /^<(?:user_info|system-reminder|available_subagent_types|environment_context)\b/;

/** What the person wrote, out of what the tool wrapped around it. */
function personWords(text: string): string | null {
  const query = text.match(/<user_query>([\s\S]*?)(?:<\/user_query>|$)/)?.[1];
  if (query !== undefined) return query.trim();
  const bare = text.replace(/<timestamp>[^<]*<\/timestamp>/, "").trim();
  return bare && !HARNESS_NOTE.test(bare) ? bare : null;
}

/** "<timestamp>Monday, Dec 21, 2026, 7:49 PM (UTC)</timestamp>", or null. */
function writtenAt(text: string): string | null {
  const said = text.match(/<timestamp>\w+, ([^<(]+) \(UTC\)<\/timestamp>/)?.[1];
  const at = said ? Date.parse(`${said} UTC`) : NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

/** What a step did, in the words the tool gave it, else its main argument. */
function stepWords(input: unknown): string {
  const args = asRecord(input) ?? {};
  for (const key of [
    "description",
    "command",
    "path",
    "file_path",
    "target_file",
    "pattern",
    "query",
  ]) {
    const v = asString(args[key]);
    if (v) return v.slice(0, 300);
  }
  return JSON.stringify(args).slice(0, 300);
}

/** ~/.cursor/projects/<cwd-dashed>/agent-transcripts/<id>/<id>.jsonl */
export function cursorTranscriptItems(jsonl: string, last: number): SessionTranscriptItem[] {
  const out: (SessionTranscriptItem | null)[] = [];
  for (const parsed of jsonLines(jsonl)) {
    const line = asRecord(parsed);
    const content = asRecord(line?.message)?.content;
    if (line?.role === "user") {
      const text = partsText(content);
      out.push(item("user", personWords(text) ?? "", writtenAt(text)));
    } else if (line?.role === "assistant" && Array.isArray(content)) {
      for (const part of content) {
        const p = asRecord(part);
        if (p?.type === "text") out.push(item("assistant", asString(p.text) ?? "", null));
        if (p?.type === "tool_use")
          out.push(item("tool", stepWords(p.input), null, asString(p.name) ?? "tool"));
      }
    }
  }
  return lastOf(
    out.filter((i) => i !== null),
    last,
  );
}

/** ~/.grok/sessions/<cwd-encoded>/<id>/chat_history.jsonl */
export function grokTranscriptItems(jsonl: string, last: number): SessionTranscriptItem[] {
  const out: (SessionTranscriptItem | null)[] = [];
  for (const parsed of jsonLines(jsonl)) {
    const line = asRecord(parsed);
    if (line?.type === "user" && !line.synthetic_reason) {
      out.push(item("user", personWords(partsText(line.content)) ?? "", null));
    } else if (line?.type === "assistant") {
      out.push(item("assistant", partsText(line.content), null));
      for (const call of Array.isArray(line.tool_calls) ? line.tool_calls : []) {
        const c = asRecord(call);
        let args: unknown = c?.arguments;
        try {
          if (typeof args === "string") args = JSON.parse(args);
        } catch {
          args = { description: args };
        }
        out.push(item("tool", stepWords(args), null, asString(c?.name) ?? "tool"));
      }
    }
  }
  return lastOf(
    out.filter((i) => i !== null),
    last,
  );
}

export function transcriptItemsFor(
  provider: TranscriptProvider,
  text: string,
  last: number,
): SessionTranscriptItem[] {
  if (provider === "codex") return codexTranscriptItems(text, last);
  if (provider === "gemini") return geminiTranscriptItems(text, last);
  if (provider === "cursor") return cursorTranscriptItems(text, last);
  if (provider === "grok") return grokTranscriptItems(text, last);
  return claudeTranscriptItems(text, last);
}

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

/** What the runner answers a transcript read with, as the command's text. */
export type TranscriptReadResult = {
  kind: "transcript";
  provider: TranscriptProvider;
  sessionId: string | null;
  folder: string | null;
  items: SessionTranscriptItem[];
};

/** The runner's answer, or null when the text is something else (an older
 *  runner answers a transcript read with the screen). */
export function parseTranscriptRead(text: string | null | undefined): TranscriptReadResult | null {
  if (!text?.startsWith("{")) return null;
  try {
    const parsed = asRecord(JSON.parse(text));
    if (parsed?.kind !== "transcript" || !Array.isArray(parsed.items)) return null;
    return parsed as unknown as TranscriptReadResult;
  } catch {
    return null;
  }
}
