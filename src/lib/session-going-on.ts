/**
 * "What's going on?", in full (R68): what a person who comes back to a session
 * wants to know, from recorded facts only. No model is asked, so it costs
 * nothing, is there when every AI tool is out of its limit, and says the same
 * as the one-line summary (lib/session-now), which it starts from.
 *
 * Pure: session-going-on-load gathers the facts, the component draws them.
 */
import { orderQueue, nextInQueue, type QueueEntry } from "@/lib/prd/queue";
import type { PrdPageData } from "@/lib/prd/page-data";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { LAUNCH_PERMISSION_CHOICES } from "@/lib/permission-level";
import { memoryGauge } from "@/lib/session-memory";
import { spokenSessionName } from "@/lib/session-list-display";
import { modelLabel } from "@/lib/claude-transcript";

/** One statement, with where it can be checked. */
export type GoingOnLine = { text: string; href?: string; at?: string };

export type GoingOn = {
  /** "Loki · Fix the reconnect loop". */
  name: string;
  /** Since when "while you were away" counts, ISO. */
  since: string;
  /** The person's last visit is known; otherwise `since` is a day ago. */
  sinceVisit: boolean;
  away: GoingOnLine[];
  /** More happened than is listed. */
  awayMore: number;
  /** The plan item it works on; null when it was started for none. */
  fits: GoingOnLine | null;
  /** Why that item now. */
  why: string | null;
  next: GoingOnLine[];
  needs: GoingOnLine[];
  health: Array<{ label: string; value: string; note?: string }>;
  /** What could not be read just now, in words. */
  unread: string[];
  /** ISO. */
  readAt: string;
};

export type GoingOnRun = {
  id: string;
  title: string | null;
  finishedAt: string | null;
  outcome: string | null;
  /** Where its work can be seen on GitHub. */
  work: { text: string; url: string } | null;
};

export const GOING_ON_LINES = 6;
const DAY_MS = 24 * 3_600_000;
const SINCE_MAX_MS = 7 * DAY_MS;

/** From the time the browser remembers to the one that is used. */
export function goingOnSince(asked: number | null, now: number): { at: number; visit: boolean } {
  return asked !== null && Number.isFinite(asked) && asked > 0 && asked < now
    ? { at: Math.max(asked, now - SINCE_MAX_MS), visit: true }
    : { at: now - DAY_MS, visit: false };
}

const OUTCOME: Record<string, string> = {
  success: "finished",
  partial: "finished in part",
  error: "failed",
  hang: "stopped answering",
  user_abort: "was stopped by you",
  timeout: "ran out of time",
  unconfirmed: "was never confirmed to start",
};

const short = (text: string, max = 140) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

function awayLines(runs: readonly GoingOnRun[], since: number, project: string) {
  const done = runs
    .filter((r) => r.finishedAt && Date.parse(r.finishedAt) >= since)
    .sort((a, b) => b.finishedAt!.localeCompare(a.finishedAt!));
  return {
    lines: done.slice(0, GOING_ON_LINES).map((r): GoingOnLine => {
      const said = OUTCOME[r.outcome ?? ""] ?? "ended";
      const what = short(r.title ?? "A piece of work", 90);
      return {
        text: `${what}: ${said}.${r.work ? ` ${r.work.text}.` : ""}`,
        href: r.work?.url ?? `/activity?window=week&project=${encodeURIComponent(project)}`,
        at: r.finishedAt!,
      };
    }),
    more: Math.max(0, done.length - GOING_ON_LINES),
  };
}

type Plan = Pick<PrdPageData, "slug" | "title" | "phases" | "queue" | "own">;

