/**
 * What an Inbox line is ABOUT. One failed job could be three lines (the failed
 * run, the project it blocked, the alert that said so), and the count said
 * three. Every line names its subject with these keys, and one subject is one
 * line (lib/inbox/list, oneLinePerSubject).
 *
 * Pure.
 */
import { baseProjectKey } from "@/lib/run-tab";

/** The work on a project: "Corner-Shop", "corner shop" and its extra lane
 *  "corner-shop~1a2b3c4d" are the same work. */
export const workKey = (project: string): string =>
  `work:${baseProjectKey(project)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")}`;

/** What stopped on a project: its failed runs, and the alert raised for them. */
export const failureKey = (project: string): string =>
  workKey(project).replace(/^work:/, "failed:");

/** One open session, by its tab. */
export const sessionKey = (tab: string): string => `session:${tab.trim().toLowerCase()}`;

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/**
 * Notices (lib/notify) carry the key of the thing they tell about. These keep a
 * line of their own in the Inbox, or an alert of their own, or only report
 * what happened: the notice about them is never a second line.
 */
const TOLD_ELSEWHERE = [
  "approval:",
  "approvals-waiting:",
  "autopilot-tonight:",
  // The session that asks is a line of its own.
  "prd-asks:",
  "build-request:",
  "escalation:",
  "feedback:",
  "fix:",
  "goal-capped:",
  "needs-you:",
  "run:",
  "site-code:",
  "studio:",
  // Something that happened, with nothing to decide.
  "autopilot-night:",
  "executed:",
  "signup:",
  "site-live:",
  "voice-pitch:",
] as const;

/** A notice that says again what another line or alert already says. */
export function noticeIsToldElsewhere(metadata: unknown): boolean {
  const key = text((metadata as { key?: unknown } | null)?.key);
  return key !== null && TOLD_ELSEWHERE.some((prefix) => key.startsWith(prefix));
}

/** What an alert is about, from what its producer recorded. Empty: only itself. */
export function alertSubjects(type: string, metadata: unknown): string[] {
  const meta = (metadata ?? {}) as Record<string, unknown>;
  const tab = text(meta.tab);
  if (type === "session_ended_unexpectedly" || type === "session_needs_a_look") {
    return tab ? [sessionKey(tab)] : [];
  }
  const project = text(meta.projectKey);
  if (type === "run_escalation" && project) return [failureKey(project)];
  return [];
}
