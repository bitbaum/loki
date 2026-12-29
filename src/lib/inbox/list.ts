import { timeAgo } from "@/lib/dates";
import { explainRunFailure } from "@/lib/feedback/failure-reason";
import type { StalledSession } from "@/lib/session-stall";
import type { RunFollowUp } from "@/lib/runs/follow-up";
import { bytesWords } from "@/lib/machines/cleanup-record";
import { forgottenWords, type Forgotten } from "@/lib/machines/forgotten";
import { baseProjectKey } from "@/lib/run-tab";
import { failureKey, sessionKey, workKey } from "./subject";

/**
 * The Inbox's list (redesign PRD 6.3, item R8): every decision that waits for
 * the person, one line each, from wherever it was filed. Groups in a fixed
 * order; what is from the last two weeks first, older things after, said to
 * be old, because an old item may already be fixed.
 *
 * Pure: it is given the items and the clock. The loader
 * (lib/inbox/list-load.ts) reads them from the places that already hold them.
 */
export type InboxGroupId =
  | "approvals"
  | "visitor-reports"
  | "failed-runs"
  | "suggested-fixes"
  | "studio-requests"
  | "projects"
  | "alerts"
  | "machines";

export type InboxItem = {
  /** Unique across groups ("report:<id>"). */
  id: string;
  group: InboxGroupId;
  /** Who or what it is about: a person, a project. */
  who: string;
  /** Loki itself speaks, about the account: not the project of that name. */
  account?: true;
  /** The decision, in one sentence. */
  text: string;
  /** When it was filed or happened, ISO. */
  at: string;
  /** The one thing to do, and where. */
  action: string;
  href: string;
  /**
   * The whole of it, when the line is a shortened form (a visitor's note, a
   * suggested fix, an action's description). The decision panel beside the
   * list (PRD 6.3) shows this; the line shows `text`.
   */
  detail?: string;
  /** Why Loki asks, in its own words, when it recorded a reason. */
  reason?: string;
  /** An approval's id: the panel can say yes or no to it right there. */
  actionId?: string;
  /** An open session that waits at its own question: answered in the panel. */
  session?: { tab: string; channel: string };
  /** A session that went quiet: Nudge and Cancel are in the panel. */
  stall?: StalledSession;
  /** Something broken or exposed: the dot says so (a hole, a dead site). */
  urgent?: boolean;
  /** A report or a suggested fix: approved or declined in the panel. */
  feedback?: {
    id: string;
    hasPictures: boolean;
    page: string | null;
    /** Its project, to make the report an item of the plan (R54). */
    projectId?: string;
  };
  /** Failed runs: started again or put away in the panel. */
  failed?: FailedWork;
  /** A build request: its words and pictures are read when the line opens. */
  requestId?: string;
  /** Something that can only be put away, and what it is recorded as. */
  dismiss?: { kind: "alert" | "message"; id: string };
  /** Work running for nothing: its alert, and the press that ends it (R951). */
  waste?: { id: string; go: string; going: string };
  /** A machine with a full disk that Loki can clean: the panel looks at what
   *  may go, shows the list with its size, and asks before anything goes (R0.6). */
  cleanup?: { machine: "cloud" | "local"; computer?: string; only?: "program" };
  /**
   * What the line is about (lib/inbox/subject). A line about something an
   * earlier kind of line already covers is not listed.
   */
  about?: string[];
  /** What else this line speaks for, beside its own subject. */
  covers?: string[];
};

/** The failed runs of one project, as its line's panel needs them. */
export type FailedWork = {
  runIds: string[];
  projectKey: string;
  /** What the latest one was asked to do. */
  intent: string;
};

/**
 * The Inbox's own count, in its own words: the number of lines in its list,
 * each one decision. The list's first line, the badge beside Inbox in the
 * navigation and the morning brief all say this number. It is not the phrase
 * the old front door owned (lib/needs-you, scripts/test/needs-you-one-owner).
 */
export function decisionsWait(n: number): string {
  return n === 1 ? "1 decision waits for you" : `${n} decisions wait for you`;
}

