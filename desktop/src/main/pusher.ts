/**
 * Loki Desktop runtime-state pusher.
 *
 * The cloud control plane shows "Local daemon offline" until somebody POSTs
 * to /api/control/runtime-state with this user's bearer token. v0.4.0 — v0.4.3
 * shipped the poller (cloud → local commands) but not the pusher (local →
 * cloud heartbeat), so the web UI rendered the daemon as offline even when
 * Loki Desktop was running and the poller was happily long-polling. Dispatch
 * still worked, but the user couldn't tell the daemon was alive.
 *
 * This pusher fixes that. At the cadence of lib/capacity/cadence it sends:
 *   - openTabs: live list of owned-PTY tab names (so /control's per-project
 *     "tab open" badges stay accurate)
 *   - projects: empty array (per-project session details are written by
 *     the embedded watcher to its own table; this pusher only signals
 *     daemon presence)
 *   - observedAt: ms epoch
 *
 * On 401/403 we stop — token is invalid and retrying is pointless until the
 * user pastes a new one (which calls restartPusher via the same hook the
 * poller uses). A heartbeat that did not arrive is sent again within seconds
 * (RUNNER_PUSH_RETRY_MS). Waiting for the next tick instead showed a working
 * computer as offline for minutes, and an offline computer cannot be opened.
 *
 * Why not piggyback on the poller? Conceptual: poller is reactive (waits for
 * commands), pusher is active (announces presence). Coupling them means a
 * dispatch-light user with no queued work would never push because the
 * poller blocks on the long-poll for 25s at a time, and during that block
 * the pusher's 30s cadence would slip. Two timers, two responsibilities.
 */

