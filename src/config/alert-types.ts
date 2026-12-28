/**
 * Every alert type the fleet can raise — SSOT.
 *
 * WHY THIS EXISTS
 * ---------------
 * An alert type outlives the code that raised it. Measured in production on
 * 2026-08-26: ten alerts were open and **four of them were zombies** —
 * `bill_due`, `stale_relationship`, `overdue_commitment` and `stalled_goal`
 * were raised between 2026-05-10 and 2026-06-23 by features that no longer
 * exist. Nothing could refresh them, nothing could auto-resolve them, and
 * `alerts` records no "last confirmed" timestamp, so from the table alone a
 * live alarm and a 108-day-old fossil look identical.
 *
 * That is not untidiness, it is the failure mode every alert exists to avoid.
 * Forty per cent of the surface was permanent noise, and the rational response
 * to a list that is mostly wrong is to stop reading it — at which point the
 * real alarms (a dead telemetry sensor, a runner twelve days behind) go unread
 * too. A channel degrades to the reliability of its worst entry.
 *
 * THE RULE
 * --------
 * A type in this registry must have a producer; a producer must use a type in
 * this registry. `scripts/test/alert-registry.ts` enforces both directions, so
 * retiring a feature turns CI red until its alert type is retired with it — and
 * `sweep-orphan-alerts` then clears the rows it left behind, rather than
 * relying on whoever deleted the feature to remember they existed.
 *
 * `producer` is the file that raises it, and it is checked: a path that no
 * longer contains the literal fails the build. That is the whole mechanism —
 * the registry cannot rot quietly because the test reads the code, not this
 * comment.
 */

export type AlertTypeSpec = {
  /** Human label for the type — what this alarm is about. */
  label: string;
  /** Repo-relative file that raises it. Asserted to exist AND contain the id. */
  producer: string;
  /**
   * Who acts on it. `system` alarms are the builder's (telemetry, runners,
   * repositories, model ids): /system lists them and /today links them in one
   * line. `operator` alerts are things the person decides, and /today lists
   * them. Today rendered all of them as equal cards — repo paths and
   * `npm run check:models` above "reach out to 6 people".
   */
  audience: "system" | "operator";
  /**
   * Does the person have to decide something? Only those are a line in the
   * Inbox and in its count. The rest happened, and are told in the bell under
   * "What happened": a fix that went live, a session that moved to another
   * tool, a summary of things that have lines of their own. "when-urgent": a
   * session that stopped is a decision until it was resumed by itself.
   */
  decision: boolean | "when-urgent";
  /**
   * Set when the alert is a notification ABOUT a source the front door already
   * lists (lib/needs-you composes approvals and feedback triage directly).
   * Listing both counted one thing twice: live 2026-10-02 Today said "22 things
   * need you" with "7 actions are waiting for your approval" beside the seven
   * approvals, and "36 feedback items need triage" beside "6 to triage".
   */
  restates?: "approvals" | "feedback" | "build-requests";
  /**
   * The alert's one button, as a verb naming where it goes ("Review",
   * "Fix in Projects"). Every row used to say "View" beside a bare tick, and
   * nothing on it said what tapping would do (owner, 2026-10-19: "not super
   * helpful"). Omitted, the button is named for its destination
   * (ALERT_DESTINATION_ACTIONS) — for a type whose link depends on the case.
   */
  action?: string;
  /**
   * How many days the alert is news (design reset rule 11). Past it, the bell
   * folds it under "Earlier" and stops counting it: a partner application
   * from 19 days ago is a record, not a nudge, and a red "9+" over records is
   * a count nobody can clear by acting. Omitted = ALERT_FRESH_DAYS. An URGENT
   * alert never folds while it is open — broken is broken however old.
   */
  freshForDays?: number;
};

/** Days an alert counts as news when its type says nothing (rule 11). */
export const ALERT_FRESH_DAYS = 7;

