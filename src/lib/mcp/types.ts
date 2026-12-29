/**
 * The shapes the MCP server passes between its layers.
 *
 * Kept type-only so the dispatcher and the tools can be loaded — and tested —
 * without a database: the real services (lib/mcp/services.ts) are the only
 * module here that touches @/db, and only the route imports them.
 */
import type { PlanChange } from "@/lib/prd/change-plan";
import type { PrdLoadResult } from "@/lib/prd/load";
import type { PrdPageData } from "@/lib/prd/page-data";
import type { McpScope } from "@/config/mcp";
import type { AskLokiResult } from "@/lib/loki-core";
import type { InjectResult } from "@/lib/inject-core";
import type { DecideActionOutcome } from "@/lib/actions/decide-action";
import type { EnqueueReport } from "@/lib/actions/enqueue-report";
import type { AdapterId } from "@/lib/orchestration/contract";
import type { SessionHandoffEntry } from "@/lib/session-handoff-log";
import type { WorkEntry, WorkNote } from "@/lib/work-handoff";
import type { Checkpoint } from "@/lib/handoff-checkpoint";
import type { ContactField, SiteContact } from "@/lib/sites/contact";
import type { FleetDeviceSummary } from "@/lib/machines/fleet-snapshot";
import type { ContinueInCloudResult } from "@/lib/continue-in-cloud-run";

/** Who is calling, and what they were granted. */
export type McpCaller = {
  /**
   * The Loki user the credential resolves to. Null when an OrangeCat token is
   * valid but there is no Loki account and none may be made (sign-ups are
   * closed) — the caller may still initialize and list tools, and every tool
   * answers with the way forward.
   */
  userId: string | null;
  scopes: ReadonlySet<McpScope>;
  via: "agent-token" | "orangecat";
  /** The OAuth client that holds the token (OrangeCat tokens only). */
  clientId?: string | null;
};

export type PendingApproval = {
  id: string;
  type: string;
  title: string;
  description: string | null;
  reasoning: string | null;
  createdAt: Date | string | null;
  expiresAt: Date | string | null;
};

export type ProjectSummary = {
  name: string;
  description: string | null;
  liveUrl: string | null;
  /** "local" = the owner's machine via Loki Desktop; null = the cloud builder. */
  builderPref: string | null;
  lastDispatchAt: string | null;
};

/** Agent sessions open on one of the owner's builders. */
export type SessionsOnBuilder = {
  channel: "cloud" | "local";
  /** When the builder last reported, ISO. Old means it may be offline. */
  reportedAt: string | null;
  tabs: string[];
};

export type SessionRead =
  | { status: "done"; content: string }
  /** No builder answered within the wait. */
  | { status: "pending" }
  | { status: "error"; error: string };

export type BookRequest = {
  title: string;
  start: string;
  end?: string;
  location?: string;
};

/** A website Loki wrote for the owner, as an agent needs to talk about it. */
export type SiteView = {
  id: string;
  name: string;
  /** Private link to the latest version: opens for whoever has it. */
  previewUrl: string;
  /** Where the published version is. Answers only when `online`. */
  publicUrl: string;
  online: boolean;
  /** The preview is newer than what the public sees. */
  unpublishedChanges: boolean;
  build: {
    status: "running" | "done" | "failed";
    steps: Array<{ label: string; state: string }>;
    error: string | null;
  } | null;
  /** Its first build stopped and can be started again from the same words. */
  canRetry: boolean;
  /** Null: no limit. */
  changesLeft: number | null;
  /** What a visitor cannot find on it (phone, email, address, hours). Empty while it is written. */
  missingContact: ContactField[];
};

/** Everything on record for whoever picks a project up next. */
export type HandoffRead = {
  project: string;
  /** What sessions left, newest first. */
  handoffs: SessionHandoffEntry[];
  /** What agents and the owner wrote for each other, newest first. */
  notes: WorkEntry[];
  /** The newest docs/handoffs file the repository's AGENTS.md links to. */
  checkpoint: Checkpoint | null;
};

export type HandoffNote = Pick<WorkNote, "project" | "item" | "kind" | "text" | "model"> & {
  /** Who is writing, in its own words. A label, never an identity. */
  agent?: string;
  target?: string;
};

export type HandoffWritten =
  | { ok: true; id: string; project: string; again: boolean }
  | { ok: false; reason: "no-project" | "refused" };