function planPart(plan: Plan, projectId: string, itemId: string | null) {
  const href = `/projects/${projectId}?prd=${encodeURIComponent(plan.slug)}#prd`;
  const items = plan.phases.flatMap((p) => p.items);
  const item = itemId ? items.find((i) => i.id === itemId) : undefined;
  const phase = item && plan.phases.find((p) => p.items.includes(item));
  const proven = items.filter((i) => i.status === "verified" || i.status === "live").length;
  // An item at work has left the queue: where it stood is worked out again by
  // the same rules.
  const reason = item
    ? orderQueue(
        items.map((i) => (i === item ? { ...i, status: "not-started" as const } : i)),
      ).find((q) => q.id === item.id)?.reason
    : undefined;
  const pinned = plan.queue.find((q) => q.id === itemId)?.choice?.kind === "pin";
  const after: QueueEntry[] = plan.queue.filter((q) => q.id !== itemId);
  const first = nextInQueue(after);
  return {
    fits: item
      ? {
          text: `${item.id} ${short(item.title, 110)}. ${phase ? `${phase.label}. ` : ""}${proven} of ${items.length} items of ${plan.title ? short(plan.title, 60) : "the plan"} are proven.`,
          href,
        }
      : null,
    why: item ? (pinned ? "You pinned it." : reason ? `${reason}.` : null) : null,
    next: first ? [{ text: `${first.id} ${short(first.title, 110)}. ${first.reason}.`, href }] : [],
  };
}

export function buildGoingOn(input: {
  session: SessionIndexRow;
  /** Every session of the account, for what else is at work. */
  sessions: readonly SessionIndexRow[];
  projectTitle: (key: string) => string;
  machineName: string;
  runs: readonly GoingOnRun[];
  plan: { data: Plan; projectId: string } | null;
  /** The session's own word on what comes next, when there is no plan. */
  ownNext: string | null;
  needs: readonly GoingOnLine[];
  unread: readonly string[];
  since: { at: number; visit: boolean };
  now: number;
}): GoingOn {
  const { session: s, now } = input;
  const away = awayLines(input.runs, input.since.at, s.projectKey);
  const plan = input.plan
    ? planPart(input.plan.data, input.plan.projectId, s.prdItem ?? null)
    : { fits: null, why: null, next: [] };
  const elsewhere = [
    ...new Set(
      input.sessions
        .filter((o) => o.state === "working" && o.id !== s.id && o.projectKey !== s.projectKey)
        .map((o) => input.projectTitle(o.projectKey)),
    ),
  ];
  const next: GoingOnLine[] = plan.next.length
    ? plan.next
    : input.ownNext
      ? [{ text: `The session says: ${short(input.ownNext, 200)}` }]
      : [];
  if (elsewhere.length > 0)
    next.push({
      text: `Also at work now: ${elsewhere.slice(0, 4).join(", ")}${elsewhere.length > 4 ? ` and ${elsewhere.length - 4} more` : ""}.`,
      href: "/terminal",
    });

  const gauge = memoryGauge(s.memory);
  const access = s.permission ? LAUNCH_PERMISSION_CHOICES[s.permission] : null;
  const inFolder = s.folder
    ? input.sessions.filter(
        (o) => o.liveness === "live_pty" && o.machine === s.machine && o.folder === s.folder,
      ).length
    : 0;
  const quiet = s.activity?.stalled && s.activity.lastActivityAt;
  const health: GoingOn["health"] = [
    ...(quiet
      ? [{ label: "Stalled", value: `Quiet for ${Math.floor((now - quiet) / 60_000)} minutes` }]
      : []),
    ...(s.unreachableSince
      ? [{ label: "Connection", value: `${input.machineName} does not answer` }]
      : []),
    {
      label: "AI tool",
      value: [s.providerName, s.model && modelLabel(s.model), s.effort].filter(Boolean).join(" · "),
    },
    { label: "Limit", value: s.budget?.line ?? "" },
    { label: "Memory", value: gauge?.words ?? "", ...(gauge?.note ? { note: gauge.note } : {}) },
    { label: "Computer", value: input.machineName },
    { label: "Access", value: access?.label ?? "", ...(access ? { note: access.means } : {}) },
    ...(inFolder > 1
      ? [
          {
            label: "Folder",
            value: `${inFolder} sessions work in the same folder`,
            note: "They can overwrite each other's files. A session started from Loki gets a folder of its own; end the ones that are done.",
          },
        ]
      : []),
  ].filter((h) => h.value);

  return {
    name: spokenSessionName(s.projectKey, s.title),
    since: new Date(input.since.at).toISOString(),
    sinceVisit: input.since.visit,
    away: away.lines,
    awayMore: away.more,
    fits: plan.fits,
    why: plan.why,
    next,
    needs: [...input.needs],
    health,
    unread: [...input.unread],
    readAt: new Date(now).toISOString(),
  };
}
