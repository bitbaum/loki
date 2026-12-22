/**
 * Reads the Inbox's list (lib/inbox/list is the rules) from the places that
 * already hold each kind of decision. Nothing is copied into a table of its
 * own: an item is decided where it lives, and it leaves this list when it
 * leaves that place. A read that fails leaves its group out and says so.
 */
import { getPendingActions } from "@/db/queries/actions";
import { listBuildRequests } from "@/db/queries/build-requests";
import { listRecentRuns } from "@/db/queries/orchestration-runs";
import { listUserFeedback, listWaitingReports } from "@/db/queries/site-feedback";
import { isOperatorId } from "@/lib/auth/operator";
import { loadNeedsYouProjects } from "@/lib/needs-you-projects";
import { loadNeedsYouExtras } from "@/lib/needs-you-server";
import { FEEDBACK_SOURCE, FEEDBACK_STATUS } from "@/lib/constants/statuses";
import { isPrivateZoneLocked } from "@/lib/private-zone";
import { projectTitle } from "@/lib/project-display";
import { ownerClock } from "@/lib/status/model";
import { isTestFixtureText } from "@/lib/test-fixture";
import { loadSessionIndex } from "@/lib/session-index-load";
import { readStatus } from "@/lib/status/read";
import {
  composeInboxList,
  failedRunItems,
  machineCareItems,
  waitingSessionItems,
  type InboxGroupId,
  type InboxItem,
  type InboxList,
  type InboxRow,
} from "./list";

const DAY = 24 * 3_600_000;
const title = (name: string) => projectTitle({ name });
/**
 * Where one report is decided: the Feedback page, on its project, with that
 * report's sheet open. (There is no page per report; an address shaped like
 * one, which this list used at first, led nowhere.)
 */
const feedbackHref = (projectName: string, id: string) =>
  `/inbox/reports?project=${encodeURIComponent(projectName)}&focus=${encodeURIComponent(id)}`;

export type LoadedInbox = InboxList & {
  /** Groups whose source could not be read just now. */
  unread: InboxGroupId[];
  /**
   * Items that are clearly somebody's test. Never counted and never among the
   * decisions; the list shows them only behind its "Test items" switch.
   */
  tests: InboxRow[];
};

export async function loadInbox(userId: string, now = Date.now()): Promise<LoadedInbox> {
  const unread: InboxGroupId[] = [];
  const read = async <T>(group: InboxGroupId, fn: () => Promise<T>, empty: T): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      console.error(`[inbox] ${group} could not be read:`, (e as Error).message);
      unread.push(group);
      return empty;
    }
  };

  const [locked, pending, reports, runs, feedback, requests] = await Promise.all([
    isPrivateZoneLocked(userId).catch(() => true),
    read("approvals", () => getPendingActions(userId), []),
    read("visitor-reports", () => listWaitingReports(userId, 60), []),
    read("failed-runs", () => listRecentRuns(userId, { limit: 50, sinceMs: 30 * DAY }), []),
    read("suggested-fixes", () => listUserFeedback(userId, 200), []),
    read(
      "studio-requests",
      async () => (isOperatorId(userId) ? await listBuildRequests() : []),
      [],
    ),
  ]);

  const items: InboxItem[] = [];
  const tests: InboxItem[] = [];

  // Approvals. Behind the PIN only their number may be said.
  if (locked && pending.length > 0) {
    items.push({
      id: "approvals:locked",
      group: "approvals",
      who: "Loki",
      text: `${pending.length} ${pending.length === 1 ? "action waits" : "actions wait"} for your yes, behind your PIN.`,
      at: pending[0]!.createdAt.toISOString(),
      action: "Unlock",
      href: "/unlock",
    });
  } else {
    for (const action of pending) {
      const test = isTestFixtureText(action.title) || isTestFixtureText(action.description);
      (test ? tests : items).push({
        id: `approval:${action.id}`,
        group: "approvals",
        who: "Loki",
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

  const sessions = await read("approvals", () => loadSessionIndex(userId, now), []);
  items.push(...waitingSessionItems(sessions, title, new Date(now).toISOString()));

  for (const report of reports) {
    const test = isTestFixtureText(report.text) || isTestFixtureText(report.projectName);
    (test ? tests : items).push({
      id: `report:${report.id}`,
      group: "visitor-reports",
      who: title(report.projectName),
      text: report.text,
      at: report.createdAt,
      action: "Open",
      href: feedbackHref(report.projectName, report.id),
    });
  }

  items.push(...failedRunItems(runs, title));

  // What a software agent filed with its own seat waits for a yes, like a
  // visitor's note. What Loki's own review files is built without asking and
  // so is not a decision.
  for (const row of feedback) {
    if (row.status !== FEEDBACK_STATUS.NEW || row.source !== FEEDBACK_SOURCE.AGENT) continue;
    const test = isTestFixtureText(row.suggestion) || isTestFixtureText(row.projectName);
    (test ? tests : items).push({
      id: `fix:${row.id}`,
      group: "suggested-fixes",
      who: title(row.projectName),
      text: row.suggestion.length > 160 ? `${row.suggestion.slice(0, 160)}…` : row.suggestion,
      ...(row.suggestion.length > 160 ? { detail: row.suggestion } : {}),
      at: row.createdAt.toISOString(),
      action: "Approve fix",
      href: feedbackHref(row.projectName, row.id),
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
      href: "/inbox/studio",
    });
  }

  // Projects flagged or blocked, and the alerts meant for the person: the
  // other half of what the old front door counted. Read through the same rules
  // as Today (lib/needs-you-projects, lib/needs-you-server). A project is a
  // standing condition, so its line is dated by this reading.
  const projectsNeedingYou = await read("projects", () => loadNeedsYouProjects(userId), []);
  for (const p of projectsNeedingYou) {
    items.push({
      id: `project:${p.id}`,
      group: "projects",
      who: p.name,
      text: p.reason || "Needs a look.",
      ...(p.fullReason && p.fullReason !== p.reason ? { detail: p.fullReason } : {}),
      at: new Date(now).toISOString(),
      action: "Open",
      href: p.href ?? "/projects",
      ...(p.urgent ? { urgent: true } : {}),
    });
  }
  const extras = await read("alerts", () => loadNeedsYouExtras(userId), null);
  for (const a of extras?.alerts ?? []) {
    items.push({
      id: `alert:${a.id}`,
      group: "alerts",
      who: "Loki",
      text: a.title,
      ...(a.description ? { detail: a.description.split(/\n\s*\n/)[0]!.trim() } : {}),
      at: a.at ?? new Date(now).toISOString(),
      action: "Open",
      href: a.href ?? "/compute/health",
      ...(a.urgent ? { urgent: true } : {}),
    });
  }

  // A machine that crossed a limit, from the one status model.
  const status = await read("machines", () => readStatus(userId, new Date(now)), null);
  if (status) items.push(...machineCareItems(status.machines, status.readAt));

  const hidden = composeInboxList({ items: tests, now, clock: ownerClock });
  return {
    ...composeInboxList({ items, now, clock: ownerClock }),
    unread,
    tests: [...hidden.recent.flatMap((g) => g.rows), ...hidden.older],
  };
}
