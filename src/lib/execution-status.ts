/**
 * The ONE status model. Three questions, each answered here and nowhere else:
 *
 *  1. Why is this work not running yet? (`EXECUTION_STATUS`,
 *     `classifyExecutionFailure`) — a stable code, a line any person can read,
 *     and the operator's detail kept apart. Surfaces show `line`; only the
 *     owner/admin ever sees `ownerDetail`.
 *  2. What is this session doing? (`sessionStateOf`) — one of five states from
 *     the run and whether its screen is live.
 *  3. Who is a notice for? (`noticeAudience`) — a person's Home shows what the
 *     person can act on; the operator's plumbing stays out of it.
 *
 * Do not write a second copy of these sentences, and do not match a failure's
 * text in a component — add a code or a pattern here.
 */
import { projectTitle } from "@/lib/project-display";

export type ExecutionStatusCode = "queued-for-loki" | "cloud-builder-private" | "builder-full";

export const LANE_HOLD_REASONS = [
  "census-failed",
  "working-full",
  "live-full",
  "low-memory",
  "swap-full",
  "low-disk",
  "stuck",
] as const;
export type LaneHold = {
  reason: (typeof LANE_HOLD_REASONS)[number];
  detail: string;
  /** Held for memory: the session that holds the most of it. */
  holder?: { tab: string; bytes: number };
  /** Held for a place: the sessions that have them. */
  holding?: string[];
};

/** The most names a hold carries and a sentence lists. */
const HOLDING_MAX = 5;

export function parseLaneHold(value: unknown): LaneHold | null {
  if (!value || typeof value !== "object") return null;
  const hold = value as { reason?: unknown; detail?: unknown };
  if (
    typeof hold.reason !== "string" ||
    !(LANE_HOLD_REASONS as readonly string[]).includes(hold.reason) ||
    typeof hold.detail !== "string" ||
    hold.detail.length > 200
  )
    return null;
  const listed = (value as { holding?: unknown }).holding;
  const holding = (Array.isArray(listed) ? listed : [])
    .filter((tab): tab is string => typeof tab === "string" && !!tab && tab.length <= 200)
    .slice(0, HOLDING_MAX);
  const holder = (value as { holder?: { tab?: unknown; bytes?: unknown } | null }).holder;
  return {
    reason: hold.reason as LaneHold["reason"],
    detail: hold.detail,
    ...(typeof holder?.tab === "string" &&
    holder.tab.length <= 200 &&
    typeof holder.bytes === "number" &&
    holder.bytes > 0
      ? { holder: { tab: holder.tab, bytes: holder.bytes } }
      : {}),
    ...(holding.length > 0 ? { holding } : {}),
  };
}

/** Only sessions of the person who waits are named: a shared builder also
 *  carries other people's. */
export function withOwnPlaces(hold: LaneHold, ownTabs: readonly string[]): LaneHold {
  const { holding = [], ...rest } = hold;
  const own = new Set(ownTabs.map((tab) => tab.toLowerCase()));
  const named = holding.filter((tab) => own.has(tab.toLowerCase()));
  return named.length > 0 ? { ...rest, holding: named } : rest;
}

export type ExecutionStatus = {
  code: ExecutionStatusCode;
  /** Two or three words for a chip, a sidebar row, a card title. */
  label: string;
  /** Plain words for the person who asked. No tooling names, no commands. */
  line: string;
  /** What the operator needs to know or do. Never sent to non-owners. */
  ownerDetail: string;
};

const QUEUED_LINE = "Saved. A person at Loki starts it. You do not need to do anything.";

export const EXECUTION_STATUS: Record<ExecutionStatusCode, ExecutionStatus> = {
  "queued-for-loki": {
    code: "queued-for-loki",
    label: "Queued for Loki",
    line: QUEUED_LINE,
    ownerDetail:
      "This account has no builder of its own (users.private_builder is off and no Loki Desktop is connected), so nothing was started. Take it over or add the person as a co-developer from the project's People tab.",
  },
  "cloud-builder-private": {
    code: "cloud-builder-private",
    label: "Queued for Loki",
    line: QUEUED_LINE,
    ownerDetail:
      "A cloud builder was requested for an account without private_builder. Only the founder's unit runs there.",
  },
  "builder-full": {
    code: "builder-full",
    label: "Queued",
    line: "Loki is busy with other work and starts this as soon as a place is free. You do not need to do anything.",
    ownerDetail:
      "The builder is waiting until it can admit the queued work. It checks again automatically.",
  },
};

