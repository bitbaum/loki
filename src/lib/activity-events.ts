// Pure shaping for the Activity feed: turn raw dispatch + run rows into the
// events a person actually reads. No DB, no React — importable from tests.
//
// The problem this solves: a single unit of work writes TWO rows. The dispatch
// path inserts prompt_history (what was asked) and, for trackable intents, an
// orchestration_runs row (what happened). The feed rendered both, so every
// action appeared twice at the same minute — "sbb-lost-found · Next best" then
// "sbb-lost-found · Next best · waiting" — and neither copy was complete: the
// first had the ask with no outcome, the second an outcome with no ask.
// Reported from a phone 2026-08-26 as a log that says nothing.
//
// Here they are joined back into one event that answers all three questions a
// glance should answer: what did I ask for, what happened, and what now.

import { getAdapterLabel, getIntentLabel } from "@/config/control-intents";
import { promptDisplay, runStatus, type PromptDisplay } from "@/lib/activity-status";
import { ranOnName, type MachineNames } from "@/lib/machine-name";
import type { StatusTone } from "@/lib/constants/statuses";
import { openRunSignalsFromPayload, openRunState } from "@/lib/open-run-state";

/** How far apart a dispatch and its run may be recorded and still be the same
 *  work. Both rows are written in the same request handler, so real pairs land
 *  within milliseconds; the generous window absorbs clock skew between the
 *  control plane and a queued runner without ever reaching the NEXT dispatch of
 *  the same intent (autopilot's cadence is minutes, not seconds). */
export const CORRELATION_WINDOW_MS = 120_000;

export type ActivityOutcome =
  | "success"
  | "partial"
  | "error"
  | "timeout"
  | "hang"
  | "user_abort"
  | "unconfirmed"
  | "running"
  /** Unfinished, stopped for a person (lib/open-run-state). */
  | "waiting"
  /** Unfinished, reported once, then nothing for a while. */
  | "silent"
  /** Still in the queue: no computer has taken it (R73). */
  | "queued"
  /** Unfinished, sent long ago and never picked up. */
  | "not_started"
  | "replaced"
  | "dispatched";

/** Reading order for the outcome filter — worst first, because triage is the
 *  reason anyone opens this page. */
export const ACTIVITY_OUTCOME_LABEL: Record<ActivityOutcome, string> = {
  error: "Failed",
  unconfirmed: "Never confirmed",
  timeout: "Timed out",
  hang: "Stopped answering",
  replaced: "Replaced",
  user_abort: "Stopped by you",
  partial: "Partial",
  waiting: "Waiting for you",
  silent: "Gone quiet",
  queued: "Queued",
  not_started: "Not started",
  running: "Running",
  success: "Done",
  dispatched: "Sent",
};

/**
 * Closes that need nobody. Live on 2026-11-12, "33 runs need you" counted
 * briefs a newer one replaced ("superseded: the same brief was typed into the
 * live solon session…") and waits the owner cancelled himself ("you stopped
 * waiting from Control after no runner picked it up"). Neither is a failure
 * to act on, so they read as what they are and leave the needs-you count.
 */
const REPLACED_ERROR = /^superseded\b/i;
const STOPPED_BY_YOU_ERROR = /\byou stopped waiting\b/i;

export type RunVerification = { judge: string; met: boolean; gap?: string | null };

export type PromptSource = {
  id: string;
  projectKey: string;
  adapter: string;
  intent: string;
  customPrompt: string | null;
  resolvedPrompt: string | null;
  dispatchedAt: Date;
};

export type RunSource = {
  id: string;
  projectKey: string;
  adapter: string;
  intent: string;
  state: string | null;
  outcome: string | null;
  summary: {
    done?: string | null;
    next?: string | null;
    verification?: RunVerification | null;
  } | null;
  payload: {
    error?: string | null;
    followUp?: { line: string } | null;
    resultText?: string | null;
    /** Liveness the runner writes on an open run (lib/open-run-state). */
    lastProgressAt?: unknown;
    lastStep?: unknown;
    blocked?: unknown;
    /** The machine that took the run, recorded at its acknowledgement. */
    ranOn?: { channel?: unknown; hostname?: unknown; computer?: unknown } | null;
    oneOffChannel?: unknown;
  } | null;
  startedAt: Date;
  finishedAt: Date | null;
};