export const ALERT_TYPES = {
  notice: {
    label: "A bot asked for one tap",
    audience: "operator",
    decision: true,
    action: "Open",
    freshForDays: 2,
    producer: "src/lib/notify/deliver.ts",
  },
  system_event: {
    label: "Something Loki Cloud or a bot noticed (no action needed from you)",
    audience: "system",
    decision: false,
    action: "Open",
    freshForDays: 2,
    producer: "src/lib/notify/deliver.ts",
  },
  telemetry_stale: {
    label: "A telemetry path stopped recording",
    audience: "system",
    decision: false,
    action: "See what stopped",
    producer: "src/app/api/crons/check-telemetry/route.ts",
  },
  runner_version_stale: {
    label: "A machine is running a Loki Desktop we replaced",
    audience: "system",
    decision: false,
    producer: "src/app/api/crons/check-runner-version/route.ts",
  },
  project_repo_missing: {
    label: "A project points at a repository GitHub cannot find",
    audience: "system",
    decision: false,
    action: "Fix in Projects",
    producer: "src/app/api/crons/check-project-repos/route.ts",
  },
  model_rot: {
    label: "A pinned AI model id no longer exists upstream",
    audience: "system",
    decision: false,
    action: "See which",
    producer: "src/app/api/crons/check-model-ids/route.ts",
  },
  runner_stall: {
    label: "A queued command is not being executed",
    audience: "system",
    decision: false,
    action: "Open Inbox",
    freshForDays: 1,
    producer: "src/app/api/crons/check-runner-stall/route.ts",
  },
  prd_build_paused: {
    label: "A handed-over PRD is paused: nothing allowed can continue it",
    audience: "operator",
    decision: true,
    action: "Open the Inbox",
    freshForDays: 1,
    producer: "src/lib/prd-build/watch-run.ts",
  },
  pass_unclaimed: {
    label: "Someone paid for a plan and did not get it",
    audience: "operator",
    decision: true,
    action: "Open People",
    producer: "src/app/api/orangecat/entitlement/route.ts",
  },
  pending_approvals: {
    label: "Actions are waiting for the operator",
    audience: "operator",
    decision: false,
    restates: "approvals",
    action: "Review",
    producer: "src/app/api/crons/check-pending-approvals/route.ts",
  },
  plan_credit_owed: {
    label: "A paid plan is still owed its AI time",
    audience: "operator",
    decision: false,
    action: "Open Business",
    producer: "src/lib/alerts/plan-credit-owed.ts",
  },
  push_token_refused: {
    label: "GitHub refused the token coding sessions push with",
    audience: "system",
    decision: false,
    action: "Open Settings",
    freshForDays: 1,
    producer: "src/lib/alerts/push-token-refused.ts",
  },
  run_escalation: {
    label: "A project's escalation ladder reached the human rung",
    audience: "operator",
    decision: true,
    action: "Open Inbox",
    producer: "src/db/queries/run-escalations.ts",
  },
  goal_capped: {
    label: "A goal stopped after too many attempts",
    audience: "operator",
    decision: true,
    action: "Open Inbox",
    producer: "src/lib/orchestration/gate-and-close.ts",
  },
  new_feedback: {
    label: "New feedback needs triage",
    audience: "operator",
    decision: false,
    restates: "feedback",
    action: "Open Feedback",
    producer: "src/db/queries/report-alerts.ts",
  },
  feedback_no_channel: {
    label: "Reports from visitors or clients reached no channel (push, Telegram, email)",
    audience: "operator",
    decision: false,
    action: "Open Inbox",
    producer: "src/lib/notify/decision.ts",
  },
  studio_request: {
    label: "A studio request or builder application needs a person",
    audience: "operator",
    decision: true,
    action: "Review",
    producer: "src/lib/studio/notify.ts",
  },
  build_request: {
    label: "A new account asked for a build on /change",
    restates: "build-requests",
    audience: "operator",
    decision: false,
    action: "Review",
    producer: "src/lib/build-requests/notify.ts",
  },
  site_code_request: {
    label: "Someone at a private site asked for its code",
    audience: "operator",
    decision: true,
    action: "Send the code",
    producer: "src/lib/previews/notify-code-request.ts",
  },
  queued_build: {
    label: "A new account's build is waiting for Loki to start it",
    audience: "operator",
    decision: true,
    action: "Open the project",
    producer: "src/lib/kickoff/queued-for-loki.ts",
  },
  fix_live: {
    label: "A visitor's fix reached the live site",
    audience: "operator",
    decision: false,
    action: "See it",
    freshForDays: 3,
    producer: "src/lib/feedback/notify-shipped.ts",
  },
  fix_deploy_failed: {
    label: "A merged fix failed to deploy. The site still shows the old version.",
    audience: "operator",
    decision: true,
    action: "See what failed",
    producer: "src/lib/feedback/notify-shipped.ts",
  },
  feedback_needs_you: {
    label: "Feedback work stalled or needs Check live",
    audience: "operator",
    decision: true,
    action: "Open Feedback",
    producer: "src/lib/feedback/notify-needs-you.ts",
  },
  gateway_down: {
    label: "WhatsApp and the Telegram chat are not being read. The gateway is down.",
    audience: "system",
    decision: false,
    action: "See details",
    producer: "src/app/api/crons/check-gateway/route.ts",
  },
  telegram_inbox_stuck: {
    label: "Messages to the Telegram chat bot are not reaching Loki",
    audience: "system",
    decision: false,
    action: "See details",
    producer: "src/app/api/crons/check-gateway/route.ts",
  },
  orangecat_link_broken: {
    label: "OrangeCat rejected the account's token: publishing is paused",
    audience: "system",
    decision: false,
    action: "Reconnect",
    producer: "src/lib/integrations/orangecat-identity.ts",
  },
  session_ended_unexpectedly: {
    label: "A session stopped before it finished",
    audience: "operator",
    decision: "when-urgent",
    action: "Open the session",
    freshForDays: 1,
    producer: "src/lib/alerts/session-ended.ts",
  },
  guest_job_waiting: {
    label: "A guest's job on your computer waits for your yes",
    audience: "operator",
    decision: true,
    action: "Answer",
    producer: "src/lib/guest-work/tell.ts",
  },
  guest_job_finished: {
    label: "Your job on somebody's computer finished",
    audience: "operator",
    decision: false,
    action: "See the job",
    freshForDays: 2,
    producer: "src/lib/guest-work/tell.ts",
  },
  ai_tool_limit: {
    label: "An AI tool ran out of its limit, or will before it starts again",
    audience: "operator",
    decision: false,
    action: "See AI tools",
    producer: "src/lib/alerts/tool-limits.ts",
  },
  session_model_changed: {
    label: "Loki moved a session to a cheaper model so its limit lasts",
    audience: "operator",
    decision: false,
    action: "Open the session",
    freshForDays: 2,
    producer: "src/lib/budget-switch-run.ts",
  },
  session_needs_a_look: {
    label: "A working session went quiet, or is about to be stopped for memory",
    audience: "operator",
    decision: true,
    action: "Open the session",
    freshForDays: 1,
    producer: "src/lib/alerts/session-notices.ts",
  },
  session_handoff: {
    label: "Work whose AI tool ran out went on with another, or could not",
    audience: "operator",
    decision: false,
    action: "Open the session",
    freshForDays: 2,
    producer: "src/lib/handoff/run.ts",
  },
  compute_wanted: {
    label: "Someone wants more compute",
    audience: "operator",
    decision: true,
    action: "Answer",
    freshForDays: 14,
    producer: "src/lib/compute/market-notify.ts",
  },
  marketplace_ask: {
    label: "Someone asks to use your computer",
    audience: "operator",
    decision: true,
    action: "Answer",
    freshForDays: 14,
    producer: "src/lib/compute/market-notify.ts",
  },
  marketplace_pay: {
    label: "Someone said yes to your request, and it waits for your payment",
    audience: "operator",
    decision: true,
    action: "See what to pay",
    freshForDays: 14,
    producer: "src/lib/compute/market-notify.ts",
  },
  marketplace_news: {
    label: "What happened to a request on the marketplace",
    audience: "operator",
    decision: false,
    action: "Open More power",
    freshForDays: 7,
    producer: "src/lib/compute/market-notify.ts",
  },
  marketplace_report: {
    label: "Someone reported a listing",
    audience: "operator",
    decision: true,
    action: "Look at it",
    freshForDays: 30,
    producer: "src/lib/compute/market-notify.ts",
  },
  left_behind: {
    label: "Work on your projects nobody has touched for 14 days",
    audience: "operator",
    decision: true,
    action: "See the list",
    freshForDays: 30,
    producer: "src/app/api/crons/check-left-behind/route.ts",
  },
  decision_not_planned: {
    label: "Decisions that are in no plan yet",
    audience: "operator",
    decision: true,
    action: "Put them in the plan",
    freshForDays: 30,
    producer: "src/app/api/crons/check-decisions/route.ts",
  },
  built_outside_plan: {
    label: "Changes your products got that are in no plan",
    audience: "operator",
    decision: true,
    action: "Open the plan",
    freshForDays: 14,
    producer: "src/app/api/crons/check-decisions/route.ts",
  },
  waste_now: {
    label: "Work that runs for nothing right now, with one press that ends it",
    audience: "operator",
    decision: true,
    action: "Open the Inbox",
    freshForDays: 1,
    producer: "src/lib/waste/watch.ts",
  },
  waste_day: {
    label: "What a day of checks wasted, with one press that has the cause fixed",
    audience: "operator",
    decision: true,
    action: "Open the Inbox",
    freshForDays: 14,
    producer: "src/lib/waste/day-read.ts",
  },
} as const satisfies Record<string, AlertTypeSpec>;