/** The order groups are listed in, and their names. */
export const INBOX_GROUPS: ReadonlyArray<{ id: InboxGroupId; label: string }> = [
  { id: "approvals", label: "Approvals" },
  { id: "visitor-reports", label: "Visitor reports" },
  { id: "failed-runs", label: "Failed runs" },
  { id: "suggested-fixes", label: "Suggested fixes" },
  { id: "studio-requests", label: "Studio requests" },
  // What used to count only on the old front door (Today): a project flagged
  // for a hole, a broken feature or a dead site, or whose agent is blocked,
  // and the alerts meant for the person. They are decisions like the others,
  // so they are lines here and the Inbox's one count includes them.
  { id: "projects", label: "Projects that need you" },
  { id: "alerts", label: "Alerts" },
  // A machine that crossed a limit (redesign PRD 7.3.1 point 4): the one
  // place besides the brief and its card where the owner hears it.
  { id: "machines", label: "Compute" },
];

/**
 * A machine's needs as Inbox lines: only what needs attention now (a limit
 * crossed), never what is merely worth knowing, and one line per machine,
 * its most pressing, and one for programs left running there (R958). Pure.
 */
export function machineCareItems(
  machines: ReadonlyArray<{
    channel: string;
    name: string | null;
    lastSeen: string | null;
    care: ReadonlyArray<{
      level: "bad" | "warn";
      text: string;
      action?: string | null;
      targetMachineId?: string | null;
      targetChannel?: "cloud" | "local";
      targetName?: string;
    }>;
    computer?: string;
    disk?: { totalBytes: number; freeBytes: number } | null;
    forgotten?: Forgotten;
  }>,
  readAt: string,
  /** Whether this person may clean that machine (lib/machines/cleanup-access). */
  mayClean: (machine: "cloud" | "local") => boolean = () => false,
): InboxItem[] {
  const items: InboxItem[] = [];
  for (const machine of machines) {
    const name = machine.name ?? (machine.channel === "cloud" ? "Loki Cloud" : "Computer");
    const channel = machine.channel === "cloud" ? "cloud" : "local";
    const computer = machine.computer ? { computer: machine.computer } : {};
    if (machine.forgotten && mayClean(channel)) {
      items.push({
        id: `forgotten:${machine.computer ?? machine.channel}`,
        group: "machines",
        who: name,
        text: forgottenWords(machine.forgotten, Date.parse(readAt)),
        reason: "A job that has ended left this running. You see each one before anything closes.",
        at: machine.forgotten.since,
        action: "Close",
        href: "/compute",
        cleanup: { machine: channel, ...computer, only: "program" },
      });
    }
    const worst =
      machine.care.find((c) => c.level === "bad") ??
      machine.care.find((c) => c.action === "offload");
    if (!worst) continue;
    if (worst.action === "offload" && worst.targetName) {
      const targetHref = worst.targetMachineId
        ? `/terminal?source=machine&machine=${encodeURIComponent(worst.targetMachineId)}`
        : worst.targetChannel === "cloud"
          ? "/terminal?source=cloud"
          : "/compute";
      items.push({
        id: `offload:${machine.computer ?? machine.channel}`,
        group: "machines",
        who: name,
        text: `${worst.text.replace(/[.\s]+$/, "")}.`,
        at: machine.lastSeen ?? readAt,
        action: `Use ${worst.targetName}`,
        href: targetHref,
      });
      continue;
    }
    if (worst.action === "clean" && machine.disk && mayClean(channel)) {
      const { freeBytes, totalBytes } = machine.disk;
      items.push({
        id: `machine:${machine.channel}`,
        group: "machines",
        who: name,
        text: `The disk is nearly full: ${bytesWords(freeBytes)} free of ${bytesWords(totalBytes)}. When it is full, the work on it stops.`,
        reason:
          "Loki can take away copies from finished sessions whose work is saved on GitHub, and build files it can make again. You see the list and its size first.",
        at: machine.lastSeen ?? readAt,
        action: "Free up space",
        href: "/compute",
        cleanup: { machine: channel, ...computer },
      });
      continue;
    }
    items.push({
      id: `machine:${machine.channel}`,
      group: "machines",
      who: name,
      text: `${worst.text.replace(/[.\s]+$/, "")}.`,
      // The reading's own time: when the machine last reported it.
      at: machine.lastSeen ?? readAt,
      action: "Open",
      href: "/compute",
    });
  }
  return items;
}

const SESSION_ASKS: Record<string, string> = {
  permission: "asks for your permission to go on.",
  question: "asks you a question.",
  dialog: "shows a choice it cannot go past alone.",
  sign_in: "waits for a sign-in.",
  limit: "has run out of its limit, and the work has stopped.",
};
/** Asked with choices on the screen, so a tap can answer it. */
const ANSWERABLE = new Set(["permission", "question", "dialog"]);

