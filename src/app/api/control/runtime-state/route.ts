import { sanitizeMachineInfo } from "@/lib/machine-info";
import { NextRequest, NextResponse } from "next/server";
import { sanitizeLocalGitState } from "@/lib/in-flight/local-git";
import { rememberLocalGitState } from "@/lib/in-flight/local-git-store";
import { recordLevelChanges } from "@/db/queries/control-audit-events";
import { levelChanges } from "@/lib/session-level-change";
import { sanitizeInventory } from "@/lib/agents/provider-inventory";
import {
  getProjectState,
  getProjectStatesByUserId,
  persistProjectRuntimeIfNewer,
  persistProjectSessionIfNewer,
} from "@/db/queries/project-states";
import { recordSessionHandoffChangelog } from "@/db/queries/user-projects";
import { keepSessionHandoff } from "@/db/queries/session-handoffs";
import { getRuntimeSnapshot, upsertRuntimeSnapshotIfNewer } from "@/db/queries/runtime-snapshots";
import { seeMachine } from "@/db/queries/machines";
import { countQueuedForMachine } from "@/db/queries/pending-commands";
import { parseCapacity } from "@/lib/capacity/schema";
import { isLegacyMachineId, machineIdOf } from "@/lib/machines/identity";
import { roleOf } from "@/lib/machines/server-role";
import { getLatestRunForProjectKey } from "@/db/queries/orchestration-runs";
import { emitRunEvent } from "@/db/queries/run-events";
import { askingReason, newlyAskingTabs } from "@/lib/session-waiting-events";
import { sanitizePaneSessionFacts, type PaneRecord } from "@/db/schema/runtime-snapshots";
import { getApiUserId } from "@/lib/session";
import { machineHostKeyMatches, machineNeedsHostKey } from "@/db/queries/machines";
import { machineKeyHeader } from "@/lib/remote-auth";
import { isRuntimeAvailable } from "@/lib/runtime";
import { emitStateChanged } from "@/lib/sse-bus";
import { writePromptQueueMirror } from "@/lib/prompt-queue-mirror";
import { isCloudRunnerVersion } from "@/lib/builder-presence";
import { closeOpenRunsForProject, closeOpenRunBySessionTab } from "@/lib/orchestration/close-sweep";
import { isDerivedRunTab } from "@/lib/run-tab";
import { SESSION_STATUS } from "@/lib/constants/statuses";
import { closeRunsEndedByRunnerRestart } from "@/db/queries/orchestration-runs";
import { parseBootedAt } from "@/lib/orchestration/runner-restart";
import { alertToolLimits } from "@/lib/alerts/tool-limits";
import { alertUnexpectedSessionEnds } from "@/lib/alerts/session-ended";
import { alertSessionNotices } from "@/lib/alerts/session-notices";
import { tellSessionAsks } from "@/lib/alerts/session-asks";
import { switchForBudgetSoon } from "@/lib/budget-switch-run";
import { handOffStoppedWork } from "@/lib/handoff/run";
import { mayCleanMachine } from "@/lib/machines/cleanup-access";
import { readMachineLimits } from "@/lib/machines/limits-store";
import { followUpSoon } from "@/lib/runs/follow-up-run";
import { sanitizeSessionEnds } from "@/lib/session-end";

function sanitizePanes(raw: unknown[]): PaneRecord[] {
  const out: PaneRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const tab = typeof obj.tab === "string" ? obj.tab.trim() : "";
    if (!tab) continue;
    const paneIndex =
      typeof obj.paneIndex === "number" && Number.isFinite(obj.paneIndex)
        ? Math.max(0, Math.floor(obj.paneIndex))
        : 0;
    const rec: PaneRecord = { tab, paneIndex };
    if (typeof obj.agentCli === "string" && obj.agentCli.trim()) rec.agentCli = obj.agentCli.trim();
    if (typeof obj.cwd === "string" && obj.cwd.trim()) rec.cwd = obj.cwd.trim();
    if (typeof obj.sessionName === "string" && obj.sessionName.trim())
      rec.sessionName = obj.sessionName.trim();
    out.push({ ...rec, ...sanitizePaneSessionFacts(obj) });
  }
  return out;
}