/** A project's plan as its page in Loki shows it. */
export type PlanRead = {
  project: string;
  state: PrdLoadResult["state"];
  /** The names of all its plans. */
  plans: string[];
  /** Null: there is no plan yet, or it could not be read (`state`). */
  data: PrdPageData | null;
  /** What the owner decided and no plan holds yet. */
  decisions: Array<{ id: string; title: string; by: string; at: string }>;
};

export type PlanChangeAsked = {
  project: string;
  plan?: string;
  change: PlanChange;
  /** The open decision this puts into the plan. */
  decision?: string;
};

export type PlanWritten =
  | { ok: true; project: string; plan: string; item: string; said: string }
  | { ok: false; reason: "no-project" }
  | { ok: false; reason: "refused"; why: string };

export type SiteOutcome = { ok: true; siteId: string } | { ok: false; error: string };

/**
 * Everything a tool may do to Loki — each one a call into the SAME function
 * the HTTP route for that action calls, never a re-implementation and never a
 * request to Loki's own API.
 */
export type McpServices = {
  ask(
    userId: string,
    message: string,
    opts: { sessionKey: string; readOnly: boolean },
  ): Promise<AskLokiResult>;
  pendingApprovals(userId: string): Promise<PendingApproval[]>;
  decide(
    userId: string,
    actionId: string,
    decision: "approve" | "reject",
    extra: { reason?: string; meta: Record<string, unknown> },
  ): Promise<DecideActionOutcome>;
  dispatch(
    userId: string,
    project: string,
    task: string,
    opts?: {
      session?: "shared" | "fresh";
      builderChannel?: "cloud" | "local";
      adapter?: AdapterId;
      model?: string;
    },
  ): Promise<InjectResult>;
  book(userId: string, request: BookRequest): Promise<EnqueueReport>;
  projects(userId: string): Promise<ProjectSummary[]>;
  /** Open agent sessions per builder, as the runners last reported them. */
  sessions(userId: string): Promise<SessionsOnBuilder[]>;
  /** One capture of a session's terminal output, raw, from a builder. */
  readSession(userId: string, tab: string, channel?: "cloud" | "local"): Promise<SessionRead>;
  /** Null: the caller has no project of that name. */
  readHandoffs(userId: string, project: string, item?: string): Promise<HandoffRead | null>;
  writeHandoff(userId: string, note: HandoffNote): Promise<HandoffWritten>;
  /** Null: the caller has no project of that name. */
  readPlan(
    userId: string,
    project: string,
    want: { plan?: string; item?: string },
  ): Promise<PlanRead | null>;
  writePlan(userId: string, asked: PlanChangeAsked): Promise<PlanWritten>;
  /** The websites Loki wrote for this account, newest first. */
  sites(userId: string): Promise<SiteView[]>;
  /** One of them, after waiting a little for a running build. Null: not theirs. */
  watchSite(userId: string, siteId: string): Promise<SiteView | null>;
  startSite(userId: string, input: { name: string; words: string }): Promise<SiteOutcome>;
  /** Write a stopped site again, from the words it was asked for with. */
  retrySite(userId: string, siteId: string): Promise<SiteOutcome>;
  changeSite(userId: string, siteId: string, words: string): Promise<SiteOutcome>;
  /** Contact details onto the site, exactly as given; those not named stay. */
  siteContact(userId: string, siteId: string, contact: SiteContact): Promise<SiteOutcome>;
  publishSite(userId: string, siteId: string): Promise<SiteOutcome>;
  /** Every computer and always-on server on the account, with live capacity,
   *  AI tools, Zellij sessions, and proactive low-capacity offload advice. */
  machines(userId: string): Promise<FleetDeviceSummary[]>;
  /** Move a running or paused session to another owned computer, server, or cloud. */
  moveWork(
    userId: string,
    input: {
      tab: string;
      targetChannel?: "cloud" | "local";
      targetMachineId?: string | null;
      sourceChannel?: "cloud" | "local";
      agent?: string | null;
    },
  ): Promise<ContinueInCloudResult>;
  /** The /fill link for a known form. Null when the recipe or its parameters
   *  are refused. */
  browserTask(
    userId: string,
    recipe: string,
    params: Record<string, string>,
  ): Promise<{ link: string; title: string; button: string } | null>;
};
