import type { RouteNotes } from "@/lib/autopilot-routing";
import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  index,
  bigint,
  doublePrecision,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users";
import { entities } from "./entities";
import { orgs } from "./orgs";
import type {
  AdapterId,
  OrchestrationState,
  OrchestrationTaskIntentId,
  OrchestrationTaskSummary,
} from "@/lib/orchestration";
import type { KitRunRecord } from "@/lib/kit-plan/types";

import type { RerouteWhy } from "@/lib/provider-switch";
import type { RunFollowUp } from "@/lib/runs/follow-up";
import type { FixShipping } from "@/lib/feedback/fix-shipping";

/**
 * A run that builds one item of a handed-over PRD (redesign PRD 0A, R0.5).
 * Kept on the run, so the watchdog needs no table of its own.
 */
export type PrdBuildMark = {
  /** The PRD's folder name under docs/prd/. */
  slug: string;
  /** The tab the session runs in. */
  tab: string;
  /** The item's ID, as the PRD writes it ("R12.1"). */
  item: string;
  /** The step the handoff names, when it names one. */
  step?: string | null;
  /** The PRD's version the session was started from, or was told about since (R5.8). */
  prdVersion?: string | null;
  /** When this item was resumed by the watchdog, epoch ms each. */
  resumes?: number[];
  /** The watchdog's next action is due no earlier than this, epoch ms. */
  nextAt?: number | null;
  /** What it will do then, said once in Activity when it was decided. */
  nextWhy?: string | null;
  /** When the owner was told nothing can continue, epoch ms. */
  toldOwnerAt?: number | null;
  /**
   * When the owner paused this build, epoch ms; null or absent when it is not
   * paused. The watchdog leaves a paused build alone (lib/prd-build/owner-pause).
   */
  pausedByOwnerAt?: number | null;
  /** Since when its session asks its owner something, epoch ms; null when it does not. */
  askedAt?: number | null;
  /** When the owner was reminded of that question, epoch ms: once for each. */
  askedAgainAt?: number | null;
};