interface ProjectRuntimePatch {
  tab: string;
  workspaceId?: string;
  observedAt?: number;
  agentRunning: boolean;
  tabOpen: boolean;
  activeAgents: string[];
  currentPromptKey?: string | null;
  currentPromptLabel?: string | null;
  currentPromptStartedAt?: number | null; // epoch seconds
  readyAt?: number | null; // epoch seconds
  lockAt?: number | null; // epoch seconds
  closingAt?: number | null;
  closedAt?: number | null;
  sessionDone?: string;
  sessionStatus?: string;
  sessionNext?: string;
  sessionTests?: string;
  sessionTodos?: string;
  sessionHealth?: string;
  /** Typecheck / lint result and the resulting HEAD sha. The DoD judge is
   *  prompted to check all three; before 2026-08-06 no layer carried them. */
  sessionTsc?: string;
  sessionLint?: string;
  sessionCommit?: string;
  /** Structured loop-control fields. See ProjectRuntimePayload in
   *  desktop/src/main/pusher.ts and src/lib/orchestration/contract.ts. */
  sessionBlockReason?: string;
  sessionNoOpCount?: number;
  sessionUpdatedAt?: number | null; // epoch seconds (file mtime)
}

function tsOrNull(epochS: number | null | undefined): Date | null {
  return epochS != null ? new Date(epochS * 1000) : null;
}

/** Kept with its author for the next agent; never a reason to fail the push. */
function keepHandoff(userId: string, p: ProjectRuntimePatch, updatedAtS: number): Promise<void> {
  return keepSessionHandoff(userId, {
    tab: p.tab,
    done: p.sessionDone,
    next: p.sessionNext,
    tests: p.sessionTests,
    todos: p.sessionTodos,
    health: p.sessionHealth,
    commit: p.sessionCommit,
    at: new Date(updatedAtS * 1000),
    activeAgents: p.activeAgents,
  }).catch((err) => console.error("[runtime-state] keeping the handoff failed:", err));
}

/** The machine's readings with its capacity snapshot and per-machine runtime
 *  tabs/panes so every laptop and always-on server keeps its own live session
 *  state (R914). */
function machineWithCapacity(
  machine: unknown,
  capacity: unknown,
  machineId: string,
  extra?: { openTabs?: string[]; panes?: PaneRecord[]; role?: "server" | "desktop" },
) {
  const info = sanitizeMachineInfo(machine);
  if (!info) return undefined;
  const snapshot = parseCapacity(capacity);
  return {
    ...info,
    ...(snapshot ? { capacity: { ...snapshot, machine_id: machineId } } : {}),
    ...(extra?.openTabs !== undefined ? { openTabs: extra.openTabs } : {}),
    ...(extra?.panes !== undefined ? { panes: extra.panes } : {}),
    ...(extra?.role ? { role: extra.role } : {}),
  };
}

/** For a runner that sends capacity: how many starts wait for it. */
async function queuedField(
  capacity: unknown,
  input: Parameters<typeof countQueuedForMachine>[0],
): Promise<{ queued_for_machine?: number }> {
  if (capacity === undefined) return {};
  try {
    return { queued_for_machine: await countQueuedForMachine(input) };
  } catch (err) {
    console.error("[runtime-state] queued count failed:", err);
    return {};
  }
}

type RuntimeStateBody = {
  projects?: unknown;
  openTabs?: unknown;
  installedAgents?: unknown;
  providerInventory?: unknown;
  machine?: unknown;
  capacity?: unknown;
  machineId?: unknown;
  role?: unknown;
  observedAt?: unknown;
  panes?: unknown;
  runnerVersion?: unknown;
  powerSource?: unknown;
  bootedAt?: unknown;
  gitState?: unknown;
};

