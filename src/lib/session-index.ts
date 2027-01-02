/**
 * The session index: every agent session of one account, on every machine,
 * as one list. Pure — session-index-load.ts reads the database.
 *
 * Three sources, merged:
 *  1. the runner heartbeats (`runtime_snapshots.openTabs` + `panes`): the
 *     PTYs that exist right now, on the cloud builder and on a computer;
 *  2. runs that have a lane of their own (`payload.sessionTab`): a lane whose
 *     PTY has gone is still listed, because its work folder can be resumed;
 *  3. hook rows (`agent_sessions`): CLI sessions the person started on their
 *     own computer, which Loki sees but does not own.
 *
 * "Live" means one thing here: a fresh heartbeat lists the PTY. The session
 * list, the fleet status and the Terminal's tabs all read this, so a lane can
 * no longer be "online: false" in one answer and open in another.
 */
import type { SessionMemory } from "@/lib/session-memory";
import type { RouteNotes } from "@/lib/autopilot-routing";
import { isHeartbeatFresh } from "@/lib/builder-presence";
import {
  sessionStateOf,
  type SessionLiveness,
  type SessionState,
  type SessionWaitingReason,
} from "@/lib/execution-status";
import { baseProjectKey, isDerivedRunTab } from "@/lib/run-tab";
import { isPersonTab } from "@/lib/home-terminal";
import type { PaneRecord } from "@/db/schema/runtime-snapshots";
import { isSessionKeepReason, type SessionKeepReason } from "@/lib/session-keep";
import { recentWarnings, type StoppedLane, type WarnedLane } from "@/lib/agent-execution/box-watch";
import type { KeptWorktree } from "@/lib/machine-info";
import type { SessionCensus } from "@/lib/agents/session-census";
import { sessionEndReason, isWatchdogEnd, recentEnds, type SessionEnd } from "@/lib/session-end";

/**
 * `machine_reported`: a session the machine's own census found (the AI
 * tool's list or its process), that Loki did not start and no hook told of.
 */
export type SessionOrigin = "loki_pty" | "hook_reported" | "machine_reported";

/** Why Loki stopped a session itself, when, and the sizes it measured. */
export type SessionStopped = Omit<StoppedLane, "tab">;

function stoppedFacts(stop: SessionStopped): SessionStopped {
  return {
    why: stop.why,
    at: stop.at,
    ...(stop.heldBytes ? { heldBytes: stop.heldBytes } : {}),
    ...(stop.capBytes ? { capBytes: stop.capBytes } : {}),
    ...(stop.filesKept === undefined ? {} : { filesKept: stop.filesKept }),
  };
}

function stoppedByWatchdog(end: SessionEnd): SessionStopped | null {
  const { why, ...rest } = end;
  return isWatchdogEnd(why) ? stoppedFacts({ why, ...rest }) : null;
}

/** The live session's memory warning, unless the session was restarted since. */
function memoryWarningOf(snap: IndexSnapshot, tab: string, now: number) {
  const found = recentWarnings(snap.warned ?? [], now).find((w) => lower(w.tab) === lower(tab));
  if (!found) return null;
  const restarted = (snap.ended ?? []).some(
    (e) => lower(e.tab) === lower(tab) && Date.parse(e.at) >= Date.parse(found.at),
  );
  const { tab: _tab, ...warning } = found;
  return restarted ? null : warning;
}