import { withEngineResets } from './engine-resets'
import { applyMachineLimits } from './runner-limits'
import { readAdmit, readCapacity } from './capacity'
import { createAdmitTracker, createHeartbeatSchedule } from '@/lib/capacity/cadence'
import type { CapacitySnapshot } from '@/lib/capacity/schema'
import { withToolUpdates } from './tool-updates'
import { readMachineInfo } from './machine-info'
import { machineId } from './machine-id'
import { boxMemory } from './session-ends'
import { baseOf, branchOf } from '@/lib/agent-execution/git-branch'
import { isServerRunner, SERVER_ROLE } from '@/lib/machines/server-role'
import { watchWorkQueue } from './work-queue'
import { watchSessionSettings } from './session-settings-watch'
import { readdirSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { APP_URL } from '@/config/brand'
import { readPowerSource } from './power-source'
import { readLocalGitState } from './git-state'
import { isHealCheckTab } from '@/lib/heal-check'
import { RUNNER_ADMIT_WATCH_MS } from '@/lib/constants/runner'
import { parseProjectsConf, resolveEffectiveTab } from '@/lib/agent-config'
import { getAgentProcesses, readFastState } from '@/lib/control-fast-state'
import { listAgentRegistry } from '@/lib/agent-registry'
import { noteRefusals, unknownCommands } from '@/lib/agents/command-lists'
import { probeProviderInventory, usableAgents, type ProviderInventoryEntry } from '@/lib/agents/provider-inventory'
import type { PaneRecord } from '@/db/schema/runtime-snapshots'
import { loadToken, clearToken, isDevBaseOverride } from './token-store'
import {
  isPtyBacked,
  listPtyTabs,
  peekPtyBuffer,
  ptyAgentForTab,
  ptyAtLimit,
  ptyDirForTab,
  ptyKeptOpen,
  startChecksOf,
  ptyHasUnsentInput,
  ptyLastOutputAt,
  ptyStartedForTab,
  runnerWorkspaceId,
  adoptPtySettings,
  openAgentSessions,
} from './pty-runtime'
import { asksForPin, detectSessionWaiting } from '@/lib/agents/session-steering'
import { ASKING_LOOK_MS, createAskingWatch } from '@/lib/session-waiting-events'
import { readHeavyLock, readHeavyLockWaiters, readParentPids, sessionLiveness } from './session-liveness'
import { orderTabTools, tabByFolder, toolSeenIn, unseenSessions } from '@/lib/pane-tabs'
import { HOME_TAB, isHomeTab, isPersonTab } from '@/lib/home-terminal'
import { homeLetGo } from './home-terminal'
import { onCaptureReadinessChange } from './capture-probe'
import { fleetSessionsDir, legacyClaudeSessionsDir } from '@/lib/session-paths'

// Runner version is reported in the runtime-state heartbeat. The desktop sets
// LOKI_RUNNER_VERSION from app.getVersion() inside app.whenReady() (so
// this module stays Electron-free and importable by the headless box-runner);
// the box-runner derives it from its deployed package at startup.
// Read lazily so hosts that set the version after this module is imported
// still win over a stale value. Both failure modes were observed: every
// packaged desktop reported "dev" (whenReady runs after the static import),
// and the box unit carried a hardcoded box-0.8.9 for three releases — both
// because this was a load-time const.
const runnerVersion = (): string => process.env.LOKI_RUNNER_VERSION ?? 'dev'


// Steady state is one heartbeat every five minutes (RUNNER_HEARTBEAT_MS, from
// which the web's offline threshold is derived) plus pushNow() per real event;
// every 30 s while work waits for this machine, and within seconds after one
// that did not arrive (lib/capacity/cadence).

const BASE_URL = (process.env.LOKI_WEB_URL || '').trim() || APP_URL

// When THIS process started — captured once, at module load. Every agent PTY
// this runner owns lives and dies with the process, so a boot time newer than
// a run's last session event is proof that session is gone. The server closes
// those runs from it instead of leaving them "waiting" for the hourly reaper
// (src/lib/orchestration/runner-restart.ts).
const BOOTED_AT = Date.now()

let stopped = false
let started = false

const schedule = createHeartbeatSchedule(() => void pushNow())
const admitTracker = createAdmitTracker(() => void pushNow())
let admitWatch: NodeJS.Timeout | null = null
/** A session that begins to ask its person something is said at once (R39). */
const askingWatch = createAskingWatch(() => void pushNow())
let askingLook: NodeJS.Timeout | null = null
/** Starts waiting for this machine, as the server last said; null: not told. */
let queuedHere: number | null = null

/** The snapshot, or nothing: it never costs the heartbeat. */
async function capacityNow(
  id: string,
  machine: Awaited<ReturnType<typeof readMachineInfo>>,
  inventory: ProviderInventoryEntry[] | undefined,
): Promise<CapacitySnapshot | undefined> {
  try {
    const capacity = await readCapacity({ machineId: id, machine, inventory, queuedHere })
    admitTracker.sent(capacity.admit)
    return capacity
  } catch (err) {
    console.warn('[pusher] capacity snapshot failed:', (err as Error).message)
    return undefined
  }
}

/**
 * Sends the heartbeat. The answer is whether it was LOST: the request did not
 * arrive, or the server could not take it just now. Only then does the next
 * one follow soon (RUNNER_PUSH_RETRY_MS). Nothing to send, a rejected token
 * and a request the server refuses as wrong are not lost: asking again in five
 * seconds would get the same answer.
 */
async function pushOnce(): Promise<boolean> {
  const token = loadToken()
  if (!token) return false

  let openTabs: string[] = []
  let projects: ReturnType<typeof buildProjectRuntimePayload> = []
  let installedAgents: string[] = []
  let providerInventory: ProviderInventoryEntry[] | undefined
  let panes: PaneRecord[] = []
  // "Open tabs" = tabs backed by a live owned PTY. Nothing else hosts an agent
  // on this runner, so nothing else is a tab.
  try {
    openTabs = listPtyTabs().filter((tab) => !isHealCheckTab(tab))
  } catch { /* executor not ready — push an empty list so presence still lands */ }
  try {
    installedAgents = listAgentRegistry()
      .filter((entry) => entry.available)
      .map((entry) => entry.id)
    // Failover reads installedAgents. Narrow it by the measured inventory:
    // an agent with no credential, or whose last real probe failed (for a
    // reason other than quota), is not somewhere to send work.
    try {
      const channel = (process.env.LOKI_RUNNER_PRESENCE_CHANNEL ?? 'local').trim() === 'cloud' ? 'cloud' : 'local'
      const looking = probeProviderInventory(channel).then((found) => (lastInventory = found))
      // Each AI tool is asked in turn, and one that hangs held the whole report
      // back: a session just opened was missing from the list until it answered.
      looking.catch(() => undefined)
      providerInventory = lastInventory.length
        ? await Promise.race([
            looking,
            new Promise<ProviderInventoryEntry[]>((r) => setTimeout(() => r(lastInventory), INVENTORY_WAIT_MS)),
          ])
        : await looking
      const usable = new Set(usableAgents(providerInventory))
      const known = new Set(providerInventory.map((e) => e.id))
      installedAgents = installedAgents.filter((id) => !known.has(id) || usable.has(id))
    } catch (err) {
      console.warn('[pusher] provider inventory failed:', (err as Error).message)
    }
    projects = buildProjectRuntimePayload(openTabs)
    panes = buildPaneTopology(openTabs)
  } catch (err) {
    // Rich project state is best-effort. Keep the openTabs heartbeat flowing
    // so the web UI can still show the daemon as connected.
    console.warn('[pusher] project runtime snapshot failed:', (err as Error).message)
  }

  // Deliberately outside the try above: a power probe must not be able to take
  // the project payload down with it, and readPowerSource never throws anyway.
  const powerSource = readPowerSource()
  const machine = await readMachineInfo()
  const id = machineId()
  // The same list the admit watch reads, so the two cannot answer differently.
  const capacity = await capacityNow(id, machine, lastInventory.length ? lastInventory : undefined)

  // A scan runs off the heartbeat and only completed reports are sent.
  let gitState: ReturnType<typeof readLocalGitState> = null
  try {
    gitState = readLocalGitState(
      projectEntries(withSealedAgents(getAgentProcesses(listAgentRegistry()))),
    )
  } catch {
    // If project discovery fails, the rest of the heartbeat still goes out.
  }

  try {
    const resp = await fetch(`${BASE_URL}/api/control/runtime-state`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(await import('./machine-id')).machineHeaders(),
      },
      body: JSON.stringify({
        // The home terminal stays listed while its client is let go for lack
        // of a viewer: the page that shows it keeps its place, and a
        // returning viewer brings it back (home-terminal).
        openTabs:
          homeLetGo() && !openTabs.some((tab) => isHomeTab(tab)) ? [...openTabs, HOME_TAB] : openTabs,
        installedAgents,
        providerInventory: providerInventory && withToolUpdates(withEngineResets(providerInventory)),
        projects,
        panes,
        runnerVersion: runnerVersion(),
        bootedAt: BOOTED_AT,
        // Rides the heartbeat so it expires with it: a stale "ac" must never
        // vouch for a laptop that has since gone to sleep. Omitted entirely
        // when undeterminable — the server reads absence as UNKNOWN, and
        // routing only ever acts on positive knowledge.
        ...(powerSource ? { powerSource } : {}),
        ...(machine
          ? { machine: { ...machine, screen: (await import('./screen-capability')).screenCapability() } }
          : {}),
        // Which machine this is (R914). A server that predates it ignores the field.
        machineId: id,
        ...(capacity ? { capacity } : {}),
        ...(isServerRunner() ? { role: SERVER_ROLE } : {}),
        ...(gitState ? { gitState } : {}),
        observedAt: Date.now(),
      }),
      // Bound the push. Without this, a single hung runtime-state request never
      // resolves → pushOnce never returns → the heartbeat silently dies and the
      // dashboard freezes on stale state (agents stop appearing). Same lesson as
      // the command ack: every runner→cloud fetch must be time-boxed.
      signal: AbortSignal.timeout(12_000),
    })
    if (resp.status === 401 || resp.status === 403) {
      // Token is dead — the server doesn't recognize it. Delete the file
      // so FleetRunnerAutoMint can mint a fresh one next time /control loads
      // (its bail check is "if (existing) return", which used to keep the
      // user stuck with a permanently-rejected token).
      // Dev/preview instances must not delete the SHARED token on 401 — that
      // would log out the production runner sharing this file. See poller.ts.
      if (isDevBaseOverride()) {
        console.warn(`[pusher] runtime-state token rejected against dev override ${BASE_URL}; NOT clearing the shared production token`)
      } else {
        console.warn('[pusher] runtime-state token rejected; clearing stale token + stopping pusher')
        clearToken()
      }
      stopPusher()
      return false
    }
    if (!resp.ok) {
      console.warn(`[pusher] runtime-state POST ${resp.status}`)
      // The server is busy, restarting or behind a proxy that gave up: the
      // heartbeat is lost. Any other refusal would repeat itself.
      return resp.status >= 500 || resp.status === 429 || resp.status === 408
    }
    const answer = (await resp.json().catch(() => null)) as {
      limits?: unknown
      queued_for_machine?: unknown
    } | null
    if (answer?.limits) applyMachineLimits(answer.limits)
    if (typeof answer?.queued_for_machine === 'number') queuedHere = answer.queued_for_machine
    return false
  } catch (err) {
    // Network blip, DNS failure, a request that ran into its time limit: lost.
    console.warn('[pusher] runtime-state push failed:', (err as Error).message)
    return true
  }
}