/**
 * A refusal that means "saved, Loki starts it": an account with no builder of
 * its own. The access check names it `builder-required` or
 * `cloud-builder-private`; the dispatch path answers with this model's code,
 * `queued-for-loki` (lib/inject-core). The kickoff checked only the first two,
 * so every new account's "Make it happen" ended "No agent was started yet"
 * with Try again, when the request was saved and the owner already told.
 */
export function isQueuedForLokiCode(code: unknown): boolean {
  return (
    code === "queued-for-loki" || code === "builder-required" || code === "cloud-builder-private"
  );
}

/** The status for a code, in the words this viewer may see. */
export function describeExecutionStatus(
  code: ExecutionStatusCode,
  viewer: { isOwner: boolean },
): { code: ExecutionStatusCode; label: string; line: string; detail?: string } {
  const s = EXECUTION_STATUS[code];
  const base = { code, label: s.label, line: s.line };
  return viewer.isOwner ? { ...base, detail: s.ownerDetail } : base;
}

/**
 * Every wording a refusal has been stored under, by the code it means. A run
 * keeps the text it failed with for ever, and the text has changed: before
 * 2026-12-05 an account without a builder was refused with "No runner is
 * connected for this account…", so /approvals (which matched the new line
 * only) never offered those runs for take-over. The old wordings are
 * classified here instead of rewriting the rows.
 *
 * `like` is the SQL LIKE fragment for the same wording, so a query and the
 * classifier cannot drift (see `executionFailureLikes`).
 */
const FAILURE_WORDINGS: ReadonlyArray<{
  code: ExecutionStatusCode;
  test: RegExp;
  like: string;
}> = [
  {
    code: "queued-for-loki",
    test: /A person at Loki starts it/i,
    like: "%A person at Loki starts it%",
  },
  {
    code: "queued-for-loki",
    test: /Loki will start this for you/i,
    like: "%Loki will start this for you%",
  },
  {
    code: "queued-for-loki",
    test: /No runner is connected for this account/i,
    like: "%No runner is connected for this account%",
  },
  {
    code: "cloud-builder-private",
    test: /Cloud runner access is private for this account/i,
    like: "%Cloud runner access is private for this account%",
  },
  {
    code: "builder-full",
    test: /as many as it runs at once|agent sessions are already open/i,
    like: "%as many as it runs at once%",
  },
];

/** "2 of 2 in use, by Heidi and Loki". A runner before 0.8.95 said "working"
 *  or "running", which read as sessions at work. */
function placesInUse(detail: string, holding: readonly string[] = []): string {
  const names = [...new Set(holding.map((tab) => projectTitle({ name: tab })))];
  const by = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return `${detail.replace(/\b(?:working|running)$/, "in use")}${by ? `, by ${by}` : ""}`;
}

/** Human-readable details from the lane gate, without runner internals. */
export function builderSlotWaitLine(reason: unknown): string {
  const hold = parseLaneHold(reason);
  if (hold) {
    switch (hold.reason) {
      case "working-full":
      case "live-full":
        return `Waiting for a free place: ${placesInUse(hold.detail, hold.holding)}.`;
      case "low-memory":
        return `Waiting for the builder to free up memory (${hold.detail}).`;
      case "swap-full":
        return `Waiting for memory pressure on the builder to ease (${hold.detail}).`;
      case "low-disk":
        return `Waiting for the builder to have room on its disk (${hold.detail}).`;
      case "stuck":
        return "Waiting for another session to finish closing.";
      case "census-failed":
        return "Waiting for the builder to check for a free place.";
    }
  }
  if (typeof reason === "string") {
    const capacity = reason.match(
      /\((?:working|live)-full: (\d+ of \d+ (?:working|running|in use))\)/,
    );
    if (capacity) return `Waiting for a free place: ${placesInUse(capacity[1]!)}.`;
    if (reason.includes("(low-memory:")) return "Waiting for the builder to free up memory.";
    if (reason.includes("(swap-full:"))
      return "Waiting for memory pressure on the builder to ease.";
    if (reason.includes("(low-disk:")) return "Waiting for the builder to have room on its disk.";
    if (reason.includes("(stuck:")) return "Waiting for another session to finish closing.";
    if (reason.includes("(census-failed:"))
      return "Waiting for the builder to check for a free place.";
  }
  return EXECUTION_STATUS["builder-full"].line;
}