export type SessionRecord = {
  /** Stable: "<machine>:<tab>" for a Loki PTY or lane, "hook:<sessionId>". */
  id: string;
  tab: string | null;
  projectKey: string;
  machine: string;
  folder: string | null;
  provider: string | null;
  origin: SessionOrigin;
  liveness: SessionLiveness;
  state: SessionState;
  waitingReason: SessionWaitingReason;
  /** What the session is for, in the person's words when known. */
  title: string | null;
  model: string | null;
  /** Effort / reasoning level the session was running with, when known. */
  effort?: string | null;
  /** The branch in its folder, and the access it was started with. */
  branch?: string | null;
  /** On an ended session: the last commit in its folder, "a1b2c3d fix: …". */
  lastCommit?: string | null;
  /** What that branch was cut from. */
  baseBranch?: string | null;
  /** What it holds now and may hold, when its machine measures it. */
  memory?: SessionMemory | null;
  /** What the check of its local commands found at the start. */
  shellCheck?: string | null;
  /** When its AI tool asks before a connector acts, in that tool's words. */
  connectors?: string | null;
  /** Words typed in its input line and not sent; null when not reported. */
  unsentInput?: boolean | null;
  /** Its folder can be gone after a restart. */
  temporaryFolder?: boolean;
  /** Commands Loki knows that its AI tool does not. */
  unknownCommands?: string[] | null;
  permission?: PaneRecord["permission"] | null;
  startedAt?: string | null;
  runId: string | null;
  /** The CLI's own conversation id, when known. */
  sessionId: string | null;
  lastActivityAt: string | null;
  /** When the screen last printed (live sessions on a session-aware runner). */
  lastOutputAt: string | null;
  /** Processes the session started that still run; null when unknown. */
  children: number | null;
  /** Holding the builder's heavy-step lock since (ISO), or null. */
  heavyLockSince: string | null;
  /** Waiting its turn for that lock since (ISO), or null. */
  heavyLockWaitSince: string | null;
  /** Why Loki did not close it when it meant to (lib/session-keep), or null. */
  keptOpen: SessionKeepReason | null;
  /** Why Loki chose this model, when nobody named one (R93). */
  routeReason?: string | null;
  routeNotes?: RouteNotes | null;
  /** On a live session Loki brought back by itself: what happened, in words. */
  healed?: string | null;
  /**
   * Set on an ended session Loki stopped itself because its box froze or
   * held too much memory (lib/agent-execution/box-watch): why, and when.
   */
  stopped?: SessionStopped | null;
  /** Its machine has not answered since (ISO): the session may still be open there. */
  unreachableSince?: string | null;
  /** Why the session ended, for any reason, when the runner recorded it. */
  ended?: SessionEnd | null;
  /** On a live session: its last warning about memory, and when (R72). The
   *  runner warns once per climb, so this is what it held then, not now. */
  memoryWarning?: Omit<WarnedLane, "tab"> | null;
};

export type IndexSnapshot = {
  channel: string;
  observedAt: Date | null;
  openTabs: readonly string[] | null;
  panes: readonly PaneRecord[] | null;
  /** Sessions the runner stopped itself in the last day (machine.stopped). */
  stopped?: readonly StoppedLane[] | null;
  /** Every session the runner ended, with the reason (machine.ended). */
  ended?: readonly SessionEnd[] | null;
  /** The project copies on its disk, with branch and last commit. */
  worktrees?: readonly Pick<KeptWorktree, "folder" | "branch" | "commit">[] | null;
  /** Sessions the runner warned about their memory (machine.warned). */
  warned?: readonly WarnedLane[] | null;
  /** Every AI tool session the machine reports (machine.sessions). */
  census?: SessionCensus | null;
};

export type IndexRun = {
  id: string;
  projectKey: string;
  adapter: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  outcome: string | null;
  /** payload.sessionTab — the run's own lane, when it has one. */
  sessionTab: string | null;
  /** The builder it was sent to, when recorded. */
  channel: string | null;
  model: string | null;
  title: string | null;
  error: string | null;
  delivered: boolean;
  folder: string | null;
  lastProgressAt: Date | null;
  /** PRD item this run builds, when the handoff named one. */
  prdItem?: string | null;
  routeReason?: string | null;
  routeNotes?: RouteNotes | null;
  /** Branches the runner saw, when recorded. */
  branch?: string | null;
};

export type IndexHookSession = {
  sessionId: string;
  projectKey: string;
  cwd: string;
  agent: string;
  startedAt: Date;
  endedAt: Date | null;
  updatedAt: Date;
};

/** A lane whose PTY is gone can be resumed for this long after it ended. */
export const RESUMABLE_FOR_MS = 14 * 24 * 60 * 60 * 1000;
/** CLIs whose conversation can be continued in place (lib/agents/session-steering). */
const RESUMABLE_PROVIDERS = new Set(["claude", "codex", "gemini", "cursor", "grok"]);

