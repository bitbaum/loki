import { pgTable, uuid, text, timestamp, jsonb, index } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./users";
import type { BuilderChannel } from "@/lib/constants/statuses";
import type { AgentImage } from "@/lib/agent-attachments";

// Commands queued by the cloud control plane for the local runtime node to execute.
// The local runner polls this table, claims rows, executes them via zellij, and marks them done.
export const pendingCommands = pgTable(
  "pending_commands",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // "inject" | "close_tab" | "launch_agent" | "switch_agent" | "peek_tab" | ...
    payload: jsonb("payload").notNull(), // command-specific fields
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    executedAt: timestamp("executed_at", { withTimezone: true }),
    result: jsonb("result"), // { ok: boolean, error?: string }
  },
  (table) => [
    index("idx_pending_commands_user_id").on(table.userId),
    index("idx_pending_commands_created_at").on(table.createdAt),
    // The claim gate, purge exemption, and close-sweep undelivered check all
    // probe unexecuted commands by payload.runId — partial expression index so
    // those stay cheap as the table grows.
    index("idx_pending_commands_open_run")
      .on(sql`((payload->>'runId'))`)
      .where(sql`executed_at IS NULL`),
  ],
);

export type PendingCommand = typeof pendingCommands.$inferSelect;
export type NewPendingCommand = typeof pendingCommands.$inferInsert;

export type InjectPayload = {
  tab: string;
  /** Optional runner target. Cloud-host dispatches default this to "cloud". */
  channel?: RunnerChannel;
  /** Target machine UUID (R915). */
  machineId?: string;
  prompt: string;
  /** Screenshots for the agent, written to files by the runner, whose paths
   *  replace the prompt's placeholders (lib/agent-attachments). */
  attachments?: AgentImage[];
  promptKey?: string;
  promptLabel?: string;
  adapter?: string;
  /**
   * Model override for the dispatched agent (e.g. "opus", "flash", "gpt-5").
   * The runner's execute_inject auto-launch reads this when the target tab has
   * no live agent and prefers it over the conf-file model. Matches the shape
   * already used by LaunchAgentPayload/SwitchAgentPayload — adding it here so
   * /api/inject can honor user_projects.modelPref end-to-end.
   */
  model?: string;
  /** The caller named `model`: see DispatchPayload.applyModel. */
  applyModel?: boolean;
  /** How hard a new session thinks; a live one keeps its own. */
  effort?: string;
  /** The session's label when this has to start one (`claude --name`). */
  name?: string;
  projectId?: string | null;
  projectKey?: string;
  /**
   * Orchestration run id created on the cloud side at dispatch time. The local
   * runner writes /tmp/cockpit-run-<tab> with this value before injecting so
   * agent-hook-bridge.sh:handle_stop can call /api/orchestration/runs/<id>/finish
   * when the agent's session ends. Closes the outcome-tracking loop in cloud mode.
   */
  runId?: string;
  /** Native Claude session to resume if this command must launch a PTY. */
  sessionId?: string;
};

export type SwitchAgentPayload = {
  tab: string;
  /** Optional runner target. When set, only that builder channel may claim it. */
  channel?: RunnerChannel;
  /** Target machine UUID (R915). */
  machineId?: string;
  dir: string;
  toAgent: string;
  fromAgent?: string;
  model?: string;
};

export type AutoContinuePayload = {
  tab: string;
  /** Optional runner target. When set, only that builder channel may claim it. */
  channel?: RunnerChannel;
  enabled: boolean;
};

/** Alias of the shared BuilderChannel union — kept so existing importers
 *  (routes, queries, execution-access) don't all have to change. */
export type RunnerChannel = BuilderChannel;

export type TabPayload = {
  tab: string;
  /** Optional runner target. When set, only that builder channel may claim it. */
  channel?: RunnerChannel;
  /** Target machine UUID (R915). */
  machineId?: string;
  /** With `peek_tab`: read the end of the session's conversation from the
   *  CLI's own log file instead of capturing its screen. */
  transcript?: { last: number; provider?: string; dir?: string; sessionId?: string };
  /** With `close_tab`: Loki's own close (a run closed, a one-off sat idle),
   *  not a person's. The builder keeps a session that is at the heavy-step
   *  lock or holds uncommitted or unpushed work, and closes it later
   *  (lib/session-keep). */
  auto?: boolean;
  /** With `close_tab`, a person's: first put what is not committed on a branch
   *  (lib/agent-execution/save-work). If that fails the session stays open. */
  saveWork?: boolean;
  /** With `close_tab`: its work goes on on another machine. All of it is sent
   *  to this branch first (lib/agent-execution/send-work). */
  sendTo?: string;
  /** Whose session it is: a project set to one computer is asked of that one. */
  projectKey?: string;
};