/** Where a run ran: the channel, and the machine's own name when recorded. */
export type ActivityMachine = { channel: string; hostname: string | null; computer?: string };

function machineOf(payload: RunSource["payload"]): ActivityMachine | null {
  const ranOn = payload?.ranOn;
  if (ranOn && typeof ranOn.channel === "string") {
    return {
      channel: ranOn.channel,
      hostname: typeof ranOn.hostname === "string" && ranOn.hostname ? ranOn.hostname : null,
      ...(typeof ranOn.computer === "string" ? { computer: ranOn.computer } : {}),
    };
  }
  return typeof payload?.oneOffChannel === "string"
    ? { channel: payload.oneOffChannel, hostname: null }
    : null;
}

export type LocalChatSource = {
  id: string;
  projectKey: string | null;
  gitBranch: string | null;
  promptText: string;
  occurredAt: Date;
};

export type ActivityEvent = {
  id: string;
  /** When the work was ASKED for — the anchor a person reasons about. */
  occurredAt: string;
  projectKey: string;
  agentLabel: string;
  intentLabel: string;
  /** Raw intent id, as stored — what a re-dispatch replays. The LABEL is for
   *  reading; only the id can be handed back to the dispatch pipeline. */
  intentId: string;
  status: StatusTone;
  outcome: ActivityOutcome;
  /** Why a queued run waits, as its builder said it. */
  waitingFor?: string | null;
  outcomeLabel: string;
  /** Wall-clock the run took, when it finished. */
  durationLabel: string | null;
  durationMs: number | null;
  /** What was asked. Null only for a run with no matching dispatch row. */
  ask: PromptDisplay | null;
  /** What the agent reported doing. */
  done: string | null;
  /** What it says comes next — the most actionable line in the feed. */
  next: string | null;
  /** Why it failed, when it did. Never truncated here: the UI decides. */
  error: string | null;
  /** What Loki did about the failure, in one sentence (lib/runs/follow-up). */
  followUp?: string | null;
  verification: RunVerification | null;
  /** True for a locally-typed Claude Code prompt (captured, never dispatched). */
  isLocalChat: boolean;
  runId: string | null;
  promptId: string | null;
  /** The machine it ran on; null when that was not recorded for this run. */
  machine?: ActivityMachine | null;
  /** How many like it this line stands for (collapseRepeats); absent is one. */
  repeats?: number;
};