const lower = (s: string) => s.toLowerCase();
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const latest = (...dates: Array<string | null>) =>
  dates
    .filter((d): d is string => Boolean(d))
    .sort()
    .pop() ?? null;

export function sessionIdOf(machine: string, tab: string): string {
  return `${machine}:${tab}`;
}

/** The run a tab's session belongs to: its own lane's run, or — for the
 *  project's shared tab — the project's newest run without a lane. */
function runForTab(
  tab: string,
  runs: readonly IndexRun[],
  ends: IndexSnapshot["ended"],
): IndexRun | null {
  const own = runs.find((r) => r.sessionTab && lower(r.sessionTab) === lower(tab));
  if (own) return own;
  if (isDerivedRunTab(tab)) return null;
  const newest =
    runs
      .filter((r) => !r.sessionTab && lower(r.projectKey) === lower(tab))
      .sort(
        (a, b) =>
          Number(a.finishedAt !== null) - Number(b.finishedAt !== null) ||
          b.startedAt.getTime() - a.startedAt.getTime(),
      )[0] ?? null;
  return newest && runOfEarlierSession(tab, newest.finishedAt, ends) ? null : newest;
}

/**
 * The run closed, and after that the session it ran in ended: whatever is open
 * under that name now is another session. A project's tab keeps its name from
 * one session to the next, so the name alone ties nothing. On 1 Jan 2027 the
 * session that built loki#2057 was listed as failed while it worked, with the
 * failure of a run from the day before: that run's session had ended with a
 * restart of the runner. A session Loki brought back itself goes on as before.
 */
function runOfEarlierSession(
  tab: string,
  runFinishedAt: Date | null,
  ends: IndexSnapshot["ended"],
): boolean {
  if (!runFinishedAt || isDerivedRunTab(tab)) return false;
  return (ends ?? []).some(
    (e) =>
      lower(e.tab) === lower(tab) && !e.resumedAt && Date.parse(e.at) >= runFinishedAt.getTime(),
  );
}

/** One row per session the person runs themselves, as its tool's hook told it. */
function hookRows(
  hooks: readonly IndexHookSession[],
  liveFolders: ReadonlySet<string>,
): SessionRecord[] {
  return hooks
    .filter((hook) => !liveFolders.has(hook.cwd))
    .map((hook) => ({
      id: `hook:${hook.sessionId}`,
      tab: null,
      projectKey: hook.projectKey,
      machine: "local",
      folder: hook.cwd,
      provider: hook.agent,
      origin: "hook_reported",
      liveness: "ended_resumable",
      state: hook.endedAt === null ? "working" : "idle",
      waitingReason: null,
      title: null,
      model: null,
      effort: null,
      runId: null,
      sessionId: hook.sessionId,
      lastActivityAt: iso(hook.updatedAt),
      lastOutputAt: null,
      children: null,
      heavyLockSince: null,
      heavyLockWaitSince: null,
      keptOpen: null,
    }));
}

/**
 * A run that reported work after its machine last sent its list of sessions is
 * open, though it is not on that list yet. A computer sends the list every five
 * minutes at worst, and until then a session that was busy working was listed as
 * ended, with a button to start it again (24 Dec 2026).
 */
function openSinceLastList(
  run: IndexRun,
  machine: string,
  snapshots: readonly IndexSnapshot[],
  now: number,
): boolean {
  const heard = run.lastProgressAt;
  if (run.finishedAt || !heard) return false;
  const snap = snapshots.find((s) => s.channel === machine);
  return Boolean(
    snap?.observedAt && isHeartbeatFresh(snap.observedAt, now) && heard > snap.observedAt,
  );
}

/** As long as the queue itself is looked back (db/queries/waiting-starts). */
const WAITS_AT_MOST_MS = 24 * 60 * 60_000;
/** An agent at work redraws its screen all the time, even while it thinks. */
const PRINTING_MS = 120_000;
/** What a finished turn still prints: its last words and an empty box. */
const LAST_WORDS_MS = 60_000;

