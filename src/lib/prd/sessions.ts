/**
 * What a project's sessions say about a PRD build, read from their handoffs
 * (redesign PRD 9A, 0A.5). A session writes its handoff file; the runner
 * already sends it to the server (`project_states`). This turns those rows
 * into the two things the PRD page shows:
 *
 *   - the session's own report, word for word: what it says it did, what it
 *     says is next, its commit, and when it last wrote. Shown as a claim.
 *   - which items it names, so an item shows "A session is working on it" or
 *     "Claimed done by the session · not counted".
 *
 * A session's word never changes an item's status past In progress: Built,
 * Verified and Live come from merged work and checks only (status.ts).
 *
 * Pure: it is given rows and the PRD's item IDs.
 */
import {
  DEFAULT_MACHINE_NAMES,
  ranOnName,
  type MachineNames,
  type RanOn,
} from "@/lib/machine-name";
import type { PrdSession } from "./status";

/** The handoff columns of a `project_states` row this needs. */
export type SessionStateRow = {
  tabName: string;
  agentRunning: boolean;
  /** "ready" | "working" | null, as the session wrote it. */
  sessionStatus: string | null;
  sessionDone: string | null;
  sessionNext: string | null;
  sessionCommit: string | null;
  sessionTests: string | null;
  sessionBlockReason: string | null;
  sessionUpdatedAt: Date | string | null;
  currentPromptLabel: string | null;
  activeAgents: string[];
  closedAt: Date | string | null;
};

/** A session's own account, for the card at the top of the PRD page. */
export type PrdSessionReport = {
  tab: string;
  state: "working" | "idle" | "held" | "ended";
  /** Why it is held, in words; null when it is not. */
  heldReason: string | null;
  /** What the session says it did. Its words, not a finding. */
  done: string | null;
  /** What the session says comes next. */
  next: string | null;
  /** The commit it names, when it names one. */
  commit: string | null;
  tests: string | null;
  aiTool: string | null;
  /** When the session last wrote its handoff, ISO; null when it never did. */
  updatedAt: string | null;
  /** Items its report names as done, and as being worked on. */
  claims: string[];
  workingOn: string[];
  /** What the session is called, and the builder that holds it. */
  title?: string | null;
  channel?: "cloud" | "local" | null;
  runId?: string | null;
  /** The item it was started for from this page: only such a build can be paused. */
  builds?: string | null;
};

/** What the list of sessions knows about a tab and a handoff does not say. */
export type SessionInfo = {
  title: string | null;
  model: string | null;
  machine: string | null;
  channel: "cloud" | "local" | null;
  runId: string | null;
};

const AI_TOOL_NAMES: Record<string, string> = {
  claude: "Claude Code",
  codex: "Codex",
  cursor: "Cursor",
  gemini: "Gemini",
  grok: "Grok Build",
  antigravity: "Antigravity",
};

/** Why a build its owner paused is held, as the page says it. */
export const PAUSED_BY_OWNER = "You paused it. It waits for your word to go on.";

/** Why a build whose session asked something is held, once it has waited a while. */
export const ASKED_OWNER = "it is waiting for an answer from you";
/** Asked this long without an answer: other items go on meanwhile. Shorter,
 *  every quick question would start a second session beside the first. */
export const ASKED_HOLDS_MS = 10 * 60_000;

const HELD_WORDS: Record<string, string> = {
  awaiting_user: ASKED_OWNER,
  external_dependency: "it is waiting for something outside Loki",
  manual_pause: "it was paused by hand",
};

const iso = (value: Date | string | null): string | null =>
  value === null ? null : value instanceof Date ? value.toISOString() : value;

/** The item IDs of this PRD that a text names, in the order they appear.
 *  With no PRD at hand (`known` null), whatever is written like one. */
export function itemIdsIn(text: string | null, known: ReadonlySet<string> | null): string[] {
  if (!text) return [];
  const found: string[] = [];
  for (const match of text.matchAll(
    /(?<![\w.])(R-?\d+(?:\.\d+)?[a-z]?|S\d+[a-z]?)(?![\w]|\.\d)/g,
  )) {
    const id = match[1];
    if ((!known || known.has(id)) && !found.includes(id)) found.push(id);
  }
  return found;
}

/** The commit a handoff names. Its field often reads "none" with a reason after it. */
function commitIn(field: string | null): string | null {
  return /\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/.exec(field ?? "")?.[0] ?? null;
}