export type AlertType = keyof typeof ALERT_TYPES;

export const ALERT_TYPE_IDS = Object.keys(ALERT_TYPES) as AlertType[];

/** An alert that only notifies about a source the front door already lists. */
export function alertRestatesListedSource(type: string): boolean {
  if (!isRegisteredAlertType(type)) return false;
  const spec: AlertTypeSpec = ALERT_TYPES[type];
  return spec.restates !== undefined;
}

/** The types that can be a line in the Inbox. */
export const DECISION_ALERT_TYPES: AlertType[] = ALERT_TYPE_IDS.filter(
  (type) => ALERT_TYPES[type].decision !== false,
);

/** True when this alert waits for the person to decide something. */
export function alertDecides(type: string, severity: string): boolean {
  if (!isRegisteredAlertType(type)) return false;
  const spec: AlertTypeSpec = ALERT_TYPES[type];
  return spec.decision === "when-urgent" ? severity === "urgent" : spec.decision;
}

/** Days an alert of this type is news — unregistered types get the default. */
export function alertFreshDays(type: string): number {
  if (!isRegisteredAlertType(type)) return ALERT_FRESH_DAYS;
  const spec: AlertTypeSpec = ALERT_TYPES[type];
  return spec.freshForDays ?? ALERT_FRESH_DAYS;
}