/**
 * The screen was moving when the machine looked. A run that ended says nothing
 * about the turn the person asked for after it: such a session read "Finished"
 * while its agent worked, and Compute said "working" (26 Dec 2026).
 */
function printingNow(
  pane: Pick<PaneRecord, "lastOutputAt" | "agentCli"> | undefined,
  observedAt: Date | null,
  runEndedAt: Date | null,
): boolean {
  const last = pane?.agentCli && pane.lastOutputAt ? Date.parse(pane.lastOutputAt) : NaN;
  if (!Number.isFinite(last) || !observedAt) return false;
  if (observedAt.getTime() - last >= PRINTING_MS) return false;
  return !runEndedAt || last - runEndedAt.getTime() > LAST_WORDS_MS;
}

/** What a tab on a machine's fresh list is doing, from its screen and its run. */
function liveTabState(
  snap: IndexSnapshot,
  tab: string,
  run: Pick<IndexRun, "finishedAt" | "outcome" | "delivered" | "error"> | null,
) {
  const pane = (snap.panes ?? []).find((p) => lower(p.tab) === lower(tab) && p.paneIndex === 0);
  const { state, waitingReason } = sessionStateOf({
    live: true,
    waitingReason: (pane?.waiting ?? null) as SessionWaitingReason,
    // At the heavy-step lock (waiting its turn, or running under it) is
    // at work, however quiet the screen is.
    turnInProgress:
      Boolean(pane?.children || pane?.heavyLockSince || pane?.heavyLockWaitSince) ||
      printingNow(pane, snap.observedAt, run?.finishedAt ?? null),
    run: run
      ? {
          finished: run.finishedAt !== null,
          outcome: run.outcome,
          delivered: run.delivered,
          error: run.error,
        }
      : null,
  });
  return { pane, state, waitingReason };
}

/**
 * The session open in a tab NOW, for a reader that starts from the project's
 * newest run (lib/session-reads): what it is doing, and whether that run is
 * its own. The same rules as the index, so the two lists cannot disagree.
 * Null when no fresh report lists the tab: then the run is all there is.
 */
export function openSessionOf(input: {
  snapshots: readonly IndexSnapshot[];
  channel: string;
  tab: string;
  run: Pick<IndexRun, "finishedAt" | "outcome" | "delivered" | "error"> | null;
  now: number;
}): { state: SessionState; waitingReason: SessionWaitingReason; ownRun: boolean } | null {
  const snap = input.snapshots.find(
    (s) =>
      s.channel === input.channel &&
      isHeartbeatFresh(s.observedAt, input.now) &&
      (s.openTabs ?? []).some((t) => lower(t) === lower(input.tab)),
  );
  if (!snap) return null;
  const ownRun = Boolean(
    input.run && !runOfEarlierSession(input.tab, input.run.finishedAt, snap.ended),
  );
  const { state, waitingReason } = liveTabState(snap, input.tab, ownRun ? input.run : null);
  return { state, waitingReason, ownRun };
}

