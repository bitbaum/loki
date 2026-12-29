import { sessionMemoryOf, type SessionMemory } from "@/lib/session-memory";
import type { MachineInfo } from "@/lib/machine-info";
import { pgTable, uuid, text, timestamp, jsonb, primaryKey } from "drizzle-orm/pg-core";
import { users } from "./users";
import type { RunnerChannel } from "./pending-commands";
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import { isSessionKeepReason } from "@/lib/session-keep";

/**
 * One row per owned PTY the runner observed in the last heartbeat — a
 * topology report, nothing more. The cold-start restore that regenerated a
 * terminal layout from these panes was retired with zellij (2026-09-11);
 * nothing reads this back as desired state any more.
 *
 * Per-pane (not per-tab) is kept so the wire shape stays compatible with
 * runners that predate the retirement.
 */
export type PaneRecord = {
  /** Agent terminal name (already used as project key in user_projects.name). */
  tab: string;
  /** 0..N within the tab. Pane order as the runner reported it. */
  paneIndex: number;
  /** Agent CLI id ("claude" | "codex" | "cursor" | "gemini" | "grok"). Undefined = shell pane. */
  agentCli?: string;
  /** Working directory of the pane (from /proc/<pid>/cwd cross-ref). */
  cwd?: string;
  /** Terminal session name as reported by pre-0.8.19 runners; owned PTYs
   *  report none. Defaults to "fleet" if absent. */
  sessionName?: string;
  // ── What the runner knows about the SESSION in this tab (session index).
  // All optional: a runner that predates them reports none, and a reader
  // treats a missing fact as unknown, never as false.
  /** The model the session was started with (`claude --model`). */
  model?: string;
  /** The effort / reasoning level the session was started with, when known. */
  effort?: string;
  /** The branch checked out in the session's folder. */
  branch?: string;
  /** The branch its worktree was cut from, as Loki noted it then. */
  baseBranch?: string;
  /** What it holds now and may hold (R39), as its container measures it. */
  memory?: SessionMemory;
  /** What the check of its local commands found at the start (R42). */
  shellCheck?: string;
  /** When its tool asks before a connector acts, as it was loaded (R58). */
  connectors?: string;
  /** Words typed in its input line and not sent; absent on an older runner. */
  unsentInput?: boolean;
  /** Its folder can be gone after a restart (R67). */
  temporaryFolder?: boolean;
  /** Commands Loki knows that this session's tool does not (R62). */
  unknownCommands?: string[];
  /** What it does without asking (lib/permission-level): as its own log says,
   *  else as it was started. */
  permission?: "ask" | "auto" | "full";
  /** The session's label (`claude --name`): what its tab is called. */
  label?: string;
  /** The CLI's own conversation id, when the runner resumed or found one. */
  sessionId?: string;
  /** Why the screen is waiting on the person (permission, dialog, question,
   *  sign_in), or "ci" while it waits on a background task. */
  waiting?: string;
  /** Sign-in is waiting for a PIN or device code. The value never travels. */
  needsPin?: boolean;
  /** Since when it waits for that reason (ISO), as the runner saw it (R39). */
  waitingSince?: string;
  /** When the session's screen last printed anything (ISO). */
  lastOutputAt?: string;
  /** Processes the session started that are still running (a test run, a
   *  build). Absent where the runner cannot see inside the session. */
  children?: number;
  /** This session holds the builder's heavy-step lock, since when (ISO). */
  heavyLockSince?: string;
  /** This session is waiting its turn for that lock, since when (ISO). A
   *  waiting session prints nothing; this is what tells it from an idle one. */
  heavyLockWaitSince?: string;
  /** Loki meant to close this session and did not, and why (lib/session-keep):
   *  it is at the lock, or holds work that is nowhere else. */
  keptOpen?: string;
};

