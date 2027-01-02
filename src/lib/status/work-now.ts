/**
 * What is working now: the one definition, for every place that says it.
 *
 * Activity, Compute, the start screen, the top bar and Ask Loki each worked
 * this out on their own, from different records, and gave four answers at the
 * same minute. They all read this now, from the one status (lib/status/read).
 *
 *   working   the session printed something lately, or the run it works on
 *             reported work lately
 *   waiting   it cannot go on until the person answers, allows or signs in
 *   queued    asked for, and no computer has started it yet
 *   silent    it should be working and does not report: it went quiet, was
 *             never picked up, or its AI tool ended
 *   idle      open, with nothing to do
 *
 * A session and the run it works on are one piece of work, never two. An idle
 * session whose run went quiet is "silent", not "working": counting such a run
 * as working is how one page named a job that another page could not see.
 * A person's own terminal is never work.
 *
 * Pure and safe for the browser.
 */
import { aiToolName } from "@/lib/prd-build/tool-name";
import { isPersonTab } from "@/lib/home-terminal";
import { sessionStatusWords } from "@/lib/session-status";
import { briefTitle, plainText } from "@/lib/plain-words";
import { projectTitle } from "@/lib/project-display";
import { baseProjectKey } from "@/lib/run-tab";
import { REPORT_LEAD } from "@/lib/task-title";
import { humanSessionTitle } from "@/lib/session-list-display";
import {
  sessionLine,
  type MachineStatus,
  type OpenRun,
  type SessionStatus,
  type Status,
} from "./model";

export type WorkState = "working" | "waiting" | "queued" | "silent" | "idle";

export type WorkEntry = {
  /** Stable while the work goes on; never shown. */
  id: string;
  state: WorkState;
  /** The project's key, for comparing; null when it belongs to none. */
  projectKey: string | null;
  /** The project as a person says it. */
  project: string;
  /** What the session is called, when that says more than the project. */
  title: string | null;
  aiTool: string | null;
  model: string | null;
  machine: string | null;
  /** Since when it has been in this state, ISO; null when not reported. */
  since: string | null;
  /** Its state in words. */
  line: string;
  /** Its session's tab in the Terminal; null for one Loki did not start. */
  tab: string | null;
  /** That session in the Terminal, or the Terminal when there is no tab. */
  href: string;
  /** Started outside Loki, in somebody's own terminal. */
  outside: boolean;
};

export type WorkNow = {
  /** False until a machine has reported lately. */
  machineOn: boolean;
  /** When any machine last reported, ISO. */
  lastSeen: string | null;
  working: WorkEntry[];
  waiting: WorkEntry[];
  queued: WorkEntry[];
  silent: WorkEntry[];
  idle: WorkEntry[];
};

export const NOTHING_RUNNING = "Nothing is running right now.";

const NO_PROJECT = "A session outside Loki";
/** Ids a machine gives a session nobody named. */
const RAW_ID = /^(?:pid:\d+|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{16,}|ses_\w+)$/i;

/** Longer than this is a request, not a name. */
const NAME_MAX = 48;

const named = (value: string | null | undefined): string | null => {
  const text = value?.trim();
  // A session is often called by its first words: a folder says nothing here.
  if (!text || RAW_ID.test(text)) return null;
  if (REPORT_LEAD.test(text)) return "A change asked for on the site";
  const words = briefTitle(text) ?? plainText(text);
  // The first words of a request can be the whole request: its name is enough.
  return (
    (words.length > NAME_MAX
      ? humanSessionTitle(words.replace(/\s*\([^)]*\)/g, ""), words.slice(0, NAME_MAX))
      : words) || null
  );
};

/** "Tlonix: Tlonix site translations" says the project twice. */
function withoutProject(title: string | null, project: string): string | null {
  if (!title?.toLowerCase().startsWith(`${project.toLowerCase()} `)) return title;
  const rest = title.slice(project.length).trim();
  return rest.includes(" ") ? rest[0]!.toUpperCase() + rest.slice(1) : title;
}

/** Where a session opens. */
function sessionHref(channel: string | null, tab: string): string {
  const source = channel === null ? "" : `source=${channel === "cloud" ? "cloud" : "machine"}&`;
  return `/terminal?${source}tab=${encodeURIComponent(tab)}`;
}

function sessionEntry(m: MachineStatus, s: SessionStatus): WorkEntry | null {
  const outside = s.outside === true;
  // A process nobody named and that says nothing is not a piece of work.
  if (outside && s.state === "unknown") return null;
  const key = outside ? (s.project ?? null) : baseProjectKey(s.tab);
  const project = key ? projectTitle({ name: key }) : NO_PROJECT;
  const title = withoutProject(named(s.label) ?? (outside ? named(s.tab) : null), project);
  const state: WorkState = s.state === "unknown" ? "silent" : s.state;
  return {
    id: `${m.channel}:${s.tab}`,
    state,
    projectKey: key,
    project,
    title: title && title.toLowerCase() !== project.toLowerCase() ? title : null,
    aiTool: s.aiTool && aiToolName(s.aiTool),
    model: s.model,
    machine: m.name,
    since: s.since,
    line: state === "silent" ? "Not reporting what it does" : sessionLine(s, null),
    tab: outside ? null : s.tab,
    href: outside ? "/terminal" : sessionHref(m.channel, s.tab),
    outside,
  };
}