type ProjectRuntimePayload = {
  tab: string
  workspaceId?: string
  observedAt: number
  agentRunning: boolean
  tabOpen: boolean
  activeAgents: string[]
  currentPromptKey?: string | null
  currentPromptLabel?: string | null
  currentPromptStartedAt?: number | null
  readyAt?: number | null
  lockAt?: number | null
  closingAt?: number | null
  closedAt?: number | null
  sessionDone?: string
  sessionStatus?: string
  sessionNext?: string
  sessionTests?: string
  sessionTodos?: string
  sessionHealth?: string
  /** Structured loop-control fields written by the agent itself. See
   *  src/lib/orchestration/contract.ts and the OC 2026-06-08 incident.
   *  Sourced from `block-reason:` and `no-op-count:` lines in session.md;
   *  optional because pre-2026-06-08 sessions don't emit them. */
  sessionBlockReason?: string
  sessionNoOpCount?: number
  sessionUpdatedAt?: number | null
}

/**
 * Build the per-pane topology: for every live agent process, emit one
 * PaneRecord naming the tab it belongs to and the agent CLI running in it.
 * This is what lets the UI label a tab "claude" vs "grok" instead of guessing.
 * paneIndex is the array position within the tab — stable for sort but doesn't
 * correspond to any terminal's pane index (there is no multiplexer; panes are
 * panes with no cwd or command, so there is nothing cheaper to read).
 * Stable order is the contract.
 *
 * Tab resolution walks two sources, in order:
 *   1. agent-projects.conf, which names the tab for a dir explicitly.
 *   2. the process's own cwd basename — because conf is a LEGACY laptop
 *      dotfile. The headless box never had one (it clones on demand), and
 *      laptops have stopped maintaining it, so a conf-only walk emitted ZERO
 *      panes on both channels and the agent badge could never populate. This
 *      is the same trap projectEntries() below already learned; the running
 *      processes are the ground truth this payload exists to report.
 *
 * A process we cannot tie to an open tab by either is dropped.
 * Emitting a guess would be worse than emitting nothing: the UI would
 * confidently name the wrong agent.
 */