/** A plain shell (lib/shell-session.ts). The tab is minted by the server. */
export type OpenShellPayload = {
  machineId?: string;
  tab: string;
  channel: RunnerChannel;
  cols?: number;
  rows?: number;
  /** The tab's key for the sealed key lane (lib/shell-fastlane.ts), for the
   *  runner. Set to null in the stored row once the runner has acked. */
  fk?: string | null;
};

export type LaunchAgentPayload = {
  tab: string;
  /** Optional runner target. When set, only that builder channel may claim it. */
  channel?: RunnerChannel;
  /** The one computer it is for, when the account has several (R915). */
  machineId?: string;
  dir: string;
  agent: string;
  model?: string;
  /** The session's label, shown by the CLI and on its tab (`claude --name`). */
  name?: string;
  /** The branch the worktree is cut from. Absent: the project's default. */
  baseBranch?: string;
  effort?: string;
  permission?: "ask" | "auto" | "full";
  /** Work in this kept worktree instead of cutting a new one. */
  worktreeDir?: string;
  /** Go on with this tab's session, whose AI tool (named here) ran out (R89). */
  takeOverFrom?: string;
  handoffFrom?: string;
  handoffUntil?: number;
  initialPrompt?: string;
  /** Continue the project's last Claude conversation (`claude --resume`). */
  resume?: boolean;
  /** Open the home terminal (lib/home-terminal): `tab` is HOME_TAB, and no
   *  project, folder or agent choice applies. */
  home?: boolean;
  /** Optional existing Zellij session to attach to in the home terminal. */
  zellijSession?: string;
  /** Optional tool to launch inside a fresh home terminal. */
  homeTool?: "claude" | "codex" | "gemini" | "shell";
};

/**
 * The reliable product loop in one command: ensure the project's zellij tab,
 * launch `agent` there if none is running, then inject `prompt` — verified,
 * runner-side. Unlike InjectPayload (which assumes a live agent and silently
 * no-ops into a bare shell when there isn't one), `dispatch` always lands.
 */
export type DispatchPayload = {
  tab: string;
  /** Optional runner target. When set, only that builder channel may claim it. */
  channel?: RunnerChannel;
  /** Target machine UUID (R915). */
  machineId?: string;
  dir: string;
  agent: string;
  prompt: string;
  /** Screenshots for the agent, written to files by the runner, whose paths
   *  replace the prompt's placeholders (lib/agent-attachments). */
  attachments?: AgentImage[];
  model?: string;
  promptKey?: string;
  promptLabel?: string;
  projectKey?: string;
  runId?: string;
  /** Native Claude session to resume if no live PTY already owns the project. */
  sessionId?: string;
  /** The session's label, shown by the CLI and on its tab (`claude --name`). */
  name?: string;
  /** The branch the worktree is cut from. Absent: the project's default. */
  baseBranch?: string;
  /**
   * Resume in place: the tab's session has ended but its worktree is still on
   * the builder. The runner reopens the SAME worktree on the same branch and
   * continues the conversation that was written there (no second copy), then
   * delivers the prompt. Refused with "session-ended" when the worktree or
   * the conversation is gone.
   */
  resume?: boolean;
  /** With `resume`: the run whose worktree is reopened (worktrees are keyed by
   *  the run that made them; `runId` is the new run this prompt is tracked as). */
  resumeOf?: string;
  /**
   * The caller asked for `model` by name. A live session on another model is
   * reopened on it (same conversation, same folder) at its next idle point;
   * mid-task the command is held and tried again. Without this, `model` only
   * applies when the dispatch has to start a session.
   */
  applyModel?: boolean;
  /** How hard a new session thinks; a live one keeps its own. */
  effort?: string;
  /** When this row was handed to another builder (lib/reroute-queue). The
   *  stall clock starts here, not at created_at: the new builder has had the
   *  row for seconds, not for as long as the old one ignored it. */
  reroutedAt?: string;
};
