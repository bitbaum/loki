import { explainRunFailure } from "@/lib/feedback/failure-reason";
import type { RunFollowUp } from "@/lib/runs/follow-up";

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
  /** Something broken or exposed: the dot says so (a hole, a dead site). */
  urgent?: boolean;
};

/**
 * The Inbox's own count, in its own words: the number of lines in its list,
 * each one decision. The list's first line, the badge beside Inbox in the
 * navigation and the morning brief all say this number. It is not the phrase
 * the old front door owns (lib/needs-you, scripts/test/needs-you-one-owner):
 * that one also counts flagged projects and alerts, which have no line here.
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
 * its most pressing. Pure.
 */
export function machineCareItems(
  machines: ReadonlyArray<{
    channel: string;
    name: string | null;
    lastSeen: string | null;
    care: ReadonlyArray<{ level: "bad" | "warn"; text: string }>;
  }>,
  readAt: string,
): InboxItem[] {
  const items: InboxItem[] = [];
  for (const machine of machines) {
    const worst = machine.care.find((c) => c.level === "bad");
    if (!worst) continue;
    const name = machine.name ?? (machine.channel === "cloud" ? "Loki Cloud" : "Computer");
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
 * How long ago, in the fewest words: the time of day for today, "1 h" inside
 * the hour before that reads oddly as a clock time, then days.
 */
export function inboxAge(at: string, now: number, clock: (ms: number) => string): string {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return "";
  const ms = Math.max(0, now - t);
  if (ms < 60 * 60_000) return ms < 60_000 ? "now" : `${Math.round(ms / 60_000)} min`;
  if (ms < 6 * 3_600_000) return `${Math.round(ms / 3_600_000)} h`;
  if (ms < 24 * 3_600_000) return clock(t);
  return `${Math.floor(ms / (24 * 3_600_000))} d`;
}

export function composeInboxList(input: {
  items: readonly InboxItem[];
  now: number;
  clock: (ms: number) => string;
}): InboxList {
  const rows: InboxRow[] = input.items
    .filter((item) => Number.isFinite(Date.parse(item.at)))
    .map((item) => ({
      ...item,
      age: inboxAge(item.at, input.now, input.clock),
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

/**
 * Failed runs, one line per project and cause, newest failure first. A
 * project whose latest run succeeded has answered since: its earlier failures
 * are history, not a decision.
 */
export function failedRunItems(
  runs: ReadonlyArray<{
    id: string;
    projectKey: string;
    outcome: string | null;
    startedAt: Date;
    finishedAt: Date | null;
    error?: string | null;
    followUp?: RunFollowUp | null;
  }>,
  projectTitle: (key: string) => string,
): InboxItem[] {
  const byProject = new Map<string, typeof runs>();
  for (const run of [...runs].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())) {
    byProject.set(run.projectKey, [...(byProject.get(run.projectKey) ?? []), run]);
  }
  const items: InboxItem[] = [];
  for (const [key, mine] of byProject) {
    // Failures since the last success, per cause.
    const sinceSuccess: Array<(typeof mine)[number]> = [];
    for (const run of mine) {
      if (run.outcome === "success") break;
      sinceSuccess.push(run);
    }
    const causes: Array<{ outcomes: string[]; one: string; many: string; action: string }> = [
      {
        outcomes: ["timeout", "hang"],
        one: "run ran out of time",
        many: "runs ran out of time",
        action: "Retry",
      },
      {
        outcomes: ["error"],
        one: "run stopped partway",
        many: "runs stopped partway",
        action: "Continue",
      },
    ];
    for (const cause of causes) {
      const failed = sinceSuccess.filter((r) => r.outcome && cause.outcomes.includes(r.outcome));
      const latest = failed[0];
      // Gone again by itself, or already an approval: that line says it.
      if (!latest || (latest.followUp && latest.followUp.kind !== "stopped")) continue;
      items.push({
        id: `runs:${key}:${cause.outcomes[0]}`,
        group: "failed-runs",
        who: projectTitle(key),
        text: `${failed.length} ${failed.length === 1 ? cause.one : cause.many}. Retry or hand the job on.`,
        // Why the latest one failed, and what it needs when Loki could not go on.
        detail: [explainRunFailure(latest.error ?? latest.outcome), latest.followUp?.line]
          .filter(Boolean)
          .join(" "),
        reason: "The last automated run did not finish.",
        at: (latest.finishedAt ?? latest.startedAt).toISOString(),
        action: cause.action,
        href: `/terminal?tab=${encodeURIComponent(key)}`,
      });
    }
  }
  return items;
}