export function buildSessionIndex(input: {
  snapshots: readonly IndexSnapshot[];
  runs: readonly IndexRun[];
  hookSessions?: readonly IndexHookSession[];
  now?: number;
}): SessionRecord[] {
  const now = input.now ?? Date.now();
  const out: SessionRecord[] = [];
  const liveKeys = new Set<string>();
  const liveFolders = new Set<string>();
  const freshMachines = new Set<string>();

  for (const snap of input.snapshots) {
    if (!isHeartbeatFresh(snap.observedAt, now)) continue;
    freshMachines.add(snap.channel);
    for (const tab of snap.openTabs ?? []) {
      if (isPersonTab(tab)) continue;
      const run = runForTab(tab, input.runs, snap.ended);
      const { pane, state, waitingReason } = liveTabState(snap, tab, run);
      liveKeys.add(lower(tab));
      if (pane?.cwd) liveFolders.add(pane.cwd);
      out.push({
        id: sessionIdOf(snap.channel, tab),
        tab,
        projectKey: baseProjectKey(tab),
        machine: snap.channel,
        folder: pane?.cwd ?? run?.folder ?? null,
        provider: pane?.agentCli ?? run?.adapter ?? null,
        origin: "loki_pty",
        liveness: "live_pty",
        state,
        waitingReason,
        // A lane's own run holds the title a person may have renamed. The
        // project's shared tab only borrows the project's newest run, so there
        // the name given at launch comes first (R134 item 12).
        title: (isDerivedRunTab(tab) ? run?.title : null) ?? pane?.label ?? run?.title ?? null,
        model: pane?.model ?? run?.model ?? null,
        routeReason: run?.routeReason ?? null,
        routeNotes: run?.routeNotes ?? null,
        effort: pane?.effort ?? null,
        branch: pane?.branch ?? run?.branch ?? null,
        baseBranch: pane?.baseBranch ?? null,
        unknownCommands: pane?.unknownCommands ?? null,
        memory: pane?.memory ?? null,
        shellCheck: pane?.shellCheck ?? null,
        unsentInput: pane?.unsentInput ?? null,
        connectors: pane?.connectors ?? null,
        ...(pane?.temporaryFolder ? { temporaryFolder: true } : {}),
        permission: pane?.permission ?? null,
        startedAt: iso(run?.startedAt),
        runId: run?.id ?? null,
        sessionId: pane?.sessionId ?? null,
        lastActivityAt: latest(
          pane?.lastOutputAt ?? null,
          iso(run?.lastProgressAt),
          iso(run?.startedAt),
        ),
        lastOutputAt: pane?.lastOutputAt ?? null,
        children: pane?.children ?? null,
        heavyLockSince: pane?.heavyLockSince ?? null,
        heavyLockWaitSince: pane?.heavyLockWaitSince ?? null,
        keptOpen: isSessionKeepReason(pane?.keptOpen) ? pane.keptOpen : null,
        memoryWarning: memoryWarningOf(snap, tab, now),
      });
    }
  }

  // Lanes whose PTY is not in a fresh heartbeat: ended, and resumable while
  // their work folder plausibly exists. The runner has the last word — a
  // resume into a folder that is gone answers `session-ended`.
  for (const run of input.runs) {
    if (!run.sessionTab || liveKeys.has(lower(run.sessionTab))) continue;
    const machine = run.channel ?? "cloud";
    const ended = run.finishedAt ?? run.lastProgressAt ?? run.startedAt;
    const resumable =
      RESUMABLE_PROVIDERS.has(run.adapter ?? "") && now - ended.getTime() < RESUMABLE_FOR_MS;
    // A stop counts for this run only when it came after the run began.
    const stop = input.snapshots
      .filter((snap) => snap.channel === machine)
      .flatMap((snap) => [...(snap.stopped ?? [])])
      .find(
        (st) =>
          lower(st.tab) === lower(run.sessionTab!) && Date.parse(st.at) >= run.startedAt.getTime(),
      );
    const open = openSinceLastList(run, machine, input.snapshots, now);
    if (open) {
      liveKeys.add(lower(run.sessionTab));
      if (run.folder) liveFolders.add(run.folder);
    }
    const { state: said } = sessionStateOf({
      live: open,
      run: {
        finished: run.finishedAt !== null,
        outcome: run.outcome,
        delivered: run.delivered,
        error: run.error,
      },
    });
    // Nothing waits longer than a day: a start from last week was "Waiting for
    // a place" for good (26 Dec 2026). It never began.
    const state =
      said === "queued" && run.finishedAt && now - run.finishedAt.getTime() > WAITS_AT_MOST_MS
        ? "failed"
        : said;
    out.push({
      id: sessionIdOf(machine, run.sessionTab),
      tab: run.sessionTab,
      projectKey: run.projectKey,
      machine,
      folder: run.folder,
      provider: run.adapter,
      origin: "loki_pty",
      liveness: open ? "live_pty" : resumable ? "ended_resumable" : "ended",
      state,
      waitingReason: null,
      title: run.title,
      model: run.model,
      routeReason: run.routeReason ?? null,
      routeNotes: run.routeNotes ?? null,
      effort: null,
      branch: run.branch ?? null,
      startedAt: iso(run.startedAt),
      runId: run.id,
      sessionId: null,
      lastActivityAt: iso(ended),
      lastOutputAt: null,
      children: null,
      heavyLockSince: null,
      heavyLockWaitSince: null,
      keptOpen: null,
      stopped: stop ? stoppedFacts(stop) : null,
    });
  }

  // Sessions the runner wrote down when they ended, including a project's
  // own tab (no lane). Without this a stopped session vanished from the
  // list and the terminal said "Nothing open" (21 Dec 2026).
  const knownTabs = new Set(out.filter((r) => r.tab).map((r) => lower(r.tab!)));
  for (const snap of input.snapshots) {
    for (const end of recentEnds(snap.ended ?? [], now)) {
      if (liveKeys.has(lower(end.tab))) {
        // Running again: the stop stays said on its page for a day.
        if (end.resumedAt && now - Date.parse(end.resumedAt) < 24 * 60 * 60_000) {
          const live = out.find((r) => r.tab && lower(r.tab) === lower(end.tab));
          if (live) live.healed = sessionEndReason(end, now);
        }
        continue;
      }
      const existing = out.find((r) => r.tab && lower(r.tab) === lower(end.tab));
      if (existing) {
        // Another machine wrote a later end of the same session.
        if (existing.ended && Date.parse(existing.ended.at) > Date.parse(end.at)) continue;
        existing.ended = end;
        // It ran where its end was written down, whatever its run says.
        existing.machine = snap.channel;
        existing.id = sessionIdOf(snap.channel, existing.tab ?? end.tab);
        // Where it ran is what the runner saw; a run row holds the project's
        // main checkout, and a resume sent there opens another conversation.
        existing.folder = end.folder ?? existing.folder;
        existing.provider ??= end.provider ?? null;
        existing.model ??= end.model ?? null;
        existing.effort ??= end.effort ?? null;
        existing.title ??= end.task ?? null;
        if (existing.liveness === "ended") existing.liveness = "ended_resumable";
        const stop = stoppedByWatchdog(end);
        if (stop) existing.stopped = stop;
        continue;
      }
      if (knownTabs.has(lower(end.tab))) continue;
      knownTabs.add(lower(end.tab));
      out.push({
        id: sessionIdOf(snap.channel, end.tab),
        tab: end.tab,
        projectKey: end.projectKey ?? baseProjectKey(end.tab),
        machine: snap.channel,
        folder: end.folder ?? null,
        provider: end.provider ?? null,
        origin: "loki_pty",
        liveness: "ended_resumable",
        state: end.unexpected ? "failed" : "done",
        waitingReason: null,
        title: end.task ?? null,
        model: end.model ?? null,
        effort: end.effort ?? null,
        runId: null,
        sessionId: null,
        lastActivityAt: end.at,
        lastOutputAt: null,
        children: null,
        heavyLockSince: null,
        heavyLockWaitSince: null,
        keptOpen: null,
        ended: end,
        stopped: stoppedByWatchdog(end),
      });
    }
  }

  // Open when its machine was last heard from. A laptop that was shut, or a
  // builder that is down, took its sessions out of the list, or listed them
  // as ended for a reason nobody recorded.
  for (const snap of input.snapshots) {
    const seen = snap.observedAt;
    if (!seen || freshMachines.has(snap.channel)) continue;
    if (now - seen.getTime() > RESUMABLE_FOR_MS) continue;
    for (const tab of snap.openTabs ?? []) {
      if (isPersonTab(tab) || liveKeys.has(lower(tab))) continue;
      const row = out.find((r) => r.tab && lower(r.tab) === lower(tab));
      if (row) {
        if (row.machine === snap.channel && !row.ended) row.unreachableSince = iso(seen);
        continue;
      }
      const pane = (snap.panes ?? []).find((p) => lower(p.tab) === lower(tab) && p.paneIndex === 0);
      out.push({
        id: sessionIdOf(snap.channel, tab),
        tab,
        projectKey: baseProjectKey(tab),
        machine: snap.channel,
        folder: pane?.cwd ?? null,
        provider: pane?.agentCli ?? null,
        origin: "loki_pty",
        liveness: "ended_resumable",
        state: "idle",
        waitingReason: null,
        title: pane?.label ?? null,
        model: pane?.model ?? null,
        effort: pane?.effort ?? null,
        branch: pane?.branch ?? null,
        runId: null,
        sessionId: pane?.sessionId ?? null,
        lastActivityAt: pane?.lastOutputAt ?? iso(seen),
        lastOutputAt: null,
        children: null,
        heavyLockSince: null,
        heavyLockWaitSince: null,
        keptOpen: null,
        unreachableSince: iso(seen),
      });
    }
  }

  // Where the work of an ended session stands: read from its folder, which is
  // still there (R137.7).
  for (const row of out) {
    if (row.liveness === "live_pty" || !row.folder) continue;
    const copy = input.snapshots
      .find((snap) => snap.channel === row.machine)
      ?.worktrees?.find((w) => w.folder === row.folder);
    if (!copy) continue;
    row.branch = copy.branch ?? row.branch ?? null;
    row.lastCommit = copy.commit ?? null;
  }

  // CLI sessions the person runs themselves, reported by the CLI's hooks.
  // One that sits in a live Loki PTY's folder is that PTY, not a second row.
  out.push(...hookRows(input.hookSessions ?? [], liveFolders));

  // What each machine itself reports (PRD 6.5.1 point 5): the AI tools' own
  // lists and their processes. It names and corrects what is already here,
  // and adds the sessions nothing else knew of, so this list matches the
  // CLI's. A session in a live Loki PTY's folder is that PTY.
  for (const snap of input.snapshots) {
    if (!freshMachines.has(snap.channel)) continue;
    for (const s of snap.census?.sessions ?? []) {
      // Over: the tool still lists it, nothing runs. It is not a session a
      // person can open here, and it waits for nobody (R74).
      if (s.state === "ended") continue;
      const known = out.find((r) => r.sessionId !== null && r.sessionId === s.id);
      if (known) {
        // The tool's own name and state are better than a hook's guess.
        known.title ??= s.name;
        if (known.origin === "hook_reported" && s.state !== "unknown") known.state = s.state;
        known.folder ??= s.worktree ?? s.cwd;
        continue;
      }
      if (liveFolders.has(s.cwd) || (s.worktree && liveFolders.has(s.worktree))) continue;
      out.push({
        id: `machine:${snap.channel}:${s.tool}:${s.id}`,
        tab: null,
        projectKey: (s.worktree ?? s.cwd).split("/").filter(Boolean).pop() ?? "",
        machine: snap.channel,
        folder: s.worktree ?? s.cwd,
        provider: s.tool,
        origin: "machine_reported",
        liveness: "ended_resumable",
        // Not reported is not "working": it is listed as open, no more.
        state: s.state === "unknown" ? "idle" : s.state,
        waitingReason: null,
        title: s.name,
        model: null,
        effort: null,
        runId: null,
        sessionId: s.from === "cli" ? s.id : null,
        lastActivityAt: s.startedAt === null ? null : new Date(s.startedAt).toISOString(),
        lastOutputAt: null,
        children: null,
        heavyLockSince: null,
        heavyLockWaitSince: null,
        keptOpen: null,
      });
    }
  }

  return orderSessionIndex(fillMissingFolders(out));
}