/** Human duration, e.g. "2m 14s" / "830ms" / "1h 3m". */
export function formatDuration(startMs: number, endMs: number): string | null {
  const ms = endMs - startMs;
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${ms}ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem ? `${m}m ${rem}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function runOutcome(run: RunSource, error: string, nowMs: number): ActivityOutcome {
  if (REPLACED_ERROR.test(error)) return "replaced";
  if (STOPPED_BY_YOU_ERROR.test(error)) return "user_abort";
  const known: ActivityOutcome[] = [
    "success",
    "partial",
    "error",
    "timeout",
    "hang",
    "user_abort",
    "unconfirmed",
  ];
  if (run.outcome && (known as string[]).includes(run.outcome))
    return run.outcome as ActivityOutcome;
  if (run.payload?.error) return "error";
  // Not every unfinished run is running: Home's rule says which are waiting
  // for a person, silent, or never picked up (2026-11-12).
  if (!run.finishedAt)
    return openRunState(openRunSignalsFromPayload(run.startedAt, run.payload), nowMs);
  return "success";
}

/** Correlation key — the same triple both rows are written with. */
function pairKey(row: { projectKey: string; adapter: string; intent: string }): string {
  return `${row.projectKey} ${row.adapter} ${row.intent}`;
}

/**
 * Join dispatches to their runs, newest first.
 *
 * Each prompt is consumed at most once, by the CLOSEST run in time — so a burst
 * of three `next_best` dispatches to one project pairs 1:1 in order instead of
 * every run claiming the same first prompt. A dispatch with no run (queued, or
 * an intent that records no run) and a run with no dispatch (a resumed session)
 * both still render: neither half is dropped just because its partner is
 * missing, which is what a log is for.
 */
export function buildActivityEvents(input: {
  prompts: PromptSource[];
  runs: RunSource[];
  localChats?: LocalChatSource[];
  /** Real failure causes keyed by run id — beats the reaper's circular
   *  "timed out: exceeded max duration". */
  blockedReasons?: Map<string, string>;
  /** Runs no computer has taken yet, with the reason when one is known. */
  queuedRuns?: Map<string, string | null>;
  /** "Now", for telling a running run from one that went quiet. */
  nowMs?: number;
}): ActivityEvent[] {
  const { prompts, runs, localChats = [], blockedReasons = new Map(), nowMs = Date.now() } = input;

  const unclaimed = new Map<string, PromptSource[]>();
  for (const p of prompts) {
    const key = pairKey(p);
    const list = unclaimed.get(key) ?? [];
    list.push(p);
    unclaimed.set(key, list);
  }

  const claimPromptFor = (run: RunSource): PromptSource | null => {
    const list = unclaimed.get(pairKey(run));
    if (!list?.length) return null;
    const runMs = run.startedAt.getTime();
    let bestIdx = -1;
    let bestDelta = Infinity;
    for (let i = 0; i < list.length; i++) {
      const delta = Math.abs(list[i].dispatchedAt.getTime() - runMs);
      if (delta <= CORRELATION_WINDOW_MS && delta < bestDelta) {
        bestDelta = delta;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) return null;
    return list.splice(bestIdx, 1)[0];
  };

  const events: ActivityEvent[] = [];

  for (const run of runs) {
    const prompt = claimPromptFor(run);
    const rawError = (blockedReasons.get(run.id) || run.payload?.error || "").trim();
    const waits = !run.finishedAt && Boolean(input.queuedRuns?.has(run.id));
    const outcome = waits ? "queued" : runOutcome(run, rawError, nowMs);
    const done = run.summary?.done?.trim() || null;
    const next = run.summary?.next?.trim() || null;
    const resultText = run.payload?.resultText?.trim() || null;
    events.push({
      id: `run:${run.id}`,
      // Anchor on the dispatch when we have it: "when did I ask for this" is
      // the question a timeline answers. Runs that finish an hour later must
      // not re-sort above the work someone kicked off since.
      occurredAt: (prompt?.dispatchedAt ?? run.startedAt).toISOString(),
      projectKey: run.projectKey,
      agentLabel: getAdapterLabel(run.adapter),
      intentLabel: getIntentLabel(run.intent),
      intentId: run.intent,
      status:
        outcome === "hang"
          ? "negative"
          : outcome === "replaced" || outcome === "user_abort"
            ? "neutral"
            : runStatus(run),
      outcome,
      outcomeLabel: ACTIVITY_OUTCOME_LABEL[outcome],
      durationLabel: run.finishedAt
        ? formatDuration(run.startedAt.getTime(), run.finishedAt.getTime())
        : null,
      durationMs: run.finishedAt ? run.finishedAt.getTime() - run.startedAt.getTime() : null,
      ask: prompt ? promptDisplay(prompt) : null,
      done: done ?? (next ? null : resultText),
      next,
      error: rawError || null,
      followUp: run.payload?.followUp?.line ?? null,
      waitingFor: waits ? (input.queuedRuns?.get(run.id) ?? null) : null,
      verification: run.summary?.verification ?? null,
      isLocalChat: false,
      runId: run.id,
      promptId: prompt?.id ?? null,
      machine: machineOf(run.payload),
    });
  }

  // Dispatches nothing ever ran — queued behind an offline builder, or an
  // intent that records no run. Showing them is the difference between "your
  // work is waiting" and silence.
  for (const list of unclaimed.values()) {
    for (const prompt of list) {
      events.push({
        id: `prompt:${prompt.id}`,
        occurredAt: prompt.dispatchedAt.toISOString(),
        projectKey: prompt.projectKey,
        agentLabel: getAdapterLabel(prompt.adapter),
        intentLabel: getIntentLabel(prompt.intent),
        intentId: prompt.intent,
        status: "neutral",
        outcome: "dispatched",
        outcomeLabel: ACTIVITY_OUTCOME_LABEL.dispatched,
        durationLabel: null,
        durationMs: null,
        ask: promptDisplay(prompt),
        done: null,
        next: null,
        error: null,
        verification: null,
        isLocalChat: false,
        runId: null,
        promptId: prompt.id,
      });
    }
  }

  for (const chat of localChats) {
    events.push({
      id: `local_chat:${chat.id}`,
      occurredAt: chat.occurredAt.toISOString(),
      projectKey: chat.projectKey ?? "(unscoped)",
      agentLabel: "Claude Code",
      intentLabel: chat.gitBranch ? `local chat - ${chat.gitBranch}` : "local chat",
      intentId: "custom",
      status: "neutral",
      outcome: "dispatched",
      outcomeLabel: "Typed",
      durationLabel: null,
      durationMs: null,
      ask: promptDisplay({ customPrompt: chat.promptText, resolvedPrompt: null, intent: "custom" }),
      done: null,
      next: null,
      error: null,
      verification: null,
      isLocalChat: true,
      runId: null,
      promptId: null,
    });
  }

  return events.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

// ─── Triage ──────────────────────────────────────────────────────────────────

export const ACTIVITY_FILTERS = ["all", "attention", "running", "queued", "done"] as const;
export type ActivityFilter = (typeof ACTIVITY_FILTERS)[number];

export function normalizeActivityFilter(value: string | null | undefined): ActivityFilter {
  return ACTIVITY_FILTERS.includes(value as ActivityFilter) ? (value as ActivityFilter) : "all";
}

/** Outcomes that mean "a human should look at this". */
const NEEDS_ATTENTION: ReadonlySet<ActivityOutcome> = new Set<ActivityOutcome>([
  "error",
  "timeout",
  "hang",
  "partial",
  // A dispatch that never reached an agent is the most actionable of the lot:
  // nothing will retry it on its own, and the fault is in the delivery path
  // rather than in the work.
  "unconfirmed",
  // An agent stopped to ask the person something.
  "waiting",
]);

export function eventNeedsAttention(event: ActivityEvent): boolean {
  return NEEDS_ATTENTION.has(event.outcome);
}

/**
 * Dispatched, and nothing has run it yet.
 *
 * Exported so the KPI tile, the tab tally and the filtered list are ONE rule.
 * The hero counted this in its own `else if` chain while the list had no way
 * to select it, so "49 Queued" was the largest number on the page and the only
 * one you could not open — every other tile beside it is a link. Two copies of
 * the rule would be worse than none: a count and a list that disagree teach
 * people not to trust either.
 *
 * Attention wins over queued, matching the order the summary already used: a
 * dispatch that never reached an agent is reported as needing you, not as
 * patiently waiting.
 */
export function eventIsQueued(event: ActivityEvent): boolean {
  return (
    !eventNeedsAttention(event) &&
    (event.outcome === "dispatched" ||
      event.outcome === "queued" ||
      event.outcome === "not_started") &&
    !event.isLocalChat
  );
}

export function filterActivityEvents(
  events: ActivityEvent[],
  filter: ActivityFilter,
): ActivityEvent[] {
  if (filter === "all") return events;
  if (filter === "attention") return events.filter(eventNeedsAttention);
  if (filter === "running") return events.filter((e) => e.outcome === "running");
  if (filter === "queued") return events.filter(eventIsQueued);
  return events.filter((e) => e.outcome === "success");
}

export type ActivityTallies = {
  total: number;
  attention: number;
  running: number;
  queued: number;
  done: number;
};

export function tallyActivityEvents(events: ActivityEvent[]): ActivityTallies {
  return {
    total: events.length,
    attention: events.filter(eventNeedsAttention).length,
    running: events.filter((e) => e.outcome === "running").length,
    queued: events.filter(eventIsQueued).length,
    done: events.filter((e) => e.outcome === "success").length,
  };
}

/**
 * Calendar-day buckets in feed order, so a date is never repeated 20 times.
 *
 * The day is the day in the reader's zone, the same zone the heading
 * ("Today", "Yesterday") and the clock on each line are written in. It was
 * the UTC date: something that happened at 00:22 in Zurich was filed under
 * "Yesterday" with "00:22" beside it, every night until 01:00 (02:00 in
 * summer). Found 11 Dec 2026 on a picture of this list.
 */
export function groupEventsByDay(
  events: ActivityEvent[],
  timeZone: string,
): { day: string; events: ActivityEvent[] }[] {
  // en-CA writes a date as YYYY-MM-DD, the shape the heading compares with.
  const dayOf = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const groups: { day: string; events: ActivityEvent[] }[] = [];
  for (const event of events) {
    const at = new Date(event.occurredAt);
    const day = Number.isNaN(at.getTime()) ? event.occurredAt.slice(0, 10) : dayOf.format(at);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.events.push(event);
    else groups.push({ day, events: [event] });
  }
  return groups;
}

/**
 * Repeats collapse (redesign PRD 6.6): failures of one project with the same
 * cause, next to each other in the list, become one line that says how many.
 * The newest stays as the line, so its time and its link are the latest.
 * Only failures: two things that worked are two things that happened.
 */
export function collapseRepeats(
  events: readonly ActivityEvent[],
  causeOf: (event: ActivityEvent) => string,
): ActivityEvent[] {
  const out: ActivityEvent[] = [];
  for (const event of events) {
    const last = out[out.length - 1];
    const failed = event.status === "negative";
    if (
      failed &&
      last &&
      last.status === "negative" &&
      last.projectKey === event.projectKey &&
      last.outcome === event.outcome &&
      causeOf(last) === causeOf(event)
    ) {
      out[out.length - 1] = { ...last, repeats: (last.repeats ?? 1) + 1 };
      continue;
    }
    out.push(event);
  }
  return out;
}

/**
 * "Claude Code · g-latitudee7470", for a line's end. The machine by its own
 * name; "Loki Cloud" for the cloud; and when the run did not record where it
 * ran, that is said, not filled in.
 */
export function eventWhere(
  event: Pick<ActivityEvent, "agentLabel" | "machine" | "isLocalChat">,
  names: MachineNames,
): string {
  if (event.isLocalChat) return event.agentLabel;
  // A missing machine is not filled in, and it is not repeated on every row.
  if (!event.machine) return event.agentLabel;
  const machine = ranOnName(names, event.machine) ?? names.local;
  return `${event.agentLabel} · ${machine}`;
}

/**
 * The machine's name alone, as `eventWhere` says it; null when the run did
 * not record where it ran (and for a chat on the person's own computer,
 * which is not a run on a machine).
 */
export function eventMachineName(
  event: Pick<ActivityEvent, "machine" | "isLocalChat">,
  names: MachineNames,
): string | null {
  if (event.isLocalChat || !event.machine) return null;
  return ranOnName(names, event.machine) ?? names.local;
}

/** The filter value that means "the machine was not recorded". */
export const MACHINE_NOT_RECORDED = "not-recorded";

export type ActivityWhere = {
  /** An AI tool by the name the lines show; null for all. */
  tool: string | null;
  /** A machine by its own name, or MACHINE_NOT_RECORDED; null for all. */
  machine: string | null;
};

type WhereOption = { value: string; label: string; count: number };

/**
 * The AI tools and the machines that the window's events name, each with how
 * many events, most first (redesign PRD 6.6: filters by AI tool and machine).
 * "Machine not recorded" is offered as what it is, last.
 */
export function whereOptions(
  events: readonly Pick<ActivityEvent, "agentLabel" | "machine" | "isLocalChat">[],
  names: MachineNames,
): { tools: WhereOption[]; machines: WhereOption[] } {
  const tools = new Map<string, number>();
  const machines = new Map<string, number>();
  for (const event of events) {
    tools.set(event.agentLabel, (tools.get(event.agentLabel) ?? 0) + 1);
    if (event.isLocalChat) continue;
    const machine = eventMachineName(event, names) ?? MACHINE_NOT_RECORDED;
    machines.set(machine, (machines.get(machine) ?? 0) + 1);
  }
  const list = (map: Map<string, number>, lastValue?: string): WhereOption[] =>
    [...map.entries()]
      .map(([value, count]) => ({
        value,
        label: value === MACHINE_NOT_RECORDED ? "Machine not recorded" : value,
        count,
      }))
      .sort(
        (a, b) =>
          Number(a.value === lastValue) - Number(b.value === lastValue) ||
          b.count - a.count ||
          a.label.localeCompare(b.label),
      );
  return { tools: list(tools), machines: list(machines, MACHINE_NOT_RECORDED) };
}

/** The events of one AI tool, one machine, or both. A value that names nothing shows nothing. */
export function filterByWhere<
  T extends Pick<ActivityEvent, "agentLabel" | "machine" | "isLocalChat">,
>(events: readonly T[], where: ActivityWhere, names: MachineNames): T[] {
  if (!where.tool && !where.machine) return [...events];
  return events.filter((event) => {
    if (where.tool && event.agentLabel !== where.tool) return false;
    if (!where.machine) return true;
    if (event.isLocalChat) return false;
    return (eventMachineName(event, names) ?? MACHINE_NOT_RECORDED) === where.machine;
  });
}
