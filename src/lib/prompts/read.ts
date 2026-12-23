/**
 * Every prompt a session was given, read from the AI tool's own log (R138.1).
 *
 * The log has all of them, whoever sent them and however: typed in the
 * terminal, pasted or sent by Loki, queued while the tool worked, scheduled,
 * or from another agent. Loki's own dispatch record had only its own.
 *
 * Line by line, so a log of hundreds of megabytes is read in pieces and a
 * live one from where the last look ended. Pure; the runner
 * (desktop/src/main/prompt-reporter) reads the files.
 */
import { redactSecrets } from "@/lib/secret-redact";
import { filterSecrets } from "@/lib/session-transcript";
import { itemIdsIn } from "./item-ids";

export type PromptSender = "person" | "agent" | "loki";
export type PromptHow = "typed" | "sent" | "queued" | "scheduled";
export type PromptTool = "claude" | "codex";

export type RecordedPrompt = {
  /** One prompt, one key: reading the same log again changes nothing. */
  key: string;
  /** What a commit names it by: `Prompt: 1a2b3c4d`. */
  ref: string;
  at: string;
  text: string;
  sender: PromptSender;
  how: PromptHow;
  tool: PromptTool;
  sessionId: string;
  folder: string;
  branch: string | null;
  items: string[];
};

/** What came of the prompt so far: absolute, so a repeated report is harmless. */
export type PromptProgress = {
  key: string;
  model: string | null;
  outputTokens: number;
  lastAt: string | null;
};

/** What is remembered of a log between two looks at it. */
export type PromptScan = {
  tool: PromptTool;
  sessionId: string | null;
  folder: string | null;
  branch: string | null;
  model: string | null;
  current: PromptProgress | null;
  lastMessage: string | null;
};

/** Whoever runs the machine can keep its prompts there: LOKI_PROMPT_LOG=off. */
export function promptLogOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.LOKI_PROMPT_LOG?.trim().toLowerCase() !== "off";
}

export const PROMPT_TEXT_MAX = 20_000;

