/**
 * Reads the Inbox's list (lib/inbox/list is the rules) from the places that
 * already hold each kind of decision. Nothing is copied into a table of its
 * own: an item is decided where it lives, and it leaves this list when it
 * leaves that place. A read that fails leaves its group out and says so.
 */
import { getPendingActions } from "@/db/queries/actions";
import { listBuildRequests } from "@/db/queries/build-requests";
import { listAgentMessages } from "@/db/queries/agent-messages";
import { listInboxRuns } from "@/db/queries/inbox-runs";
import { listUserFeedback, listWaitingReports } from "@/db/queries/site-feedback";
import { isOperatorId } from "@/lib/auth/operator";
import { loadNeedsYouProjects } from "@/lib/needs-you-projects";
import { loadNeedsYouAlerts } from "@/lib/needs-you-server";
import { BUILD_REQUESTS } from "@/config/build-requests";
import { FEEDBACK_SOURCE, FEEDBACK_STATUS } from "@/lib/constants/statuses";
import { mayCleanMachine } from "@/lib/machines/cleanup-access";
import { isPrivateZoneLocked } from "@/lib/private-zone";
import { plainText } from "@/lib/plain-words";
import { projectTitle } from "@/lib/project-display";
import { baseProjectKey } from "@/lib/run-tab";
import { isTestFixtureText } from "@/lib/test-fixture";
import { loadSessionIndex } from "@/lib/session-index-load";
import { readStatus } from "@/lib/status/read";
import { workKey } from "./subject";
import {
  composeInboxList,
  failedRunItems,
  machineCareItems,
  settledWork,
  waitingSessionItems,
  type InboxGroupId,
  type InboxItem,
  type InboxList,
  type InboxRow,
} from "./list";

const DAY = 24 * 3_600_000;
const title = (name: string) => projectTitle({ name });
/** A line is short; the whole of it is in the panel. */
const LINE_MAX = 160;
/** Text an agent or Loki wrote, without paths and ids (lib/plain-words). What a
 *  visitor wrote, and what is being approved, is shown as it is. */
const plain = (text: string) => plainText(text) || text;
const short = (text: string) =>
  text.length > LINE_MAX ? `${text.slice(0, LINE_MAX - 1).trimEnd()}…` : text;
/**
 * Where one report is decided: the Feedback page, on its project, with that
 * report's sheet open. (There is no page per report; an address shaped like
 * one, which this list used at first, led nowhere.)
 */
const feedbackHref = (projectName: string, id: string) =>
  `/inbox/reports?project=${encodeURIComponent(projectName)}&focus=${encodeURIComponent(id)}`;

const projectHref = (key: string) => `/projects?project=${encodeURIComponent(baseProjectKey(key))}`;

export type UnreadSource = InboxGroupId | "sessions";

export type LoadedInbox = InboxList & {
  /** What could not be read just now, by its group; open sessions by themselves. */
  unread: UnreadSource[];
  /**
   * Items that are clearly somebody's test. Never counted and never among the
   * decisions; the list shows them only behind its "Test items" switch.
   */
  tests: InboxRow[];
};