/**
 * A row whose folder was never stored takes the worktree of the same tab,
 * or of another session of the same project, on the same machine: a folder
 * of one computer is no folder on another. Nothing is invented: if no
 * sibling recorded a folder, the row stays empty and the list says so.
 */
export function fillMissingFolders(
  rows: readonly SessionRecord[],
  /** By machine, then by project in lower case (lib/project-folders). */
  projectFolders: Readonly<Record<string, Readonly<Record<string, string>>>> = {},
): SessionRecord[] {
  const byTab = new Map<string, string>();
  const byProject = new Map<string, string>();
  const at = (machine: string, key: string) => `${machine}\n${lower(key)}`;
  for (const [machine, folders] of Object.entries(projectFolders)) {
    for (const [key, folder] of Object.entries(folders)) {
      if (folder) byProject.set(at(machine, key), folder);
    }
  }
  for (const row of rows) {
    if (!row.folder || !row.folder.includes("/")) continue;
    if (row.tab) byTab.set(at(row.machine, row.tab), row.folder);
    if (row.projectKey) byProject.set(at(row.machine, row.projectKey), row.folder);
    const base = row.folder.split("/").filter(Boolean).pop();
    if (base) byProject.set(at(row.machine, base), row.folder);
  }
  const realPath = (folder: string | null | undefined) => Boolean(folder && folder.includes("/"));
  return rows.map((row) => {
    if (realPath(row.folder)) return row;
    const folder =
      (row.tab ? byTab.get(at(row.machine, row.tab)) : undefined) ??
      (row.projectKey ? byProject.get(at(row.machine, row.projectKey)) : undefined) ??
      null;
    return folder ? { ...row, folder } : row;
  });
}