/**
 * Open sessions stopped at a question on their own screen (R56): they wait for
 * the person like any approval, and leave when it is answered anywhere. What
 * the screen says stays on the machine, so the line names the tool, the kind
 * of question and the session, and opens it to be answered. Pure.
 */
export function waitingSessionItems(
  sessions: ReadonlyArray<{
    id: string;
    projectKey: string;
    title: string | null;
    providerName?: string | null;
    state: string;
    waitingReason: string | null;
    tab?: string | null;
    machine?: string;
    lastOutputAt: string | null;
    openUrl: string | null;
  }>,
  title: (name: string) => string,
  readAt: string,
): InboxItem[] {
  return sessions.flatMap((s): InboxItem[] => {
    const asks = s.waitingReason ? SESSION_ASKS[s.waitingReason] : undefined;
    if (s.state !== "waiting" || !asks || !s.openUrl) return [];
    return [
      {
        id: `session:${s.id}`,
        group: "approvals",
        who: s.projectKey ? title(s.projectKey) : "Terminal",
        text: `${s.providerName ?? "The AI tool"} ${asks}`,
        about: [sessionKey(s.tab ?? s.id)],
        ...(s.projectKey ? { covers: [workKey(s.projectKey)] } : {}),
        ...(s.title ? { detail: `Session: ${s.title}` } : {}),
        // Its screen last changed when it asked.
        at: s.lastOutputAt ?? readAt,
        action: "Answer",
        ...(s.tab && s.machine && ANSWERABLE.has(s.waitingReason!)
          ? { session: { tab: s.tab, channel: s.machine } }
          : {}),
        // A path, like every other line: the session's own address is absolute.
        href: s.openUrl.replace(/^https?:\/\/[^/]+/, ""),
      },
    ];
  });
}

/** Older than this, an item is listed apart: it may already be fixed. */
export const INBOX_RECENT_MS = 14 * 24 * 3_600_000;

export type InboxRow = InboxItem & { age: string; old: boolean };

export type InboxList = {
  /** "12 decisions wait for you: 7 from the last 2 weeks, 5 older." */
  headline: string;
  total: number;
  recent: Array<{ id: InboxGroupId; label: string; rows: InboxRow[] }>;
  recentCount: number;
  older: InboxRow[];
};

/**
 * How long ago, in the words the bell and every other list use (R45). It used
 * to be the time of day for some rows and hours for others: "2 h" beside
 * "00:54" in one list.
 */
export function inboxAge(at: string, now: number): string {
  const t = Date.parse(at);
  return Number.isFinite(t) ? timeAgo(t, now) : "";
}

/**
 * One line per subject. The kinds are read in the list's own order, so the line
 * that can be decided on the spot stays (an approval, a session's question, a
 * failed run) and the ones that only point at it go (the blocked project, the
 * alert about it). `settled` are subjects already answered: nothing that points
 * at one is listed. Pure.
 */
export function oneLinePerSubject(
  items: readonly InboxItem[],
  settled: Iterable<string> = [],
): InboxItem[] {
  const rank = new Map(INBOX_GROUPS.map((g, i) => [g.id, i]));
  const inOrder = [...items].sort((a, b) => rank.get(a.group)! - rank.get(b.group)!);
  const claimed = new Set<string>(settled);
  const kept = new Set<InboxItem>();
  for (const item of inOrder) {
    if (item.about?.some((key) => claimed.has(key))) continue;
    kept.add(item);
    for (const key of [...(item.about ?? []), ...(item.covers ?? [])]) claimed.add(key);
  }
  return items.filter((item) => kept.has(item));
}

export function composeInboxList(input: {
  items: readonly InboxItem[];
  now: number;
  /** Subjects already answered (settledWork). */
  settled?: Iterable<string>;
}): InboxList {
  const dated = input.items.filter((item) => Number.isFinite(Date.parse(item.at)));
  const rows: InboxRow[] = oneLinePerSubject(dated, input.settled)
    .map((item) => ({
      ...item,
      age: inboxAge(item.at, input.now),
      old: input.now - Date.parse(item.at) > INBOX_RECENT_MS,
    }))
    // Newest first inside a group.
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const fresh = rows.filter((r) => !r.old);
  const older = rows.filter((r) => r.old);
  const recent = INBOX_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    rows: fresh.filter((r) => r.group === g.id),
  })).filter((g) => g.rows.length > 0);

  const total = rows.length;
  const headline =
    total === 0
      ? "Nothing needs you."
      : older.length === 0
        ? `${decisionsWait(total)}. Each line is one.`
        : fresh.length === 0
          ? `${decisionsWait(total)}, all older than 2 weeks. Each line is one.`
          : `${decisionsWait(total)}: ${fresh.length} from the last 2 weeks, ${older.length} older. Each line is one.`;
  return { headline, total, recent, recentCount: fresh.length, older };
}

