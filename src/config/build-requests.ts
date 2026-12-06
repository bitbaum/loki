import { APP_NAME } from "@/config/brand";

/**
 * A build a new account asked for on /change, waiting for a person.
 *
 * Previews are built by the fleet's own cloud builder, which only the
 * operator's account may use (lib/execution-access) — it is not a tenant
 * boundary. So a stranger's "Make it real" used to end in a 403. Now it files
 * a request; the operator reads it (with the before/after the visitor saw)
 * and approves or declines it on /approvals. An approved one is built as the
 * operator's client work, behind a code that opens that one preview only, and
 * the visitor follows it on /change/requests/<id>. Decided 2026-10-19.
 */
export const BUILD_REQUEST_STATUSES = [
  "waiting",
  "building",
  "ready",
  "failed",
  "declined",
] as const;
export type BuildRequestStatus = (typeof BUILD_REQUEST_STATUSES)[number];

/**
 * Who may follow whom — the one place. `building` is left only by a verdict:
 * `ready` (the work finished), `failed` (it did not, or never began), or back
 * to `waiting` when the build could not even be started. `ready`, `failed` and
 * `declined` are final: a visitor whose build failed files a new request, so
 * nothing is retried behind their back. Queries move a row only along these.
 */
export const BUILD_REQUEST_TRANSITIONS = {
  waiting: ["building", "declined"],
  building: ["ready", "failed", "waiting"],
  ready: [],
  failed: [],
  declined: [],
} as const satisfies Record<BuildRequestStatus, readonly BuildRequestStatus[]>;

export function canMoveBuildRequest(from: BuildRequestStatus, to: BuildRequestStatus): boolean {
  return (BUILD_REQUEST_TRANSITIONS[from] as readonly BuildRequestStatus[]).includes(to);
}

/** The statuses a request may be in for a move to `to` to be allowed. */
export function buildRequestSourcesOf(to: BuildRequestStatus): BuildRequestStatus[] {
  return BUILD_REQUEST_STATUSES.filter((from) => canMoveBuildRequest(from, to));
}

export const BUILD_REQUESTS = {
  /** The visitor's page for one request. */
  pagePath: (id: string) => `/change/requests/${id}`,
  /** Where the operator decides. */
  reviewPath: "/approvals#build-requests",
  /** Where the operator watches an approved build's agent work. */
  watchPath: (projectId: string) => `/projects/${projectId}/watch`,
  /** The project an approved build became. */
  projectPath: (projectId: string) => `/projects/${projectId}`,
  /** Where the operator sees who is on it (the requester is, as client). */
  peoplePath: (projectId: string) => `/projects/${projectId}#people`,
  /** A before/after picture as it arrives from the instant preview (data URL). */
  lookMaxChars: 400_000,
  summaryMax: 240,
  noteMax: 1000,
  /** Requests shown to the operator at once. */
  listLimit: 30,
  /**
   * An approved build whose agent run has not started this many minutes after
   * the approval is not going to: it becomes `failed`, with the reason. A run
   * that did start is never timed out here — the run reaper owns its
   * lifetime (STALE_RUN_MINUTES) and the request follows its verdict.
   */
  staleStartMinutes: 30,
} as const;

/** Why a build failed, in words the visitor and the operator both read. */
export const BUILD_REQUEST_FAILURES = {
  neverStarted: (minutes: number) =>
    `No agent started on it within ${minutes} minutes of the approval, so nothing was built.`,
  runEnded: (outcome: string | null) =>
    outcome === "user_abort"
      ? "The agent was stopped before it finished."
      : "The agent stopped before it finished the new version.",
} as const;

/**
 * What each state says — one place, read by the visitor's page, the
 * operator's /approvals row and the email. `mail.heading` names the site.
 * Nothing here promises a time: a build takes as long as the site needs and
 * may fail, and the copy says what is true now.
 */