function buildPaneTopology(openTabs: string[]): PaneRecord[] {
  const registry = listAgentRegistry()
  const agentProcesses = withSealedAgents(getAgentProcesses(registry))
  const conf = parseProjectsConf()

  const parents = readParentPids()
  const lock = readHeavyLock()
  const waiters = readHeavyLockWaiters()
  const byTab = new Map<string, typeof agentProcesses>()
  // Where Loki started each session: a session in a worktree is found by its
  // folder, whose name is not the tab's.
  const tabByDir = tabByFolder(openTabs, ptyDirForTab)
  for (const p of agentProcesses) {
    const confEntry = conf.find(({ dir }) => p.cwd === dir || p.cwd.startsWith(`${dir}/`))
    const rawTab = tabByDir.get(p.cwd) ?? confEntry?.tab ?? (p.cwd.split('/').filter(Boolean).pop() ?? p.cwd)
    const resolvedTab = resolveEffectiveTab(rawTab, openTabs)
    const openTab = openTabs.find((t) => t.toLowerCase() === resolvedTab.toLowerCase())
    if (!openTab) continue
    // Key on the tab name as the UI knows it, so records join cleanly.
    const list = byTab.get(openTab) ?? []
    list.push(p)
    byTab.set(openTab, list)
  }

  const records: PaneRecord[] = []
  for (const [tab, matches] of byTab) {
    // The tool Loki started here, while its terminal is open.
    const tool = isPtyBacked(tab) ? ptyAgentForTab(tab) : null
    const dir = ptyDirForTab(tab)
    orderTabTools(matches, tool && dir ? { agentId: tool, cwd: dir } : null).forEach((p, i) => {
      records.push({
        tab,
        paneIndex: i,
        agentCli: p.agentId,
        cwd: p.cwd,
        // The first pane is the session Loki started in this tab.
        ...(i === 0 ? sessionFacts(tab, p.agentId, p.pid, parents, lock, waiters) : {}),
      })
    })
  }
  // An open session whose process this machine cannot see (sealed, or just
  // starting) is still the AI tool Loki started there. Without its record the
  // list showed a nameless "Loki · Ready" (R103).
  const seen = (tab: string) => byTab.has(tab) || isPersonTab(tab)
  for (const s of unseenSessions({ openTabs, seen, folderOf: ptyDirForTab, toolOf: ptyAgentForTab })) {
    records.push({ ...s, paneIndex: 0, ...sessionFacts(s.tab, s.agentCli, 0, parents, lock, waiters) })
  }
  return records
}