const RAN_OUT = new Set(["timeout", "hang"]);

/** A run as the Inbox judges it. */
export type JudgedRun = {
  id: string;
  projectKey: string;
  intent: string;
  outcome: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  error?: string | null;
  followUp?: RunFollowUp | null;
  /** The person put this failure away. */
  dismissed?: boolean;
};

const isFailure = (run: JudgedRun) => run.outcome === "error" || RAN_OUT.has(run.outcome ?? "");
/** Gone again by itself, or already an approval: that line says it. */
const isFollowedUp = (run: JudgedRun) => Boolean(run.followUp && run.followUp.kind !== "stopped");

/** Runs by lane, newest first. Each lane answers for itself: a success beside
 *  it does not undo a failure. */
function byLane(runs: readonly JudgedRun[]): Map<string, JudgedRun[]> {
  const lanes = new Map<string, JudgedRun[]>();
  for (const run of [...runs].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())) {
    lanes.set(run.projectKey, [...(lanes.get(run.projectKey) ?? []), run]);
  }
  return lanes;
}

/**
 * Failures already answered: put away by the person, or being continued. The
 * blocked project and the alert about the same failure must not come back as
 * lines of their own the moment its line was put away. Pure.
 */
export function settledWork(runs: readonly JudgedRun[]): string[] {
  const settled: string[] = [];
  for (const [lane, mine] of byLane(runs)) {
    const latest = mine.find((run) => run.outcome === "success" || isFailure(run));
    if (!latest || latest.outcome === "success") continue;
    if (latest.dismissed || isFollowedUp(latest)) settled.push(workKey(lane), failureKey(lane));
  }
  return settled;
}

/**
 * Failed runs, one line per project, whatever each one stopped at: the project
 * is what gets decided. A project whose latest run succeeded has answered
 * since: its earlier failures are history, and so is one the person put away.
 */
export function failedRunItems(
  runs: readonly JudgedRun[],
  projectTitle: (key: string) => string,
): InboxItem[] {
  const byProject = new Map<string, JudgedRun[]>();
  for (const [lane, mine] of byLane(runs)) {
    // Failures since the last success or since the person put them away.
    const failed: JudgedRun[] = [];
    for (const run of mine) {
      if (run.outcome === "success" || run.dismissed) break;
      if (isFailure(run)) failed.push(run);
    }
    if (failed.length === 0 || isFollowedUp(failed[0]!)) continue;
    const project = baseProjectKey(lane);
    byProject.set(project, [...(byProject.get(project) ?? []), ...failed]);
  }
  const items: InboxItem[] = [];
  for (const [key, all] of byProject) {
    const failed = [...all].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    const latest = failed[0]!;
    const ranOut = failed.filter((r) => RAN_OUT.has(r.outcome ?? "")).length;
    const stopped = failed.length - ranOut;
    const said = [
      ranOut > 0 ? `${ranOut} ${ranOut === 1 ? "run" : "runs"} ran out of time` : null,
      stopped > 0 ? `${stopped} ${stopped === 1 ? "run" : "runs"} stopped partway` : null,
    ].filter(Boolean);
    items.push({
      id: `runs:${key}`,
      group: "failed-runs",
      who: projectTitle(key),
      text: `${said.join(", ")}. Run it again or put it away.`,
      // Why the latest one failed, and what it needs when Loki could not go on.
      detail: [explainRunFailure(latest.error ?? latest.outcome), latest.followUp?.line]
        .filter(Boolean)
        .join(" "),
      at: (latest.finishedAt ?? latest.startedAt).toISOString(),
      action: "Decide",
      href: `/terminal?tab=${encodeURIComponent(latest.projectKey)}`,
      failed: {
        runIds: failed.map((r) => r.id),
        projectKey: latest.projectKey,
        intent: latest.intent,
      },
      // The same session's own question comes first: answering it goes on.
      about: [sessionKey(latest.projectKey)],
      covers: [
        workKey(key),
        failureKey(key),
        ...new Set(failed.map((r) => sessionKey(r.projectKey))),
      ],
    });
  }
  return items;
}