export const BUILD_REQUEST_COPY = {
  waiting: {
    title: "A person reads it first",
    body: "Every new version is built on Loki’s own computers, so a person reads each request before one starts. You will get an email when it starts, and this page will show the progress.",
    operator: "Waiting for your decision.",
    mail: null,
  },
  building: {
    title: "Your new version is being built",
    body: "A person read your request and started it. Loki’s agents are building it now. This page changes when it is ready, or if it could not be finished, and you get an email either way. Your live site is not touched.",
    operator: "Approved. Loki’s agent is building it now.",
    mail: {
      subject: "Your new version is being built",
      heading: (site: string) => `Your new version of ${site} is being built`,
    },
  },
  ready: {
    title: "Your new version is ready",
    body: "Open it with the link and code below. Your live site is not touched.",
    // A preview served by the sites engine has no access code to hand out
    // (lib/build-requests/site-path.ts): the words must not promise one.
    bodyNoCode: "Open it with the link below. Your live site is not touched.",
    operator: "Ready. The preview is open to the person who asked.",
    mail: {
      subject: "Your new version is ready",
      heading: (site: string) => `Your new version of ${site} is ready`,
    },
  },
  failed: {
    title: "The build did not finish",
    body: "Loki’s agents could not finish this version, so there is nothing to open. Your live site is not touched. You can send the request again.",
    operator: "The build did not finish.",
    mail: {
      subject: "Your new version could not be finished",
      heading: (site: string) => `Your new version of ${site} could not be finished`,
    },
  },
  declined: {
    title: "This one was not started",
    body: "A person read your request and did not start a build this time.",
    operator: "Declined.",
    mail: {
      subject: `About your request on ${APP_NAME}`,
      heading: (site: string) => `About your request for ${site}`,
    },
  },
} as const satisfies Record<
  BuildRequestStatus,
  {
    title: string;
    body: string;
    /** The body for a preview that has no code, where that differs. */
    bodyNoCode?: string;
    operator: string;
    mail: { subject: string; heading: (site: string) => string } | null;
  }
>;

/**
 * The one sentence a request's page and its email say about the state, given
 * whether the preview has an access code. Only "ready" differs: the sites path
 * has no code, so it never says "link and code".
 */
export function buildRequestBody(status: BuildRequestStatus, hasCode: boolean): string {
  const copy: { body: string; bodyNoCode?: string } = BUILD_REQUEST_COPY[status];
  return !hasCode && copy.bodyNoCode ? copy.bodyNoCode : copy.body;
}

/** What the operator does next about one request — one of these, never two. */
export type BuildRequestNextAction =
  /** Approve or decline: the row's own pair of buttons, the one decision. */
  | { kind: "decide" }
  /** A page to open. `external` is the preview itself, in a new tab. */
  | { kind: "watch" | "open" | "project"; label: string; href: string; external: boolean };

/**
 * The one next step of a request on /approvals, from its status — the single
 * place that says so. A 15-day-old request that was long Ready, and one that
 * had failed, both still offered "Watch it build" (owner's QA, 2026-12-05):
 * the button was drawn for every approved request rather than for a build in
 * progress.
 *
 * - `waiting`: decide it.
 * - `building`: watch the agent work.
 * - `ready`: open what was built. Its project is the fallback when a request
 *   has no preview address.
 * - `failed`: final — the visitor files a new request and nothing is retried
 *   behind their back (BUILD_REQUEST_TRANSITIONS), so the step that exists is
 *   the project, where the stopped run and its reason are. A build that never
 *   got a project has none.
 * - `declined`: answered; nothing left to do.
 */
export function buildRequestNextAction(request: {
  status: BuildRequestStatus;
  projectId: string | null;
  previewUrl: string | null;
}): BuildRequestNextAction | null {
  const { status, projectId, previewUrl } = request;
  const project = projectId
    ? ({
        kind: "project",
        label: "Open the project",
        href: BUILD_REQUESTS.projectPath(projectId),
        external: false,
      } as const)
    : null;
  switch (status) {
    case "waiting":
      return { kind: "decide" };
    case "building":
      return projectId
        ? {
            kind: "watch",
            label: "Watch it build",
            href: BUILD_REQUESTS.watchPath(projectId),
            external: false,
          }
        : null;
    case "ready":
      return previewUrl
        ? { kind: "open", label: "Open it", href: previewUrl, external: true }
        : project;
    case "failed":
      return project;
    case "declined":
      return null;
  }
}