/** The tools as last looked at, for what a session's tool can do. */
/** How long a report waits for the AI tools before it goes out with the last answer. */
const INVENTORY_WAIT_MS = 4_000
let lastInventory: ProviderInventoryEntry[] = []

/** What a session's screen asks its person, or 'limit' when its tool has no usage left. */
function waitingOf(tab: string, agentId: string) {
  return detectSessionWaiting(agentId, peekPtyBuffer(tab)?.slice(-6000)) ?? (ptyAtLimit(tab) ? 'limit' : null)
}

/**
 * What the runner knows about the session in a tab: what it was started with,
 * why its screen waits, when it last printed and what it still runs. Words
 * and times only — the screen's text never leaves in a heartbeat.
 */
function sessionFacts(
  tab: string,
  agentId: string,
  pid: number,
  parents: ReadonlyMap<number, number>,
  lock: ReturnType<typeof readHeavyLock>,
  waiters: ReturnType<typeof readHeavyLockWaiters>,
): Partial<PaneRecord> {
  if (!isPtyBacked(tab)) return {}
  const started = ptyStartedForTab(tab)
  const waiting = waitingOf(tab, agentId)
  const waitingSince = waiting ? askingWatch.since(tab, waiting) : null
  const lastOutput = ptyLastOutputAt(tab)
  const branch = branchOf(ptyDirForTab(tab))
  const base = baseOf(ptyDirForTab(tab))
  const tool = lastInventory.find((e) => e.id === agentId)
  noteRefusals(agentId, tool?.version ?? null, peekPtyBuffer(tab)?.slice(-3000) ?? '')
  const checks = startChecksOf(tab)
  const unknown = tool?.commands?.listed
    ? tool.commands.unknown
    : unknownCommands(agentId, tool?.version ?? null, null)
  return {
    ...(branch ? { branch } : {}),
    ...(base ? { baseBranch: base } : {}),
    ...(boxMemory(tab) ? { memory: boxMemory(tab)! } : {}),
    ...(unknown.length ? { unknownCommands: unknown } : {}),
    ...(checks?.shell ? { shellCheck: checks.shell } : {}),
    ...(checks?.temporaryFolder ? { temporaryFolder: true } : {}),
    ...(checks?.connectors ? { connectors: checks.connectors } : {}),
    unsentInput: ptyHasUnsentInput(tab),
    ...(started?.permission ? { permission: started.permission } : {}),
    ...(started?.model ? { model: started.model } : {}),
    ...(started?.effort ? { effort: started.effort } : {}),
    ...(started?.name ? { label: started.name } : {}),
    ...(started?.sessionId ? { sessionId: started.sessionId } : {}),
    ...(waiting ? { waiting } : {}),
    ...(waiting === 'sign_in' && asksForPin(peekPtyBuffer(tab)?.slice(-6000)) ? { needsPin: true } : {}),
    ...(waitingSince ? { waitingSince: new Date(waitingSince).toISOString() } : {}),
    ...(lastOutput ? { lastOutputAt: new Date(lastOutput).toISOString() } : {}),
    ...sessionLiveness(tab, pid, parents, lock, waiters),
    // Loki put off closing it (it is at the lock, or holds unshipped work).
    ...(ptyKeptOpen(tab) ? { keptOpen: ptyKeptOpen(tab)! } : {}),
  }
}