/** What an open run says on its own, with no word from its session. */
function runState(run: OpenRun): { state: WorkState; line: string; since: string | null } {
  if (run.state === "waiting") {
    if (run.blocked === "exited") {
      return { state: "silent", line: "Stopped: its AI tool ended", since: run.heardAt };
    }
    const line = sessionStatusWords({
      state: "waiting",
      waitingReason: run.blocked === "auth" ? "sign_in" : "permission",
    });
    return { state: "waiting", line, since: run.heardAt };
  }
  if (run.state === "silent") return { state: "silent", line: "Went quiet", since: run.heardAt };
  if (run.state === "not_started") {
    return { state: "silent", line: "Never started", since: run.startedAt };
  }
  return run.heardAt
    ? { state: "working", line: "Working", since: run.startedAt }
    : { state: "queued", line: "Starting", since: run.startedAt };
}

function runEntry(run: OpenRun): WorkEntry {
  const project = projectTitle({ name: run.projectKey });
  return {
    id: `run:${run.id}`,
    ...runState(run),
    projectKey: run.projectKey,
    project,
    title: named(run.title),
    aiTool: run.aiTool,
    model: run.model,
    machine: run.machine,
    tab: run.tab,
    href: sessionHref(run.channel, run.tab),
    outside: false,
  };
}

/** One piece of work from its session and the run it works on. */
function joined(session: WorkEntry, run: OpenRun): WorkEntry {
  const own = runState(run);
  const title = session.title ?? named(run.title);
  // The session's own word is newer than the run's, except when the session
  // says nothing useful: an idle prompt, or no report at all.
  if (session.state !== "idle" && session.state !== "silent") {
    const since = session.since ?? (session.state === "working" ? run.startedAt : null);
    return { ...session, since, title };
  }
  return { ...session, ...own, title };
}

/** The longest at it first; with no time reported, in the order reported. */
const oldestFirst = (a: WorkEntry, b: WorkEntry) => (a.since ?? "").localeCompare(b.since ?? "");

export function workNow(status: Pick<Status, "machines" | "openRuns" | "queued"> | null): WorkNow {
  const machines = status?.machines ?? [];
  const runs = status?.openRuns ?? [];
  const starts = status?.queued ?? [];
  const used = new Set<string>();
  const inQueue = new Set(starts.flatMap((s) => (s.runId ? [s.runId] : [])));
  const entries: WorkEntry[] = [];

  for (const m of machines) {
    if (!m.on) continue;
    for (const s of m.sessions) {
      if (isPersonTab(s.tab)) continue;
      const entry = sessionEntry(m, s);
      if (!entry) continue;
      const mine = entry.outside
        ? []
        : runs.filter(
            (r) =>
              !inQueue.has(r.id) &&
              !used.has(r.id) &&
              r.tab.toLowerCase() === s.tab.toLowerCase() &&
              (r.channel === null || r.channel === m.channel),
          );
      for (const r of mine) used.add(r.id);
      // Newest first: an older open run on the same session is the same work.
      entries.push(mine[0] ? joined(entry, mine[0]) : entry);
    }
  }
  const seenTabs = new Set<string>();
  for (const r of runs) {
    if (used.has(r.id) || inQueue.has(r.id) || isPersonTab(r.tab)) continue;
    const place = `${r.channel ?? ""}:${r.tab.toLowerCase()}`;
    if (seenTabs.has(place)) continue;
    seenTabs.add(place);
    entries.push(runEntry(r));
  }
  for (const s of starts) {
    if (isPersonTab(s.tab)) continue;
    const key = baseProjectKey(s.tab);
    entries.push({
      id: `start:${s.id}`,
      state: "queued",
      projectKey: key,
      project: projectTitle({ name: key }),
      title: named(s.title),
      aiTool: s.aiTool,
      model: s.model,
      machine: s.machine,
      since: s.askedAt,
      line: s.line.replace(/\.$/, ""),
      tab: s.tab,
      href: sessionHref(s.channel, s.tab),
      outside: false,
    });
  }

  const of = (state: WorkState) => entries.filter((e) => e.state === state).sort(oldestFirst);
  return {
    machineOn: machines.some((m) => m.on),
    lastSeen:
      machines
        .flatMap((m) => (m.lastSeen ? [m.lastSeen] : []))
        .sort()
        .at(-1) ?? null,
    working: of("working"),
    waiting: of("waiting"),
    queued: of("queued"),
    silent: of("silent"),
    idle: of("idle"),
  };
}

/** "Loki: Redesign", or the project alone. */
export function workName(e: Pick<WorkEntry, "project" | "title">): string {
  return e.title ? `${e.project}: ${e.title}` : e.project;
}

/** "Claude Code, Loki Cloud"; empty when neither was reported. */
export function workWhere(e: Pick<WorkEntry, "aiTool" | "machine">): string {
  return [e.aiTool, e.machine].filter(Boolean).join(", ");
}

/** "Loki: Redesign on Claude Code, Loki Cloud, and 1 more", or null. */
export function workingWords(work: Pick<WorkNow, "working">): string | null {
  const first = work.working[0];
  if (!first) return null;
  const on = workWhere(first);
  const more = work.working.length > 1 ? `, and ${work.working.length - 1} more` : "";
  return `${workName(first)}${on ? ` on ${on}` : ""}${more}`;
}

/** "1 waits for you, 2 are queued", or null when nothing does. */
export function restWords(work: Pick<WorkNow, "waiting" | "queued" | "silent">): string | null {
  const say = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : null);
  const parts = [
    say(work.waiting.length, "waits for you", "wait for you"),
    say(work.queued.length, "is queued", "are queued"),
    say(work.silent.length, "went quiet", "went quiet"),
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}