const STATE_ORDER: Record<SessionState, number> = {
  waiting: 0,
  working: 1,
  failed: 2,
  queued: 3,
  idle: 4,
  done: 5,
};

/** What needs the person first, then what is live, then newest. */
export function orderSessionIndex(rows: readonly SessionRecord[]): SessionRecord[] {
  return [...rows].sort(
    (a, b) =>
      Number(b.liveness === "live_pty") - Number(a.liveness === "live_pty") ||
      STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
      (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? "") ||
      a.id.localeCompare(b.id),
  );
}

export type SessionIndexFilter = {
  machine?: string | null;
  provider?: string | null;
  state?: string | null;
  project?: string | null;
  live?: boolean;
};

export function filterSessionIndex(
  rows: readonly SessionRecord[],
  f: SessionIndexFilter,
): SessionRecord[] {
  return rows.filter(
    (r) =>
      (!f.machine || r.machine === f.machine) &&
      (!f.provider || r.provider === f.provider) &&
      (!f.state || r.state === f.state) &&
      (!f.project || lower(r.projectKey) === lower(f.project)) &&
      (!f.live || r.liveness === "live_pty"),
  );
}

export const SESSION_INDEX_PAGE = 50;
export const SESSION_INDEX_PAGE_MAX = 200;

/** One page, with the cursor for the next. No cap on how far a caller reads. */
export function pageSessionIndex(
  rows: readonly SessionRecord[],
  cursor: string | null | undefined,
  limit = SESSION_INDEX_PAGE,
): { sessions: SessionRecord[]; total: number; nextCursor: string | null } {
  const size = Math.min(
    Math.max(Math.floor(limit) || SESSION_INDEX_PAGE, 1),
    SESSION_INDEX_PAGE_MAX,
  );
  const start = Math.max(0, Number.parseInt(cursor ?? "0", 10) || 0);
  const sessions = rows.slice(start, start + size);
  return {
    sessions,
    total: rows.length,
    nextCursor: start + size < rows.length ? String(start + size) : null,
  };
}

/** How many sessions are doing work now: the number the cap counts. Idle and
 *  finished sessions hold a PTY but not a place. */
export function workingSessionCount(rows: readonly SessionRecord[], machine: string): number {
  return rows.filter(
    (r) =>
      r.machine === machine &&
      r.liveness === "live_pty" &&
      (r.state === "working" || r.state === "waiting"),
  ).length;
}

/** The live session that has been idle longest: the one Loki parks itself
 *  when the builder is full, instead of asking a person to close something. */
export function longestIdleSession(
  rows: readonly SessionRecord[],
  machine: string,
): SessionRecord | null {
  return (
    rows
      .filter(
        (r) =>
          r.machine === machine &&
          r.liveness === "live_pty" &&
          r.origin === "loki_pty" &&
          (r.state === "idle" || r.state === "done") &&
          !r.heavyLockSince &&
          !r.heavyLockWaitSince &&
          !r.keptOpen &&
          !r.children,
      )
      .sort((a, b) => (a.lastActivityAt ?? "").localeCompare(b.lastActivityAt ?? ""))[0] ?? null
  );
}
