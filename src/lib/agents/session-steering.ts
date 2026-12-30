/**
 * What Loki needs from a CLI to steer a session it did not just start: list
 * its sessions, resume one by id, find its log, and tell when its screen is
 * asking the person something.
 *
 * One spec per CLI, attached to its adapter (`adapter.steering`). Pure: a
 * command is a string the runner runs, a list is parsed from text the runner
 * read, and waiting is detected on a screen the runner already has. Tested on
 * recorded fixtures; nothing here calls a vendor.
 */
import type { SessionWaitingReason } from "@/lib/execution-status";
import { transcriptLocation, type TranscriptProvider } from "@/lib/session-transcript";

const quote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;

/** A session as its own CLI lists it. */
export type ListedSession = {
  sessionId: string;
  cwd: string | null;
  title: string | null;
  /** The CLI's own word for what it is doing, when it gives one. */
  status: string | null;
  updatedAt: string | null;
};

export type SessionSteering = {
  provider: TranscriptProvider;
  supportsResume: boolean;
  /** The command that prints this CLI's sessions; `all` includes finished ones. */
  listSessionsCommand(opts?: { all?: boolean }): string;
  /** That command's output, parsed. Unreadable output is no sessions. */
  parseSessions(output: string): ListedSession[];
  /** The command that continues one conversation in the current folder. */
  resumeCommand(sessionId: string): string;
  /** Where the conversation's log is, relative to the home folder. */
  transcriptPath(input: { cwd: string; sessionId?: string | null; projectHash?: string }): string;
  /** Why the screen is waiting on the person, or null when it is not. */
  detectWaiting(frame: string): SessionWaitingReason;
};

/** The part of a screen that says what it wants NOW: its last lines. */
function foot(frame: string, lines = 24): string {
  return frame
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .split("\n")
    .slice(-lines)
    .join("\n");
}

type WaitRule = { reason: Exclude<SessionWaitingReason, null>; test: RegExp };