export function newPromptScan(tool: PromptTool): PromptScan {
  return {
    tool,
    sessionId: null,
    folder: null,
    branch: null,
    model: null,
    current: null,
    lastMessage: null,
  };
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Parts that are text; anything else in the message is not the prompt's words. */
function words(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .flatMap((part) => {
      const p = rec(part);
      return p && (p.type === "text" || p.type === "input_text") && str(p.text)
        ? [p.text as string]
        : [];
    })
    .join("\n");
}

/** Notes the tools write into the conversation themselves. */
const HARNESS =
  /^\s*(?:<(?:task-notification|local-command-|command-|bash-|system-reminder|environment_context|user_instructions|turn_aborted|permissions)|# AGENTS\.md instructions|Caveat: The messages below|\[Request interrupted)/;
const FROM_LOKI =
  /^(?:Message from Loki\b|Loki handed the work to you|.{0,200}Loki resumed this session by itself)/;

/** Claude Code puts pasted text between tags of its own; they are not the prompt's words. */
const PASTED = /<\/?pasted_content\b[^>]*>\n?/g;

export function cleanPrompt(raw: string): string {
  const text = raw.replace(PASTED, "");
  const clean = filterSecrets(redactSecrets(text)).trim();
  return clean.length > PROMPT_TEXT_MAX ? `${clean.slice(0, PROMPT_TEXT_MAX - 1)}…` : clean;
}

function made(
  scan: PromptScan,
  p: {
    id: string;
    ref?: string | null;
    at: string | null;
    text: string;
    sender: PromptSender;
    how: PromptHow;
  },
): RecordedPrompt | null {
  if (!scan.sessionId || !scan.folder || !p.at || !Number.isFinite(Date.parse(p.at))) return null;
  if (HARNESS.test(p.text)) return null;
  const text = cleanPrompt(p.text);
  if (!text) return null;
  const key = `${scan.tool}:${scan.sessionId}:${p.id}`;
  scan.current = { key, model: scan.model, outputTokens: 0, lastAt: null };
  scan.lastMessage = null;
  return {
    key,
    ref: (p.ref ?? p.id)
      .replace(/[^0-9a-z]/gi, "")
      .slice(0, 8)
      .toLowerCase(),
    at: new Date(p.at).toISOString(),
    text,
    sender: FROM_LOKI.test(text) ? "loki" : p.sender,
    how: p.how,
    tool: scan.tool,
    sessionId: scan.sessionId,
    folder: scan.folder,
    branch: scan.branch,
    items: itemIdsIn(text),
  };
}

const KIND_SENDER: Record<string, PromptSender> = { human: "person", peer: "agent" };

function claudeLine(scan: PromptScan, line: Rec): RecordedPrompt | null {
  // A subagent's own conversation is part of its parent's work.
  if (line.isSidechain === true) return null;
  scan.sessionId = str(line.sessionId) ?? scan.sessionId;
  scan.folder = scan.folder ?? str(line.cwd);
  const branch = str(line.gitBranch);
  if (branch) scan.branch = branch === "HEAD" ? null : branch;
  const at = str(line.timestamp);

  if (line.type === "assistant") {
    const message = rec(line.message);
    const model = str(message?.model);
    if (model && model !== "<synthetic>") scan.model = model;
    if (scan.current) {
      scan.current.model = scan.model;
      if (at) scan.current.lastAt = at;
      // One answer is several lines that repeat its usage.
      const id = str(message?.id);
      if (id && id !== scan.lastMessage) {
        scan.lastMessage = id;
        scan.current.outputTokens += count(rec(message?.usage)?.output_tokens);
      }
    }
    return null;
  }

  if (line.type === "attachment") {
    const a = rec(line.attachment);
    if (a?.type !== "queued_command") return null;
    const kind = str(rec(a.origin)?.kind) ?? "human";
    const sender = KIND_SENDER[kind];
    if (!sender) return null;
    return made(scan, {
      id: str(a.source_uuid) ?? str(line.uuid) ?? "",
      ref: str(a.prompt_id) ?? str(a.source_uuid),
      at,
      text: words(a.prompt),
      sender,
      how: "queued",
    });
  }

  if (line.type !== "user" || line.isCompactSummary === true) return null;
  const message = rec(line.message);
  const content = message?.content;
  if (Array.isArray(content) && content.some((c) => rec(c)?.type === "tool_result")) return null;
  const kind = str(rec(line.origin)?.kind);
  const scheduled = kind ? /cron|schedul|loop|routine/.test(kind) : false;
  const sender = scheduled ? "loki" : kind ? KIND_SENDER[kind] : "person";
  // A note of the tool's own, not somebody's prompt.
  if (!sender || (line.isMeta === true && sender === "person")) return null;
  return made(scan, {
    id: str(line.uuid) ?? "",
    ref: str(line.promptId),
    at,
    text: words(content),
    sender,
    how: scheduled
      ? "scheduled"
      : line.promptSource === "sdk" || sender === "agent"
        ? "sent"
        : "typed",
  });
}

function codexLine(scan: PromptScan, line: Rec): RecordedPrompt | null {
  const p = rec(line.payload);
  if (!p) return null;
  const at = str(line.timestamp);
  if (line.type === "session_meta") {
    scan.sessionId = str(p.session_id) ?? str(p.id) ?? scan.sessionId;
    scan.folder = str(p.cwd) ?? scan.folder;
    scan.branch = str(rec(p.git)?.branch) ?? scan.branch;
    return null;
  }
  if (line.type === "turn_context") {
    scan.folder = str(p.cwd) ?? scan.folder;
    scan.model = str(p.model) ?? scan.model;
    if (scan.current) scan.current.model = scan.model;
    return null;
  }
  if (line.type === "event_msg" && p.type === "token_count" && scan.current) {
    scan.current.outputTokens += count(rec(rec(p.info)?.last_token_usage)?.output_tokens);
    scan.current.lastAt = at ?? scan.current.lastAt;
    return null;
  }
  if (line.type !== "response_item" || p.type !== "message") return null;
  if (p.role === "assistant" && scan.current) scan.current.lastAt = at ?? scan.current.lastAt;
  if (p.role !== "user") return null;
  return made(scan, {
    id: str(p.id) ?? `${line.ordinal ?? at ?? ""}`,
    // Codex names no prompt to the session: its commits are linked by time.
    ref: str(p.id)?.slice(-8) ?? null,
    at,
    text: words(p.content),
    sender: "person",
    how: "typed",
  });
}

/** Lines that can matter, told apart without parsing the rest. */
const WANTED = {
  claude: /"type":"(?:user|assistant|attachment)"/,
  codex: /"type":"(?:session_meta|turn_context|message|token_count)"/,
} as const;

/** One line of the log: the prompt it holds, or null. Keeps `scan` up to date. */
export function scanPromptLine(scan: PromptScan, raw: string): RecordedPrompt | null {
  if (!WANTED[scan.tool].test(raw)) return null;
  let line: Rec | null;
  try {
    line = rec(JSON.parse(raw));
  } catch {
    return null;
  }
  if (!line) return null;
  return scan.tool === "claude" ? claudeLine(scan, line) : codexLine(scan, line);
}