export type OrchestrationRunPayload = {
  /** Set when the run builds an item of a handed-over PRD. */
  prdBuild?: PrdBuildMark;
  /** The run that continues this one, when the watchdog resumed it. */
  resumedAs?: string;
  /**
   * The machine that took the run, recorded when its runner acknowledged it
   * (redesign PRD 6.6: every Activity line names the machine). Absent on runs
   * from before this was recorded: shown as "not recorded", never guessed.
   */
  ranOn?: { channel: string; hostname: string | null; computer?: string };
  projectId?: string | null;
  projectKey: string;
  projectPath: string;
  model?: string;
  /** Which engine paid for this run (lib/build-engine/allowance.ts RUN_ENGINE):
   *  the person's own, or Loki's as a welcome build or a plan build. Absent
   *  on runs older than the marker. Welcome and plan builds are COUNTED from
   *  this field, so it is written at open and never changed. */
  engine?: string;
  resultText?: string;
  raw?: string;
  durationMs?: number;
  /** A genuine failure. The UI renders this in the error style, so it must
   *  only be set when the run actually failed. */
  error?: string;
  /** How a run that did NOT fail ended — e.g. the reaper correcting a timeout
   *  up to `partial`. Kept apart from `error` because both used to land there,
   *  which rendered a success in red and phrased it in reaper vocabulary. */
  note?: string;
  /** Derived tab alias ("<project>~<runId8>") for same-project PARALLEL runs
   *  (phase 2 of worktree-per-agent). The run's session handoff lives under
   *  this tab; close matching keys on it (closeOpenRunBySessionTab). Absent
   *  for ordinary runs. */
  sessionTab?: string;
  /** What the session is called: the caller's title, or the request's first
   *  line (lib/session-model sessionTitleFor). Shown on its tab and in every
   *  session list instead of the tab's id. */
  sessionTitle?: string;
  /** Why Loki chose the model, when nobody named one (R93). */
  routeReason?: string;
  /** The effort Loki started it with, when Loki chose. */
  effort?: string;
  /** The job as Loki read it, and why the other models lost (R93). */
  routeNotes?: RouteNotes;
  /** What kind of work was asked for (lib/autopilot-routing profileJob): how
   *  it ended is then evidence for the next choice of model (R93). */
  workClass?: string;
  /** The run whose lane this one continues in place (`session: "resume"`). */
  resumeOf?: string;
  /** A fresh one-off session (inject `session: "fresh"`): its lane tab is
   *  closed when the run closes. */
  oneOff?: boolean;
  /** The builder a one-off session runs on, so its tab is closed there. */
  oneOffChannel?: string;
  /** The agent this run was MEANT for, when Loki started a different one
   *  because that agent was observed out of quota (routeAroundSpent). Absent
   *  when the run went where it was sent. */
  reroutedFrom?: string;
  /** Why it was rerouted — the observed refusal, in words. */
  reroutedBecause?: string;
  /** Which kind of reroute (lib/provider-switch RerouteWhy): the meant agent
   *  was out of usage, not installed on the builder, or the person picked
   *  another. Watch words its line from this; absent on older runs. */
  reroutedWhy?: RerouteWhy;
  /** This run is Loki's own second attempt at a feedback item, after the run
   *  named here was refused by the runner (feedback/auto-reimplement.ts). A
   *  run carrying this is never retried again — that is the loop guard. */
  priorRunId?: string;
  /** What Loki did about this run's failure (lib/runs/follow-up, R118). */
  followUp?: RunFollowUp;
  /** Why the first attempt failed, in the words the row shows. */
  autoRetriedBecause?: string;
  /** Adapter ids a quota failover chain has tried, this run included, in order. */
  providersTried?: string[];
  /** ISO time the runner ack'd the prompt as actually typed into the session
   *  (stampRunDelivered). The close paths use it as the handoff-freshness
   *  floor so a handoff from before delivery can never close this run. */
  deliveredAt?: string;
  /** The picture Loki took of the live page to settle a shipped fix
   *  (feedback/verify-live.ts) — a JPEG data URL, phone-sized. Kept here, not
   *  in payload.fix, so the inbox list never carries the bytes. */
  fixPicture?: string;
  /** The same page BEFORE the fix, taken when the run was dispatched
   *  (feedback/before-picture.ts) — a JPEG data URL, phone-sized. */
  beforePicture?: string;
  /** Repo-side work evidence: a pull request or push seen on GitHub inside
   *  the run's window. Written by the reaper when it corrects a timeout
   *  (reap-evidence.ts) and by Watch the moment it appears (run-evidence-live.ts). */
  evidence?: { kind: string; url: string; title: string; atMs: number };
  /** Branches the runner reported the agent's checkout on while the run was
   *  live (lib/run-branches): what ties a pull request or push to this run. */
  branches?: string[];
  /** The fix ledger — where the change got to AFTER the run closed: pull
   *  request, merge, deploy, Loki's look (lib/feedback/fix-shipping, written
   *  by stampRunFix). Every reader used to cast for it. */
  fix?: FixShipping;
  /** What was said in the thread about this run's blocked pull request: for
   *  each reason, the head commit it was said at (lib/feedback/fix-shipping
   *  prBlockerNews). Beside `fix`, not in it: the ledger is rebuilt on every
   *  refresh. Not `blocked`: that key is the runner's reason a session is quiet. */
  prBlockerSaid?: Partial<Record<"conflict" | "checks_failed" | "no_checks", string | null>>;
  /** Announce this run's outcome when it closes, on every configured channel
   *  (web push to the installed PWA, plus Telegram when a chat id is set).
   *
   *  Set for dispatches a PERSON initiated — resolved from the auth path, so a
   *  cookie session opts in and a runner/automation Bearer token does not.
   *  That keeps autopilot churn silent (the original reason UI dispatches were
   *  excluded) without assuming the operator is still watching Control: they
   *  usually dispatched and walked away, which is the entire point of having an
   *  always-on builder. */
  notifyOnClose?: boolean;
  /** The Loki conversation that dispatched this run. On close, the outcome is
   *  written back into that thread (run-outcome-post.ts) so the person who
   *  typed the request learns what happened without leaving the chat. */
  conversationId?: string;
  /** A kickoff's "Built from" plan: the packages it planned, and (once the
   *  repository is read after the build lands) the packages it observed, so
   *  kit coverage can be computed (src/lib/kit-plan/coverage.ts). */
  kitPlan?: KitRunRecord;
  /** The runner's last progress beat (stampRunProgress, lib/run-progress). */
  lastProgressAt?: string;
  /** ISO time of the runner's last beat of any size for this run: proof the
   *  runner is reporting on it (db/queries/orchestration-runs runIdleSql). */
  lastBeatAt?: string;
  /** Why a quiet agent is quiet, when the runner could tell ("auth"). */
  blocked?: string | null;
  /** With `blocked`: the agent's question, or why it stopped, as the runner
   *  read it off the screen (stampRunProgress). */
  blockedQuestion?: string | null;
  /** What the agent was doing at the last beat that could read its log
   *  (lib/run-step) — the line a Control job card shows. */
  lastStep?: { text: string; at: string };
  lastLogAt?: string;
};