/** The pane facts a session-aware runner adds, validated on the way in. */
export function sanitizePaneSessionFacts(obj: Record<string, unknown>): Partial<PaneRecord> {
  const out: Partial<PaneRecord> = {};
  const text = (v: unknown, max: number) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;
  const iso = (v: unknown) =>
    typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : undefined;
  const model = text(obj.model, 80);
  if (model && /^[a-z0-9.[\]-]+$/i.test(model)) out.model = model;
  const effort = text(obj.effort, 40);
  if (effort && /^[a-z0-9._-]+$/i.test(effort)) out.effort = effort;
  const branch = text(obj.branch, 120);
  if (branch && /^[\w./@+#-]+$/.test(branch)) out.branch = branch;
  const base = text(obj.baseBranch, 120);
  if (base && /^[\w./@+#-]+$/.test(base)) out.baseBranch = base;
  if (obj.permission === "ask" || obj.permission === "auto" || obj.permission === "full")
    out.permission = obj.permission;
  const label = text(obj.label, 80);
  if (label) out.label = label;
  const sessionId = text(obj.sessionId, 80);
  if (sessionId && /^[0-9a-z-]+$/i.test(sessionId)) out.sessionId = sessionId;
  if (
    typeof obj.waiting === "string" &&
    ["permission", "dialog", "question", "ci", "sign_in", "limit"].includes(obj.waiting)
  )
    out.waiting = obj.waiting;
  if (out.waiting === "sign_in" && obj.needsPin === true) out.needsPin = true;
  const waitingSince = iso(obj.waitingSince);
  if (out.waiting && waitingSince) out.waitingSince = waitingSince;
  const lastOutputAt = iso(obj.lastOutputAt);
  if (lastOutputAt) out.lastOutputAt = lastOutputAt;
  if (typeof obj.children === "number" && Number.isFinite(obj.children))
    out.children = Math.max(0, Math.min(999, Math.floor(obj.children)));
  const heavyLockSince = iso(obj.heavyLockSince);
  if (heavyLockSince) out.heavyLockSince = heavyLockSince;
  const heavyLockWaitSince = iso(obj.heavyLockWaitSince);
  if (heavyLockWaitSince) out.heavyLockWaitSince = heavyLockWaitSince;
  const shellCheck = text(obj.shellCheck, 240);
  if (shellCheck) out.shellCheck = shellCheck;
  if (obj.temporaryFolder === true) out.temporaryFolder = true;
  const connectors = text(obj.connectors, 200);
  if (connectors) out.connectors = connectors;
  if (typeof obj.unsentInput === "boolean") out.unsentInput = obj.unsentInput;
  const memory = sessionMemoryOf(obj.memory);
  if (memory) out.memory = memory;
  if (Array.isArray(obj.unknownCommands)) {
    const names = obj.unknownCommands.filter(
      (c): c is string => typeof c === "string" && /^\/[a-z][\w-]{0,40}$/.test(c),
    );
    if (names.length) out.unknownCommands = names.slice(0, 30);
  }
  if (isSessionKeepReason(obj.keptOpen)) out.keptOpen = obj.keptOpen;
  return out;
}

/** Latest agent-terminal list pushed by the local runner (cloud control plane). */
export const runtimeSnapshots = pgTable(
  "runtime_snapshots",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    channel: text("channel").$type<RunnerChannel>().notNull().default("local"),
    openTabs: text("open_tabs").array().notNull().default([]),
    installedAgents: text("installed_agents").array().notNull().default([]),
    runnerVersion: text("runner_version"),
    /** Measured provider inventory from the runner's heartbeat (src/lib/agents/provider-inventory.ts). Null = runner predates it. */
    providerInventory: jsonb("provider_inventory").$type<ProviderInventoryEntry[]>(),
    /**
     * Per-pane topology as the runner last reported it. Heartbeat report
     * only: the cold-start restore that treated this as "desired state" is
     * retired (2026-09-11), so nothing regenerates anything from it. Empty
     * array means no panes observed (legacy snapshots upgrade transparently).
     */
    panes: jsonb("panes").$type<PaneRecord[]>().notNull().default([]),
    /**
     * What the machine is, as its runner last measured it: its name, cores,
     * load, memory and GPUs (lib/machine-info). The Machines page reads it
     * (docs/architecture/machines-and-engines.md). Null = a runner that
     * predates it: unknown, never "no capacity".
     */
    machine: jsonb("machine").$type<MachineInfo>(),
    /**
     * Wall power vs battery, as the runner last observed it.
     *
     * Not trivia — it is the only signal that says whether this builder will
     * still exist in twenty minutes. A laptop on wall power stays awake (its lid
     * action is "do nothing" on AC); the same laptop on battery sleeps the moment
     * the lid shuts and dies when the charge runs out. Dispatching a long agent
     * run to it from a phone is a coin flip.
     *
     * NULLABLE, and null means UNKNOWN — never "battery". Runners predating this
     * field report nothing, and demoting them would silently stop every
     * un-upgraded desktop from receiving work (fatal for accounts with no cloud
     * builder to fall back to). Routing may only act on positive knowledge.
     *
     * Freshness comes free: this rides the same row as `observedAt`, so a stale
     * "ac" expires with the heartbeat instead of vouching for a sleeping laptop.
     */
    powerSource: text("power_source").$type<"ac" | "battery">(),
    observedAt: timestamp("observed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.channel] })],
);

export type RuntimeSnapshot = typeof runtimeSnapshots.$inferSelect;
export type NewRuntimeSnapshot = typeof runtimeSnapshots.$inferInsert;