export function readSessions(
  rows: SessionStateRow[],
  knownIds: Iterable<string>,
  infoOf: (tab: string) => SessionInfo | null = () => null,
): { sessions: PrdSession[]; reports: PrdSessionReport[] } {
  const known = new Set(knownIds);
  const sessions: PrdSession[] = [];
  const reports: PrdSessionReport[] = [];

  for (const row of rows) {
    const heldReason = row.sessionBlockReason
      ? (HELD_WORDS[row.sessionBlockReason] ?? row.sessionBlockReason)
      : null;
    const working = row.agentRunning || row.sessionStatus === "working";
    const state: PrdSessionReport["state"] = row.closedAt
      ? "ended"
      : heldReason
        ? "held"
        : working
          ? "working"
          : "idle";
    const tool = row.activeAgents[0];
    const aiTool = tool ? (AI_TOOL_NAMES[tool] ?? tool) : null;
    const updatedAt = iso(row.sessionUpdatedAt);

    const claims = itemIdsIn(row.sessionDone, known);
    // What it is on now: the items its current task names; failing that, the
    // first item its "next" line names. That line is a queue, and marking the
    // whole queue In progress would show work nobody has started.
    const fromTask = itemIdsIn(row.currentPromptLabel, known);
    const workingOn = (
      fromTask.length > 0 ? fromTask : itemIdsIn(row.sessionNext, known).slice(0, 1)
    ).filter((id) => !claims.includes(id));

    // A session that says nothing and names nothing is not part of the build.
    const silent = !row.sessionDone && !row.sessionNext && !row.sessionCommit;
    if (silent && workingOn.length === 0) continue;
    const commit = commitIn(row.sessionCommit);

    const info = infoOf(row.tabName);
    reports.push({
      tab: row.tabName,
      title: info?.title ?? null,
      channel: info?.channel ?? null,
      runId: info?.runId ?? null,
      state,
      heldReason,
      done: row.sessionDone,
      next: row.sessionNext,
      commit,
      tests: row.sessionTests,
      aiTool,
      updatedAt,
      claims,
      workingOn,
    });

    const base = {
      tab: row.tabName,
      aiTool,
      title: info?.title ?? null,
      model: info?.model ?? null,
      machine: info?.machine ?? null,
      channel: info?.channel ?? null,
      runId: info?.runId ?? null,
      lastProgressAt: updatedAt,
    };
    for (const itemId of claims) {
      // A claim alone links no live session to the item: it is shown as a
      // claim and the item stays where its evidence puts it.
      sessions.push({ ...base, itemId, state: "ended", heldReason: null, claimedDone: true });
    }
    if (state === "ended") continue;
    for (const itemId of workingOn) {
      sessions.push({ ...base, itemId, state, heldReason, claimedDone: false });
    }
  }

  // The session that wrote last leads.
  reports.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  return { sessions, reports };
}

/**
 * Sessions started for an item from the PRD page (redesign PRD 9A "Linking",
 * R5.2), from the runs that carry the item on them. A run is evidence that a
 * session is on the item, never that the item is done.
 */
export function sessionsFromRuns(
  runs: ReadonlyArray<{
    id?: string;
    adapter: string | null;
    startedAt: Date;
    payload: {
      prdBuild?: {
        slug: string;
        tab: string;
        item: string;
        step?: string | null;
        prdVersion?: string | null;
        /** What the watchdog last decided for it, in its own words. */
        nextWhy?: string | null;
        /** Set when the watchdog paused it and told the owner. */
        toldOwnerAt?: number | null;
        /** Set while its owner has paused it. */
        pausedByOwnerAt?: number | null;
        /** Since when its session asks its owner something. */
        askedAt?: number | null;
      } | null;
      model?: string | null;
      sessionTitle?: string | null;
      lastProgressAt?: string | null;
      oneOffChannel?: string | null;
      /** The machine that took the run, recorded when its runner acknowledged it. */
      ranOn?: RanOn | null;
    } | null;
  }>,
  input: {
    slug: string;
    /** AI tool and machine names, as a person reads them. */
    aiToolNames: Readonly<Record<string, string>>;
    machineName: (channel: string) => string;
    /** Every machine by its id and host name, for one written down on the run. */
    names?: MachineNames;
    /** Is that builder connected now? Absent when the caller did not look. */
    machineOnline?: (channel: string) => boolean;
    now: number;
    /** How recently a run must have reported to count as working. */
    workingWindowMs: number;
  },
): PrdSession[] {
  const out: PrdSession[] = [];
  for (const run of runs) {
    const mark = run.payload?.prdBuild;
    if (!mark || mark.slug !== input.slug) continue;
    const last = run.payload?.lastProgressAt ?? null;
    const lastMs = last ? Date.parse(last) : NaN;
    // Paused by the watchdog, with the owner told: held, and why in the
    // watchdog's own sentence (which AI tool could not continue, which could).
    const byOwner = Boolean(mark.pausedByOwnerAt);
    const paused = byOwner || Boolean(mark.toldOwnerAt && mark.nextWhy);
    const asked = Boolean(mark.askedAt && input.now - mark.askedAt >= ASKED_HOLDS_MS);
    // Where it ran: the machine that took it by its own name when that was
    // recorded, else the channel it was sent to.
    const ranOn = run.payload?.ranOn;
    const channel = ranOn?.channel ?? run.payload?.oneOffChannel ?? null;
    out.push({
      itemId: mark.item,
      plan: mark.slug,
      tab: mark.tab,
      title: run.payload?.sessionTitle ?? null,
      runId: run.id ?? null,
      channel: channel === "cloud" || channel === "local" ? channel : null,
      step: mark.step ?? null,
      version: mark.prdVersion ?? null,
      startedAt: run.startedAt.toISOString(),
      state:
        paused || asked
          ? "held"
          : Number.isFinite(lastMs) && input.now - lastMs < input.workingWindowMs
            ? "working"
            : "idle",
      heldReason: byOwner ? PAUSED_BY_OWNER : paused ? mark.nextWhy! : asked ? ASKED_OWNER : null,
      aiTool: run.adapter ? (input.aiToolNames[run.adapter] ?? run.adapter) : null,
      model: run.payload?.model ?? null,
      // Not recorded is said as that: it was once shown as Loki Cloud.
      machine:
        channel === null
          ? null
          : ((channel === "cloud"
              ? null
              : ranOnName(input.names ?? DEFAULT_MACHINE_NAMES, ranOn)) ??
            input.machineName(channel)),
      lastProgressAt: Number.isFinite(lastMs) ? new Date(lastMs).toISOString() : null,
      claimedDone: false,
      ...(channel && input.machineOnline && !input.machineOnline(channel)
        ? { disconnected: true }
        : {}),
    });
  }
  return out;
}