/** The alert types /system owns. Anything not registered is treated as operator. */
export function isSystemAlertType(type: string): boolean {
  return isRegisteredAlertType(type) && ALERT_TYPES[type].audience === "system";
}

export function isRegisteredAlertType(type: string): type is AlertType {
  return Object.prototype.hasOwnProperty.call(ALERT_TYPES, type);
}

/** A button named for where it goes, by the page's path. */
const ALERT_DESTINATION_ACTIONS: Record<string, string> = {
  "/inbox/approvals": "Review",
  "/inbox/reports": "Open Reports",
  // Alerts written before 22 Dec 2026 carry the old addresses, which redirect.
  "/approvals": "Review",
  "/feedback": "Open Reports",
  "/projects": "Open Projects",
  "/inbox": "Open Inbox",
  "/compute/health": "Open Health",
  "/compute/more": "Open More power",
  "/system": "Open Health",
  "/settings": "Open Settings",
  "/download": "Get the update",
};

/** The alert's one button. An unregistered (orphan) type still gets one. */
export function alertActionLabel(type: string, actionUrl: string | null): string {
  const own: string | undefined = isRegisteredAlertType(type)
    ? (ALERT_TYPES[type] as AlertTypeSpec).action
    : undefined;
  if (own) return own;
  const path = (actionUrl ?? "").split(/[?#]/)[0]!.replace(/\/$/, "");
  return ALERT_DESTINATION_ACTIONS[path] ?? "Open";
}