export async function loadInbox(userId: string, now = Date.now()): Promise<LoadedInbox> {
  const unread: UnreadSource[] = [];
  const read = async <T>(group: UnreadSource, fn: () => Promise<T>, empty: T): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      console.error(`[inbox] ${group} could not be read:`, (e as Error).message);
      if (!unread.includes(group)) unread.push(group);
      return empty;
    }
  };

  const [locked, pending, reports, runs, feedback, requests] = await Promise.all([
    isPrivateZoneLocked(userId).catch(() => true),
    read("approvals", () => getPendingActions(userId), []),
    read("visitor-reports", () => listWaitingReports(userId, 60), []),
    read("failed-runs", () => listInboxRuns(userId, new Date(now - 30 * DAY)), []),
    read("suggested-fixes", () => listUserFeedback(userId, 200), []),
    read(
      "studio-requests",
      async () => (isOperatorId(userId) ? await listBuildRequests() : []),
      [],
    ),
  ]);

  const items: InboxItem[] = [];

  // Approvals. Behind the PIN only their number may be said.
  if (locked && pending.length > 0) {
    items.push({
      id: "approvals:locked",
      group: "approvals",
      who: "Loki",
      account: true,
      text: `${pending.length} ${pending.length === 1 ? "action waits" : "actions wait"} for your yes, behind your PIN.`,
      at: pending[0]!.createdAt.toISOString(),
      action: "Unlock",
      href: "/unlock",
    });
  } else {
    for (const action of pending) {
      items.push({
        id: `approval:${action.id}`,
        group: "approvals",
        who: "Loki",
        account: true,
        text: action.title,
        at: action.createdAt.toISOString(),
        action: "Review",
        href: "/inbox/approvals",
        ...(action.description ? { detail: action.description } : {}),
        ...(action.reasoning ? { reason: action.reasoning } : {}),
        actionId: action.id,
      });
    }
  }

  const sessions = await read("sessions", () => loadSessionIndex(userId, now), []);
  items.push(...waitingSessionItems(sessions, title, new Date(now).toISOString()));

  for (const report of reports) {
    items.push({
      id: `report:${report.id}`,
      group: "visitor-reports",
      who: title(report.projectName),
      text: short(report.text),
      ...(report.text.length > LINE_MAX ? { detail: report.text } : {}),
      at: report.createdAt,
      action: "Decide",
      href: feedbackHref(report.projectName, report.id),
      feedback: {
        id: report.id,
        hasPictures: report.hasPictures,
        page: report.page,
        projectId: report.projectId,
      },
    });
  }

  items.push(...failedRunItems(runs, title));

  // What a software agent filed with its own seat waits for a yes, like a
  // visitor's note. What Loki's own review files is built without asking and
  // so is not a decision.
  for (const row of feedback) {
    if (row.status !== FEEDBACK_STATUS.NEW || row.source !== FEEDBACK_SOURCE.AGENT) continue;
    items.push({
      id: `fix:${row.id}`,
      group: "suggested-fixes",
      who: title(row.projectName),
      text: short(plain(row.suggestion)),
      // The whole of it, as it was written, whenever the line is not that.
      ...(short(plain(row.suggestion)) !== row.suggestion ? { detail: row.suggestion } : {}),
      at: row.createdAt.toISOString(),
      action: "Approve fix",
      href: feedbackHref(row.projectName, row.id),
      feedback: {
        id: row.id,
        hasPictures: row.hasScreenshots,
        page: row.page,
        projectId: row.projectId,
      },
    });
  }

  for (const request of requests) {
    if (request.status !== "waiting") continue;
    items.push({
      id: `request:${request.id}`,
      group: "studio-requests",
      who: request.website,
      text: "A build request waits for your decision.",
      at: request.createdAt.toISOString(),
      action: "Decide",
      href: BUILD_REQUESTS.reviewPath,
      requestId: request.id,
    });
  }

  // Projects flagged or blocked, and the alerts meant for the person: the
  // other half of what the old front door counted. Read through the same rules
  // as Today (lib/needs-you-projects, lib/needs-you-server). A project's line
  // is dated by when it was flagged or its run ended, or by this reading when
  // nothing recorded that.
  const projectsNeedingYou = await read("projects", () => loadNeedsYouProjects(userId), []);
  for (const p of projectsNeedingYou) {
    items.push({
      id: `project:${p.id}`,
      group: "projects",
      who: p.name,
      text: p.reason ? plain(p.reason) : "Needs a look.",
      ...(p.fullReason && p.fullReason !== p.reason ? { detail: p.fullReason } : {}),
      at: p.since ?? new Date(now).toISOString(),
      action: "Open",
      href: p.href ?? "/projects",
      ...(p.blockedWork ? { about: [workKey(p.blockedWork)] } : {}),
      ...(p.urgent ? { urgent: true } : {}),
    });
  }
  const alerts = await read("alerts", () => loadNeedsYouAlerts(userId, locked, now), []);
  for (const a of alerts) {
    items.push({
      id: `alert:${a.id}`,
      group: "alerts",
      ...(a.projectKey
        ? { who: title(baseProjectKey(a.projectKey)) }
        : { who: "Loki", account: true as const }),
      text: plain(a.title),
      ...(a.description ? { detail: plain(a.description.split(/\n\s*\n/)[0]!.trim()) } : {}),
      at: a.at ?? new Date(now).toISOString(),
      action: a.press?.go ?? "Open",
      // One that only points back here opens its project, or what happened.
      href:
        a.href && a.href !== "/inbox"
          ? a.href
          : a.projectKey
            ? projectHref(a.projectKey)
            : "/activity",
      dismiss: { kind: "alert", id: a.id },
      ...(a.press ? { waste: { id: a.id, ...a.press } } : {}),
      ...(a.about?.length ? { about: a.about } : {}),
      ...(a.stall ? { stall: a.stall } : {}),
      ...(a.urgent ? { urgent: true } : {}),
    });
  }

  // An agent that could not go on and asked for the person, until it is read.
  // It can name anyone, so it waits for the PIN like an alert does.
  const messages = locked ? [] : await read("alerts", () => listAgentMessages(userId), []);
  for (const m of messages) {
    if (m.type !== "escalation" || m.read) continue;
    const sent = Date.parse(m.ts);
    items.push({
      id: `message:${m.id}`,
      group: "alerts",
      who: title(baseProjectKey(m.from)),
      text: short(plain(m.re || m.body)),
      ...(short(plain(m.re || m.body)) !== m.body ? { detail: m.body } : {}),
      at: new Date(Number.isFinite(sent) ? sent : now).toISOString(),
      action: "Read",
      href: projectHref(m.from),
      dismiss: { kind: "message", id: m.id },
    });
  }

  // A machine that crossed a limit, from the one status model.
  const status = await read("machines", () => readStatus(userId, new Date(now)), null);
  if (status) {
    const mayClean = (machine: "cloud" | "local") => mayCleanMachine(userId, machine);
    items.push(...machineCareItems(status.machines, status.readAt, mayClean));
  }

  // A test item is never a decision, whichever group it came in (R45): the one
  // rule for all of them, so a new group cannot forget it.
  const isTest = (i: InboxItem) => [i.text, i.who, i.detail].some(isTestFixtureText);
  const hidden = composeInboxList({ items: items.filter(isTest), now });
  return {
    ...composeInboxList({
      items: items.filter((i) => !isTest(i)),
      now,
      settled: settledWork(runs),
    }),
    unread,
    tests: [...hidden.recent.flatMap((g) => g.rows), ...hidden.older],
  };
}