/** Canonical run outcome values live in @/lib/orchestration/contract (client-
 *  safe — no drizzle imports), re-exported here for server callers so a value
 *  import of the outcomes never drags pg-core into a client bundle. */
export {
  ORCHESTRATION_OUTCOME,
  ORCHESTRATION_OUTCOMES,
  type OrchestrationOutcome,
} from "@/lib/orchestration/contract";
import type { OrchestrationOutcome } from "@/lib/orchestration/contract";

export const orchestrationRuns = pgTable(
  "orchestration_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    orgId: uuid("org_id").references(() => orgs.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references(() => entities.id, { onDelete: "set null" }),
    adapter: text("adapter").$type<AdapterId>().notNull(),
    intent: text("intent").$type<OrchestrationTaskIntentId>().notNull(),
    state: text("state").$type<OrchestrationState>().notNull(),
    outcome: text("outcome").$type<OrchestrationOutcome>(),
    projectKey: text("project_key").notNull(),
    projectPath: text("project_path").notNull(),
    summary: jsonb("summary").$type<OrchestrationTaskSummary>(),
    payload: jsonb("payload").$type<OrchestrationRunPayload>(),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    // Token/cost accounting — reported by the runner from the agent's own
    // transcript (window [deliveredAt, close]), priced box-side at ingest
    // (src/app/api/orchestration/runs/[id]/usage). Null = never reported
    // (non-Claude adapter, runner predates the reporter, or zero usage).
    tokensIn: bigint("tokens_in", { mode: "number" }),
    tokensOut: bigint("tokens_out", { mode: "number" }),
    tokensCacheRead: bigint("tokens_cache_read", { mode: "number" }),
    tokensCacheWrite: bigint("tokens_cache_write", { mode: "number" }),
    /** Estimated USD at API list rates (subscription runs: comparable unit, not an invoice). */
    costUsd: doublePrecision("cost_usd"),
    usageDetail: jsonb("usage_detail").$type<OrchestrationRunUsageDetail>(),
    usageUpdatedAt: timestamp("usage_updated_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_orchestration_runs_user_id").on(table.userId),
    index("idx_orchestration_runs_org_id").on(table.orgId),
    index("idx_orchestration_runs_project_id").on(table.projectId),
    index("idx_orchestration_runs_project_path").on(table.projectPath),
    index("idx_orchestration_runs_started_at").on(table.startedAt),
    // Powers getRecentOutcomes(userId, projectKey) — finishedAt DESC, partial-indexed to skip running rows
    index("idx_orchestration_runs_recent_outcomes").on(
      table.userId,
      table.projectKey,
      sql`finished_at DESC`,
    ),
  ],
);

/** Non-column usage context stored alongside the token counters. */
export type OrchestrationRunUsageDetail = {
  /** Per-model token breakdown (pricing input — see src/config/model-pricing.ts). */
  models?: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }>;
  /** Claude session ids that contributed usage in the run's window. */
  sessionIds?: string[];
  /** Model ids whose tokens had no pricing entry (cost is partial). */
  unpricedModels?: string[];
  /** ISO end of the last counted window (runner-side "as of"). */
  windowTo?: string;
  /** Set on the first accepted report after the run closed — later reports
   *  are refused so a long-lived session's NEXT run can't leak tokens into
   *  this one. */
  final?: boolean;
};

export type OrchestrationRun = typeof orchestrationRuns.$inferSelect;
export type NewOrchestrationRun = typeof orchestrationRuns.$inferInsert;