function waitingBy(rules: readonly WaitRule[]) {
  return (frame: string): SessionWaitingReason => {
    const screen = foot(frame);
    return rules.find((rule) => rule.test.test(screen))?.reason ?? null;
  };
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

function jsonRows(output: string): Record<string, unknown>[] {
  const start = output.search(/[[{]/);
  if (start === -1) return [];
  try {
    const parsed = JSON.parse(output.slice(start)) as unknown;
    const rows = Array.isArray(parsed)
      ? parsed
      : ((parsed as { sessions?: unknown; agents?: unknown }).sessions ??
        (parsed as { agents?: unknown }).agents);
    return Array.isArray(rows)
      ? rows.filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object")
      : [];
  } catch {
    return [];
  }
}

// ── Claude Code ─────────────────────────────────────────────────────────────

export const claudeSteering: SessionSteering = {
  provider: "claude",
  supportsResume: true,
  listSessionsCommand: (opts) => `claude agents --json${opts?.all ? " --all" : ""}`,
  parseSessions(output) {
    return jsonRows(output).flatMap((row) => {
      const sessionId = str(row.sessionId) ?? str(row.session_id) ?? str(row.id);
      if (!sessionId) return [];
      return [
        {
          sessionId,
          cwd: str(row.cwd) ?? str(row.directory),
          title: str(row.name) ?? str(row.title) ?? str(row.summary),
          status: str(row.status) ?? str(row.state),
          updatedAt: str(row.updatedAt) ?? str(row.lastActivityAt) ?? str(row.updated_at),
        },
      ];
    });
  },
  resumeCommand: (sessionId) => `claude --resume ${quote(sessionId)}`,
  transcriptPath: (input) => transcriptLocation("claude", input),
  detectWaiting: waitingBy([
    {
      reason: "sign_in",
      test: /Please run \/login|Invalid API key|OAuth token (?:has )?expired|Select login method/i,
    },
    // A permission prompt: a numbered Yes/No under a "Do you want…" question.
    {
      reason: "permission",
      test: /Do you want to (?:proceed|make this edit|create|allow|run)[^\n]*\?[\s\S]*❯?\s*1\.\s*Yes|\bAllow (?:this|the) (?:tool|command|edit)\b[\s\S]*1\.\s*Yes/i,
    },
    // A question the agent asked (AskUserQuestion): options and "Enter to select".
    {
      reason: "question",
      test: /Enter to select[\s\S]*Esc to cancel|↑\/?↓ to navigate[\s\S]*Enter to select/i,
    },
    // Any other dialog that holds the composer: /model's picker, a notice.
    {
      reason: "dialog",
      test: /Enter to confirm|Press Enter to continue|Esc to (?:cancel|close|exit)\s*$/im,
    },
    {
      reason: "ci",
      test: /Waiting (?:for|on) (?:CI|checks|the build|background)|background (?:task|command|shell)s? (?:still )?running/i,
    },
  ]),
};

// ── Codex ───────────────────────────────────────────────────────────────────

export const codexSteering: SessionSteering = {
  provider: "codex",
  supportsResume: true,
  listSessionsCommand: (opts) => `codex resume${opts?.all ? " --all" : ""}`,
  /** `codex resume` prints a table: updated, id, folder, first message. */
  parseSessions(output) {
    const out: ListedSession[] = [];
    for (const line of output.split("\n")) {
      const id = line.match(
        /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
      )?.[0];
      if (!id) continue;
      const cwd = line.match(/(?:^|\s)((?:\/|~\/)[^\s]+)/)?.[1] ?? null;
      const after = line.slice(line.indexOf(id) + id.length).trim();
      const title = (cwd ? after.replace(cwd, "") : after).trim() || null;
      out.push({ sessionId: id, cwd, title, status: null, updatedAt: null });
    }
    return out;
  },
  resumeCommand: (sessionId) => `codex resume ${quote(sessionId)}`,
  transcriptPath: (input) => transcriptLocation("codex", input),
  detectWaiting: waitingBy([
    { reason: "sign_in", test: /Sign in with ChatGPT|Not logged in|codex login/i },
    {
      reason: "permission",
      test: /Allow command\?|Approve (?:this )?(?:command|patch|change)|requires (?:your )?approval|Would you like to run the following command|(?:^|\n)\s*[›▌>]?\s*1\.\s*(?:Yes|Approve)/i,
    },
    {
      reason: "dialog",
      test: /Press (?:Enter|any key) to continue|Esc to (?:cancel|go back)\s*$/im,
    },
  ]),
};

// ── Gemini CLI ──────────────────────────────────────────────────────────────

export const geminiSteering: SessionSteering = {
  provider: "gemini",
  supportsResume: true,
  /** Sessions of the project in the current folder; there is no "all". */
  listSessionsCommand: () => "gemini --list-sessions",
  /** "  1. Fix the header (2 hours ago) [0f3c…-uuid]" per line. */
  parseSessions(output) {
    const out: ListedSession[] = [];
    for (const line of output.split("\n")) {
      const id = line.match(/\[([0-9a-f]{8}-[0-9a-f-]{27})\]/i)?.[1];
      if (!id) continue;
      const title = line
        .replace(/\[[^\]]*\]\s*$/, "")
        .replace(/^\s*\d+[.)]\s*/, "")
        .replace(/\s*\([^)]*ago\)\s*$/i, "")
        .trim();
      out.push({ sessionId: id, cwd: null, title: title || null, status: null, updatedAt: null });
    }
    return out;
  },
  resumeCommand: (sessionId) => `gemini --resume ${quote(sessionId)}`,
  transcriptPath: (input) => transcriptLocation("gemini", input),
  detectWaiting: waitingBy([
    {
      reason: "sign_in",
      test: /Waiting for auth|Login with Google|How would you like to authenticate/i,
    },
    {
      reason: "permission",
      test: /Allow execution of|Apply this change\?|Waiting for user confirmation|Do you want to proceed\?/i,
    },
    { reason: "dialog", test: /Press (?:Enter|any key) to continue|Esc to (?:cancel|close)\s*$/im },
  ]),
};

const BY_PROVIDER: Partial<Record<TranscriptProvider, SessionSteering>> = {
  claude: claudeSteering,
  codex: codexSteering,
  gemini: geminiSteering,
};

/** The steering spec for an agent id, or null for a CLI Loki cannot steer. */
export function steeringFor(agent: string | null | undefined): SessionSteering | null {
  return BY_PROVIDER[agent as TranscriptProvider] ?? null;
}

/** Tools Loki cannot steer still say when they are signed out (R105). */
const SIGN_IN_ONLY: Readonly<Record<string, (frame: string) => SessionWaitingReason>> = {
  cursor: waitingBy([
    {
      reason: "sign_in",
      test: /Press any key to (?:log|sign) in|Waiting for browser authentication|cursor\.com\/loginDeepControl|cursor-agent login/i,
    },
  ]),
  grok: waitingBy([{ reason: "sign_in", test: /grok login|Not (?:logged|signed) in/i }]),
};

const PIN_PROMPT =
  /(?:enter|type|provide) (?:the |your |a )?(?:PIN|(?:one.time |verification |device )code)\b/i;

export function asksForPin(frame: string | null | undefined): boolean {
  return Boolean(frame && PIN_PROMPT.test(foot(frame)));
}

/** Why a session's screen is waiting on the person, for whichever CLI runs it. */
export function detectSessionWaiting(
  agent: string | null | undefined,
  frame: string | null | undefined,
): SessionWaitingReason {
  if (!frame) return null;
  if (asksForPin(frame)) return "sign_in";
  const spec = steeringFor(agent);
  if (spec) return spec.detectWaiting(frame);
  return agent ? (SIGN_IN_ONLY[agent]?.(frame) ?? null) : null;
}