/**
 * Project registry for the runtime payload. The desktop reads the user's
 * claude-projects.conf; the HEADLESS BOX has no such dotfile — it clones
 * repos on demand (box-prepare) under a dev root. With an empty conf the
 * pusher used to push ZERO project entries, so project_states was only ever
 * fed by the laptop runner: when the laptop slept, the cloud UI froze on a
 * days-old snapshot while real PTY agents ran unseen (2026-07-02 incident).
 * Fallback: derive {tab, dir} from the agent processes actually running —
 * the PTYs are the ground truth the payload exists to report.
 *
 * Session-handoff merge (2026-07-14): process-derived entries vanish the moment
 * the agent EXITS — which is exactly when its final `status: ready` handoff is
 * written. On the conf-less box the finished project dropped out of the payload
 * before its handoff was ever pushed, so runs never closed and the reaper
 * stamped every completed autopilot run `timeout` (14 days, zero recorded
 * successes). A project with a session handoff on disk is therefore always
 * included, agent running or not.
 */
/** Map a process cwd inside a `.claude/worktrees/<name>` checkout back to the
 *  repo root that owns it. A worktree is an execution detail of its project,
 *  never a project of its own. */
function resolveProjectRoot(cwd: string): string {
  const marker = '/.claude/worktrees/'
  const i = cwd.indexOf(marker)
  return i === -1 ? cwd : cwd.slice(0, i)
}

function projectEntries(agentProcesses: ReturnType<typeof getAgentProcesses>): { tab: string; dir: string }[] {
  const seen = new Set<string>()
  const out: { tab: string; dir: string }[] = []
  const add = (tab: string, dir: string) => {
    if (!tab || seen.has(tab.toLowerCase())) return
    seen.add(tab.toLowerCase())
    out.push({ tab, dir })
  }
  for (const entry of parseProjectsConf()) add(entry.tab, entry.dir)
  // Sessions auto-enter isolated worktrees (<repo>/.claude/worktrees/<name>),
  // so a process's cwd basename is the WORKTREE name, not the project. Keying
  // by it pushed ghost rows ("control-truth") while the real project's row
  // froze and expired — loki read "Not running" with an agent actively
  // working in it (2026-08-13). Resolve the repo root before deriving the tab.
  for (const p of agentProcesses) {
    const root = resolveProjectRoot(p.cwd)
    add(root.split('/').filter(Boolean).pop() ?? root, root)
  }
  // Projects whose agent already exited but whose handoff awaits pushing.
  // parseSession reads by tab name, so the dir here is only used for process
  // matching — the dev-root convention path is correct on both box and laptop,
  // and for an exited agent nothing matches it, which is the truth.
  for (const sessionsDir of [fleetSessionsDir(), legacyClaudeSessionsDir()]) {
    try {
      for (const f of readdirSync(sessionsDir)) {
        if (!f.endsWith('.md')) continue
        const tab = f.slice(0, -3)
        add(tab, join(homedir(), 'dev', tab))
      }
    } catch { /* no sessions dir yet — nothing to merge */ }
  }
  return out
}