async function refuseWithoutMachineKey(userId: string, machineId: string) {
  if (!(await machineNeedsHostKey(userId, machineId))) return null;
  const key = await machineKeyHeader();
  if (key && (await machineHostKeyMatches(userId, machineId, key))) return null;
  return NextResponse.json({ error: "Only this computer can report as itself." }, { status: 403 });
}

// POST /api/control/runtime-state
// Bearer-authenticated (env token or ck_* agent token).
// Pushes local agent runtime state into the DB so the cloud control plane can read it.
//
// All rows are scoped to the authenticated user — the runner services one user at
// a time and may only mutate its own runtime state. Previous versions resolved
// ownership by global project-name lookup, which silently merged state across
// tenants when two users had a project with the same name.
export async function POST(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: RuntimeStateBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const observedAt =
    typeof body.observedAt === "number" && Number.isFinite(body.observedAt)
      ? new Date(body.observedAt)
      : new Date();

  const runnerVersion = typeof body.runnerVersion === "string" ? body.runnerVersion : undefined;
  const channel = isCloudRunnerVersion(runnerVersion) ? "cloud" : "local";

  // A server the person added is its own row and nothing else: it must not
  // replace the open sessions of the computer they sit at, nor close its runs
  // (lib/machines/server-role).
  if (roleOf(body.role)) {
    const machineId = machineIdOf(body.machineId, channel);
    if (isLegacyMachineId(machineId))
      return NextResponse.json({ error: "A server must send its machine id." }, { status: 400 });
    const serverOpenTabs = Array.isArray(body.openTabs)
      ? body.openTabs.filter(
          (tab): tab is string => typeof tab === "string" && tab.trim().length > 0,
        )
      : undefined;
    const serverPanes = Array.isArray(body.panes) ? sanitizePanes(body.panes) : undefined;
    if (await machineNeedsHostKey(userId, machineId)) {
      const key = await machineKeyHeader();
      if (!key || !(await machineHostKeyMatches(userId, machineId, key)))
        return NextResponse.json(
          { error: "Only this computer can report as itself." },
          { status: 403 },
        );
    }
    await seeMachine({
      userId,
      machineId,
      channel: "local",
      seenAt: observedAt,
      runnerVersion,
      info: machineWithCapacity(body.machine, body.capacity, machineId, {
        openTabs: serverOpenTabs,
        panes: serverPanes,
        role: "server",
      }),
      aiTools: sanitizeInventory(body.providerInventory),
    });
    emitStateChanged(userId);
    const queued = await queuedField(body.capacity, {
      userId,
      channel: "local",
      machineId,
      addressedOnly: true,
    });
    return NextResponse.json({ ok: true, count: 0, ...queued });
  }

  const machineId = machineIdOf(body.machineId, channel);
  const refused = await refuseWithoutMachineKey(userId, machineId);
  if (refused) return refused;

  // The runner restarted: every agent PTY it owned died with the old process.
  // Close the runs those sessions were serving now, from the boot time, instead
  // of leaving them "waiting" until the time reaper an hour later. Precise, not
  // a heuristic — see lib/orchestration/runner-restart. Idempotent, so the
  // repeat on every post is a no-op (one cheap probe when nothing is open).
  const bootedAtMs = parseBootedAt(body.bootedAt, Date.now());
  const openTabsNow = Array.isArray(body.openTabs)
    ? body.openTabs.filter((tab): tab is string => typeof tab === "string" && tab.trim().length > 0)
    : [];
  if (bootedAtMs != null) {
    await closeRunsEndedByRunnerRestart(userId, {
      bootedAtMs,
      channel,
      openTabs: openTabsNow,
      computer: machineIdOf(body.machineId, channel),
    }).catch((err) => console.error("[runtime-state] runner-restart close failed:", err));
  }

  // Work only this machine has (In flight). Held in memory as a heartbeat
  // report — see lib/in-flight/local-git-store.ts for why it is not stored.
  const gitState = sanitizeLocalGitState(body.gitState);
  if (gitState) {
    rememberLocalGitState(userId, gitState, Date.now(), machineIdOf(body.machineId, channel));
  }

  const machineInfo = machineWithCapacity(body.machine, body.capacity, machineId);

  if (Array.isArray(body.openTabs)) {
    const openTabs = body.openTabs.filter(
      (tab): tab is string => typeof tab === "string" && tab.trim().length > 0,
    );
    const installedAgents = Array.isArray(body.installedAgents)
      ? body.installedAgents.filter(
          (agent): agent is string => typeof agent === "string" && agent.trim().length > 0,
        )
      : undefined;
    const panes = Array.isArray(body.panes) ? sanitizePanes(body.panes) : undefined;
    // Narrowed against the union, not trusted as a string: an unrecognised
    // value must land as UNKNOWN (absent), never be persisted and later read
    // back as if the runner had told us something.
    const powerSource =
      body.powerSource === "ac" || body.powerSource === "battery" ? body.powerSource : undefined;
    // What the last heartbeat said, to tell a session that STARTED asking.
    const before = panes?.some((p) => p.waiting || p.permission)
      ? await getRuntimeSnapshot(userId, channel).catch(() => null)
      : null;
    const providerInventory = sanitizeInventory(body.providerInventory);
    await upsertRuntimeSnapshotIfNewer({
      userId,
      channel,
      openTabs,
      observedAt,
      installedAgents,
      panes,
      runnerVersion,
      powerSource,
      providerInventory,
      machine: machineInfo,
    }).catch((err) => console.error("[runtime-state] runtime snapshot write failed:", err));
    // A tool that ran out, or will before its reset, is said without asking.
    if (providerInventory?.length) {
      void alertToolLimits({ userId, machine: channel, inventory: providerInventory }).catch(
        (err) => console.error("[runtime-state] tool-limit alert failed:", err),
      );
    }
    // The machine by its own identity (R914), beside the per-channel snapshot
    // above. Stores its own openTabs and panes so a second laptop never loses
    // session visibility when another computer speaks.
    await seeMachine({
      userId,
      machineId,
      channel,
      seenAt: observedAt,
      runnerVersion,
      info: machineWithCapacity(body.machine, body.capacity, machineId, {
        openTabs,
        panes,
        role: "desktop",
      }),
      aiTools: providerInventory,
    }).catch((err) => console.error("[runtime-state] machine write failed:", err));
    const ended = sanitizeSessionEnds(
      body.machine && typeof body.machine === "object"
        ? (body.machine as { ended?: unknown }).ended
        : [],
    );
    if (ended.length > 0) {
      await alertUnexpectedSessionEnds({
        userId,
        ends: ended,
        liveTabs: openTabs,
      }).catch((err) => console.error("[runtime-state] session-end alert failed:", err));
    }
    // A session gone quiet, or about to be stopped for memory (R92, R137).
    void alertSessionNotices({
      userId,
      warned: sanitizeMachineInfo(body.machine)?.warned ?? [],
      healCheck: sanitizeMachineInfo(body.machine)?.healCheck,
      panes: panes ?? [],
    }).catch((err) => console.error("[runtime-state] session notice failed:", err));
    // A question that stands unanswered (R39).
    void tellSessionAsks({ userId, panes: panes ?? [], before, observedAt }).catch((err) =>
      console.error("[runtime-state] session question notice failed:", err),
    );
    // A limit that will not last: a cheaper model, where that is automatic (R86).
    switchForBudgetSoon(userId);
    // Automated runs that failed go again, ask, or say what they need (R118).
    followUpSoon(userId);
    // Work whose AI tool ran out goes on with the next one, or asks (R89).
    if (ended.some((e) => e.why === "quota") || panes?.some((p) => p.waiting === "limit")) {
      void handOffStoppedWork({
        userId,
        channel,
        ends: ended,
        liveTabs: openTabs,
        panes: panes ?? [],
        inventory: providerInventory ?? [],
      }).catch((err) => console.error("[runtime-state] handoff failed:", err));
    }
    void recordLevelChanges(userId, channel, levelChanges(before?.panes, panes));
    // A session that began asking the person something: one `blocked` hop on
    // its run, so every reader of the ledger says so.
    for (const { tab, reason } of newlyAskingTabs(before?.panes, panes)) {
      const run = await getLatestRunForProjectKey(userId, tab).catch(() => null);
      if (run && !run.finishedAt) {
        void emitRunEvent(run.id, userId, "blocked", { reason: askingReason(reason), tab });
      }
    }
  }

  // What the person set on Compute for this machine (R76): used at the
  // runner's next check. Loki Cloud's are its operator's to set.
  const limits = mayCleanMachine(userId, channel)
    ? await readMachineLimits(userId, channel).catch(() => null)
    : null;
  const queued = await queuedField(body.capacity, {
    userId,
    channel,
    machineId,
    addressedOnly: false,
  });
  if (body.projects === undefined) {
    emitStateChanged(userId);
    return NextResponse.json({ ok: true, count: 0, ...(limits ? { limits } : {}), ...queued });
  }

  if (!Array.isArray(body.projects)) {
    return NextResponse.json({ error: "projects must be an array" }, { status: 400 });
  }

  const projects = body.projects as ProjectRuntimePatch[];

  await Promise.all(
    projects.map(async (p) => {
      // Parallel-run alias tab (phase 2 worktree-per-agent, "<project>~<runId8>"):
      // deliberately NOT persisted as a project_states row — it would render as a
      // ghost project card and its runtime facts (agentRunning/closedAt) would
      // clobber the base project's. The alias exists only to close its own run:
      // a READY handoff closes exactly the run whose payload.sessionTab matches,
      // using the pushed session fields directly.
      if (isDerivedRunTab(p.tab)) {
        if (p.sessionUpdatedAt != null && p.sessionStatus?.toLowerCase() === SESSION_STATUS.READY) {
          // Before the close: the open run is what names the author.
          await keepHandoff(userId, p, p.sessionUpdatedAt);
          void closeOpenRunBySessionTab(userId, p.tab, {
            status: p.sessionStatus,
            done: p.sessionDone ?? "",
            next: p.sessionNext ?? "",
            tests: p.sessionTests ?? "",
            todos: p.sessionTodos ?? "",
            health: p.sessionHealth ?? "",
            ...(p.sessionTsc !== undefined && { tsc: p.sessionTsc }),
            ...(p.sessionLint !== undefined && { lint: p.sessionLint }),
            ...(p.sessionCommit !== undefined && { commit: p.sessionCommit }),
            ...(p.sessionBlockReason !== undefined && { blockReason: p.sessionBlockReason }),
            ...(p.sessionNoOpCount !== undefined && { noOpCount: p.sessionNoOpCount }),
            mtime: p.sessionUpdatedAt * 1000,
          }).catch((err) => console.error("[runtime-state] parallel run close failed:", err));
        }
        return;
      }
      const projectObservedAt =
        typeof p.observedAt === "number" && Number.isFinite(p.observedAt)
          ? new Date(p.observedAt)
          : observedAt;
      await persistProjectRuntimeIfNewer({
        projectKey: p.tab,
        userId,
        workspaceId:
          typeof p.workspaceId === "string" && p.workspaceId.trim()
            ? p.workspaceId.trim()
            : undefined,
        tabName: p.tab,
        runtimeObservedAt: projectObservedAt,
        agentRunning: p.agentRunning,
        tabOpen: p.tabOpen,
        activeAgents: p.activeAgents,
        currentPromptKey: p.currentPromptKey ?? null,
        currentPromptLabel: p.currentPromptLabel ?? null,
        currentPromptStartedAt: tsOrNull(p.currentPromptStartedAt),
        readyAt: tsOrNull(p.readyAt),
        lockAt: tsOrNull(p.lockAt),
        closingAt: tsOrNull(p.closingAt),
        closedAt: tsOrNull(p.closedAt),
      }).catch((err) => console.error("[runtime-state] runtime write failed:", err));

      // Session files are timestamped at their source. Do not allow a delayed
      // heartbeat to replace newer session content already received.
      if (p.sessionUpdatedAt != null) {
        // Previous handoff BEFORE the write — the changelog append below only
        // fires when the done text actually changed (heartbeats re-push the
        // same session every few minutes).
        const prev = await getProjectState(userId, p.tab).catch(() => null);
        const updated = await persistProjectSessionIfNewer({
          projectKey: p.tab,
          userId,
          workspaceId:
            typeof p.workspaceId === "string" && p.workspaceId.trim()
              ? p.workspaceId.trim()
              : undefined,
          tabName: p.tab,
          sessionUpdatedAt: new Date(p.sessionUpdatedAt * 1000),
          ...(p.sessionStatus !== undefined && { sessionStatus: p.sessionStatus }),
          ...(p.sessionDone !== undefined && { sessionDone: p.sessionDone }),
          ...(p.sessionNext !== undefined && { sessionNext: p.sessionNext }),
          ...(p.sessionTests !== undefined && { sessionTests: p.sessionTests }),
          ...(p.sessionTodos !== undefined && { sessionTodos: p.sessionTodos }),
          ...(p.sessionHealth !== undefined && { sessionHealth: p.sessionHealth }),
          ...(p.sessionTsc !== undefined && { sessionTsc: p.sessionTsc }),
          ...(p.sessionLint !== undefined && { sessionLint: p.sessionLint }),
          ...(p.sessionCommit !== undefined && { sessionCommit: p.sessionCommit }),
          ...(p.sessionBlockReason !== undefined && { sessionBlockReason: p.sessionBlockReason }),
          ...(p.sessionNoOpCount !== undefined && { sessionNoOpCount: p.sessionNoOpCount }),
        }).catch((err) => {
          console.error("[runtime-state] session write failed:", err);
          return null;
        });
        // Changelog + OrangeCat promote for a NEW handoff — this route is the
        // ONLY ingestion point for cloud-executed sessions; without this the
        // devLog (and the OC wall) only ever heard about laptop sessions.
        if (updated && prev) {
          await recordSessionHandoffChangelog(userId, {
            projectId: prev.projectId,
            tab: p.tab,
            dateMs: p.sessionUpdatedAt * 1000,
            previousDone: prev.sessionDone,
            done: p.sessionDone,
            next: p.sessionNext,
            tests: p.sessionTests,
            todos: p.sessionTodos,
            health: p.sessionHealth,
          }).catch((err) => console.error("[runtime-state] changelog append failed:", err));
        }
        if (p.sessionStatus?.toLowerCase() === SESSION_STATUS.READY) {
          await keepHandoff(userId, p, p.sessionUpdatedAt);
        }
        // A READY handoff is the run's completion signal. Attempt the close on
        // every heartbeat, even when this exact handoff was already persisted:
        // the first close can be interrupted after persistence (deploy/restart,
        // transient judge failure), and `updated` is then false forever. The
        // close seam is deliberately idempotent and verifies delivery,
        // freshness, and finishedAt before changing anything.
        if (p.sessionStatus?.toLowerCase() === SESSION_STATUS.READY) {
          void closeOpenRunsForProject(userId, p.tab).catch((err) =>
            console.error("[runtime-state] run close from handoff failed:", err),
          );
        }
      }
    }),
  );

  emitStateChanged(userId);

  // Keep the local hook transport mirror warm independently of the UI.
  if (isRuntimeAvailable()) {
    try {
      const states = await getProjectStatesByUserId(userId);
      for (const s of states) {
        writePromptQueueMirror(s.projectKey, s.promptQueue);
      }
    } catch (err) {
      console.error("[runtime-state] queue mirror sync failed:", err);
    }
  }

  return NextResponse.json({
    ok: true,
    count: projects.length,
    ...(limits ? { limits } : {}),
    ...queued,
  });
}