/** Why a start waits, its place in line, and that nobody has to do anything (R134-15). */
export function waitingStartLine(reason: unknown, position: number): string {
  return [
    reason ? builderSlotWaitLine(reason) : "Waiting for a computer to take it.",
    position > 1
      ? `${position - 1} ${position === 2 ? "start is" : "starts are"} ahead of it.`
      : "",
    "It starts by itself.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** The code a stored failure text means, or null when it is a real failure. */
export function classifyExecutionFailure(
  text: string | null | undefined,
): ExecutionStatusCode | null {
  if (!text) return null;
  // A code is its own answer: a message stores `meta.status`, a route answers
  // `code`, and both are read back through here.
  if (Object.hasOwn(EXECUTION_STATUS, text)) return text as ExecutionStatusCode;
  if (text === "builder-required") return "queued-for-loki";
  return FAILURE_WORDINGS.find((w) => w.test.test(text))?.code ?? null;
}

/** True when the text is "saved, Loki starts it", under any wording. */
export function isQueuedForLoki(text: string | null | undefined): boolean {
  const code = classifyExecutionFailure(text);
  return code === "queued-for-loki" || code === "cloud-builder-private";
}

/** True when the text is a queue state at all: nothing failed, nothing to retry. */
export function isQueuedNotFailed(text: string | null | undefined): boolean {
  return classifyExecutionFailure(text) !== null;
}

/** The SQL LIKE fragments for the given codes: one per stored wording. */
export function executionFailureLikes(codes: readonly ExecutionStatusCode[]): string[] {
  return FAILURE_WORDINGS.filter((w) => codes.includes(w.code)).map((w) => w.like);
}

/**
 * What a person reads in place of a refusal: the status's line, with every
 * operator prefix a hop added on the way up dropped ("Could not dispatch to
 * x: Injection failed: Dispatch failed before the prompt reached the agent:
 * …"). Null when the text is not a queue state, so the caller keeps its own
 * failure wording.
 */
export function executionLineFor(text: string | null | undefined): string | null {
  const code = classifyExecutionFailure(text);
  return code ? EXECUTION_STATUS[code].line : null;
}

// ── What a session is doing ─────────────────────────────────────────────────

export type SessionState = "working" | "idle" | "waiting" | "done" | "failed" | "queued";
export type SessionWaitingReason =
  | "permission"
  | "dialog"
  | "question"
  | "ci"
  | "sign_in"
  /** Its AI tool has no usage left (lib/handoff). */
  | "limit"
  | null;
export type SessionLiveness =
  | "live_pty"
  | "ended_resumable"
  | "ended"
  /** Asked for and not on a computer yet: it waits its turn (R33). */
  | "waiting_start";

export const SESSION_STATE_LABEL: Record<SessionState, string> = {
  working: "Working",
  idle: "Open",
  waiting: "Asking you",
  done: "Finished",
  failed: "Failed",
  queued: "Queued",
};

/**
 * One state for one session.
 *
 * `live` is whether its screen is up NOW (a fresh heartbeat lists the tab).
 * The rules that used to be broken, in order:
 *  - a live screen is never "queued": the side panel said "Queued for a
 *    runner" beside "Cloud runner online" because the run row alone was read;
 *  - an open dialog outranks everything: "Done. Waiting for your reply" was
 *    drawn over a permission prompt;
 *  - waiting on CI is working, not waiting on the person;
 *  - a finished run whose screen is gone is done/failed, never working.
 */
export function sessionStateOf(input: {
  live: boolean;
  /** The agent has an open question on its screen. */
  waitingReason?: SessionWaitingReason;
  /** A turn is in progress (prompt delivered, no answer yet). */
  turnInProgress?: boolean;
  /** The session's run, when it has one. */
  run?: {
    finished: boolean;
    outcome?: string | null;
    delivered?: boolean;
    error?: string | null;
  } | null;
}): { state: SessionState; waitingReason: SessionWaitingReason } {
  const reason = input.waitingReason ?? null;
  const run = input.run ?? null;
  if (input.live) {
    if (reason && reason !== "ci") return { state: "waiting", waitingReason: reason };
    if (input.turnInProgress || reason === "ci") return { state: "working", waitingReason: reason };
    if (run && !run.finished) return { state: "working", waitingReason: null };
    if (run?.finished)
      return { state: run.outcome === "success" ? "done" : "idle", waitingReason: null };
    return { state: "idle", waitingReason: null };
  }
  if (!run) return { state: "done", waitingReason: null };
  if (!run.finished) {
    // Not live and not finished: saved and waiting for a place, unless it was
    // already delivered — then the screen went away under it.
    return { state: run.delivered ? "failed" : "queued", waitingReason: null };
  }
  if (run.outcome === "success") return { state: "done", waitingReason: null };
  if (isQueuedNotFailed(run.error)) return { state: "queued", waitingReason: null };
  return { state: "failed", waitingReason: null };
}

// ── Who a notice is for ─────────────────────────────────────────────────────

/**
 * Text only the operator's tooling can act on. Home showed these to the owner
 * as "needs you" cards (2026-12-05): a lane's note that its pre-push hook
 * cannot pass in the sandbox, the builder's own session cap, a refusal that is
 * a queue state. None of them is something a person on Home can do anything
 * about, so none of them is theirs to read.
 */
const OPERATOR_NOTICE =
  /--no-verify|pre-push|husky|sandbox|gvisor|heavy-step|OOM|exit(?:ed with)? code 137|LD_LIBRARY_PATH|FONTCONFIG|node-pty|worktree|classifier/i;

export type NoticeAudience = "person" | "operator" | "nobody";

/**
 * `person`: show it. `operator`: keep it for the owner's details, never a
 * card. `nobody`: a queue state — nothing failed, and the surface that owns
 * the work already says "queued".
 */
export function noticeAudience(text: string | null | undefined): NoticeAudience {
  if (!text?.trim()) return "person";
  if (isQueuedNotFailed(text)) return "nobody";
  return OPERATOR_NOTICE.test(text) ? "operator" : "person";
}

/**
 * What a run's last step may say on a line a person reads. The agent's last
 * step is often its raw last tool call — a shell loop, a path, "5s hung or
 * idle" — and Home showed it as the row's status (2026-12-04: "Being built:
 * for i in $(seq 1 50); do …"). A step reads as a status only when it is
 * already a sentence; anything that looks like a command, a path, a tool name
 * or a timer is not shown. The raw text stays on the run for the owner's
 * details; it is simply never the status.
 */
const COMMANDISH =
  /[$`|;&<>{}\\]|\$\(|\bdo\b.*\bdone\b|^\s*(?:sudo|cd|git|gh|npm|npx|pnpm|yarn|node|tsx|bash|sh|zsh|curl|wget|grep|rg|sed|awk|cat|ls|rm|mv|cp|mkdir|sleep|echo|export|docker|systemctl|ssh|scp|python3?|for|while|if)\b|(?:^|\s)(?:\/|~\/|\.\.?\/)[\w.@-]+|[\w-]+\/[\w.-]+\.(?:ts|tsx|js|sh|json|md|css|html)\b|\b\d+\s?(?:s|ms|min)\b.*\b(?:idle|hung)\b|\b(?:idle|hung)\b|^(?:Bash|Read|Edit|Write|MultiEdit|Grep|Glob|Task|WebFetch)\b|--[a-z][\w-]*/i;

export function humanStep(text: string | null | undefined): string | null {
  const line = text?.trim().split(/\n/)[0]?.trim();
  if (!line || line.length < 3) return null;
  if (COMMANDISH.test(line)) return null;
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}