function buildProjectRuntimePayload(openTabs: string[]): ProjectRuntimePayload[] {
  const agentRegistry = listAgentRegistry()
  const agentProcesses = withSealedAgents(getAgentProcesses(agentRegistry))
  const projects = projectEntries(agentProcesses).map(({ tab, dir }) => {
    const resolvedTab = resolveEffectiveTab(tab, openTabs)
    const projectProcesses = agentProcesses.filter((p) => p.cwd === dir || p.cwd.startsWith(`${dir}/`))
    const activeAgents = [...new Set(projectProcesses.map((p) => p.agentId))]
    const agentId = activeAgents[0]
    const registryEntry = agentId ? agentRegistry.find((entry) => entry.id === agentId) : null
    return {
      canonicalTab: tab,
      tab: resolvedTab,
      dir,
      activeAgents,
      sessionLifecycleSignals: projectProcesses.length > 0
        ? projectProcesses.some((p) => p.sessionLifecycleSignals)
        : registryEntry?.capabilities.sessionLifecycleSignals ?? true,
      tabOpen: openTabs.some((openTab) => openTab.toLowerCase() === resolvedTab.toLowerCase()),
    }
  })
  const agentCwds = agentProcesses.map((p) => p.cwd)
  const observedAt = Date.now()
  return readFastState(projects, agentCwds).map((state, index) => ({
    tab: projects[index]?.canonicalTab ?? state.tab,
    workspaceId: runnerWorkspaceId(projects[index]?.canonicalTab ?? state.tab),
    observedAt,
    agentRunning: state.agentRunning,
    tabOpen: state.tabOpen,
    activeAgents: state.activeAgents,
    currentPromptKey: state.currentPrompt?.key ?? null,
    currentPromptLabel: state.currentPrompt?.label ?? null,
    currentPromptStartedAt: state.currentPrompt?.startedAt ?? null,
    readyAt: state.readyAt,
    lockAt: state.lockAt,
    closingAt: state.closingAt,
    closedAt: state.closedAt,
    sessionStatus: state.session?.status,
    sessionDone: state.session?.done,
    sessionNext: state.session?.next,
    sessionTests: state.session?.tests,
    sessionTodos: state.session?.todos,
    sessionHealth: state.session?.health,
    sessionTsc: state.session?.tsc,
    sessionLint: state.session?.lint,
    sessionCommit: state.session?.commit,
    sessionBlockReason: state.session?.blockReason,
    sessionNoOpCount: state.session?.noOpCount,
    sessionUpdatedAt: state.session?.mtime ? Math.floor(state.session.mtime / 1000) : null,
  }))
}

/**
 * Start the runtime-state pusher. Idempotent — calling while already running
 * is a no-op. Fires once immediately (so the daemon shows online within
 * seconds of launch), then on the schedule.
 */
export function startPusher(): void {
  if (started) return
  started = true
  stopped = false
  // Fire-and-forget: don't await on launch so we don't delay the rest of
  // whenReady. Subsequent pushes are also fire-and-forget.
  void pushNow()
  admitWatch = setInterval(() => {
    void readAdmit(lastInventory.length ? lastInventory : undefined)
      .then((admit) => admitTracker.observe(admit))
      .catch((err) => console.warn('[pusher] admit check failed:', (err as Error).message))
  }, RUNNER_ADMIT_WATCH_MS)
  askingLook = setInterval(() => {
    const open = openAgentSessions().map((s) => ({ tab: s.tab, reason: waitingOf(s.tab, s.agent) }))
    askingWatch.look(open, Date.now())
  }, ASKING_LOOK_MS)
  // The check queue changes between heartbeats; say so within seconds.
  stopWorkWatch = watchWorkQueue(() => void pushNow())
  // So does a session whose model was changed in it.
  stopSettingsWatch = watchSessionSettings(openAgentSessions, (tab, settings) => {
    if (adoptPtySettings(tab, settings)) void pushNow()
  })
  // And so does whether this computer can show its screen: a part installed
  // a moment ago counts now, not at the report after next.
  stopCaptureWatch = onCaptureReadinessChange(() => void pushNow())
}

let stopWorkWatch: () => void = () => {}
let stopSettingsWatch: () => void = () => {}
let stopCaptureWatch: () => void = () => {}

export function stopPusher(): void {
  stopped = true
  stopWorkWatch()
  stopSettingsWatch()
  stopCaptureWatch()
  started = false
  schedule.stop()
  if (admitWatch) clearInterval(admitWatch)
  admitWatch = null
  if (askingLook) clearInterval(askingLook)
  askingLook = null
}

/**
 * Force an immediate push outside the heartbeat schedule. Called when
 * a local event occurred that the cloud should learn about NOW — e.g.,
 * an agent went idle (worker.idle from the embedded watcher), a Zellij
 * tab opened or closed, or a deep-link auth just landed a new token.
 *
 * Coalesced via a tiny lock: if a push is already in-flight, the next
 * call skips. The next event after the in-flight one finishes triggers
 * a fresh push. This stops a burst (e.g., three handoffs in two seconds)
 * from queuing three round-trips to the cloud — one is enough because
 * the payload sends the whole openTabs list anyway.
 */
let pushNowInFlight = false
let pushNowAgain = false
/** Heartbeats in a row that did not arrive; decides how soon the next one goes. */
let pushesLost = 0
export async function pushNow(): Promise<void> {
  if (stopped) return
  // A request during a push is not dropped: that push read the state before
  // this change, so one more follows it. Dropped, a session started two
  // seconds after another waited for the next heartbeat — minutes — before
  // the Terminal could show it (walk, 7 Dec 2026).
  if (pushNowInFlight) {
    pushNowAgain = true
    return
  }
  pushNowInFlight = true
  try {
    do {
      pushNowAgain = false
      pushesLost = (await pushOnce()) ? pushesLost + 1 : 0
    } while (pushNowAgain && !stopped)
  } finally {
    pushNowInFlight = false
    if (!stopped && started) schedule.arm(queuedHere, pushesLost)
  }
}

/** Called when a new token is saved (paste flow, deep-link auth). */
export function restartPusher(): void {
  stopPusher()
  startPusher()
}

/**
 * A sealed build's agent runs inside gVisor, where the host's /proc scan never
 * sees it — so Control said "0 working" and the project page "Queued for a
 * builder" while Antigravity worked (2026-10-21). The runner owns those PTYs;
 * count each live one as that tab's agent in its launch directory.
 */
function withSealedAgents(found: ReturnType<typeof getAgentProcesses>): ReturnType<typeof getAgentProcesses> {
  if (process.env.LOKI_EXECUTOR !== 'sandbox') return found
  const out = [...found]
  for (const tab of listPtyTabs()) {
    if (isHealCheckTab(tab)) continue
    const dir = ptyDirForTab(tab)
    const agent = ptyAgentForTab(tab)
    if (!dir || !agent) continue
    // The same tool, seen: counted already. Another tool in its folder is not it.
    if (toolSeenIn(out, { agentId: agent, cwd: dir })) continue
    out.push({ agentId: agent, cwd: dir, sessionLifecycleSignals: false, pid: 0 })
  }
  return out
}
