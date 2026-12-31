/**
 * Loki Desktop main-process poller.
 *
 * Long-polls the Loki control plane for commands queued by the web
 * (`pending_commands` rows from `executeInject`'s remote branch) and executes
 * them locally into the agent's owned PTY.
 * This is the cable that closes the loop: a user dispatches from any browser
 * or phone, the row lands in Postgres, this poller drains it in <1s, the prompt
 * fires into the user's Zellij pane.
 *
 * Protocol (already proven by scripts/loki-daemon.sh):
 *   GET   /api/control/commands?wait=25   →  { command: { id, type, payload } | null }
 *   PATCH /api/control/commands/<id>      ←  { ok: boolean, error?, text? }
 *
 * Auth: Bearer <token> where <token> is the ck_… string created from
 * Settings → Agent tokens (and saved here at ~/.config/loki/loki-desktop-token).
 *
 * The desktop poller handles the same core command set as the bash daemon:
 * inject, focus/close tab, launch/switch agent, auto-continue, and install
 * CLI. This is what makes the hosted web app and phone UI a real remote for
 * the local Zellij workspace instead of just an inject-only transport.
 */

import { BuilderFullError } from '@/lib/agent-session-limit'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { APP_URL } from '@/config/brand'
import { APP_SLUG } from '@/config/brand'
import { startPeek, stopPeek } from './peek-streamer'
import { authFailureMessage, claudeReportedCapacityWall, detectAuthFailure } from './agent-auth'
import { startRunProgress } from './run-progress'
import { getAgentInstallCommand, listAgentRegistry, type AgentOption } from '@/lib/agent-registry'
import { executor } from '@/lib/agent-execution'
import { SESSION_KEEP_LINE } from '@/lib/session-keep'
import { savedWorkLine, saveWorkToBranch } from '@/lib/agent-execution/save-work'
import { sendWork } from '@/lib/agent-execution/send-work'
import { resolveRunnerWorkspaceDir, workspaceReferenceKey } from '@/lib/agent-execution/box-workspace-path'
import {
  readClaudeLiveSessions,
  claudeLiveSessionForDir,
  claudeDialogOpen,
} from '@/lib/control-fast-state'
import {
  runnerWorkspaceId,
  isPtyBacked,
  launchAgentPty,
  injectPty,
  isPtyBusy,
  ptyStartedForTab,
  waitForPtyOutput,
  waitForAgentComposer,
  explainPtyDispatchFailure,
  detectPtyCapacityFailure,
  startPtyOutputCapture,
  ptyAgentForTab,
  shouldReplacePtyAgent,
  terminatePty,
  autoClosePty,
  waitForPtyReady,
  peekPtyBuffer,
  writeRawKey,
  resizePty,
  listPtyTabs,
  ptyDirForTab,
} from './pty-runtime'
import { handoffFolder, takeOverSession } from './session-handoff'
import { laneAdmission } from './lane-census'
import { injectPickupMs } from '@/lib/inject-pickup'
import { pushNow } from './pusher'
import { machineHeaders, machineId } from './machine-id'
import { makeOwnFolder } from './own-folder'
import { isServerRunner, SERVER_ROLE } from '@/lib/machines/server-role'
import { forgetHomeLetGo, noteHomeSize, openHomePty } from './home-terminal'
import { trackRunUsage } from './usage-reporter'
import { resolveRunnerPresenceChannel, startBridgeSubscriber } from './bridge-subscriber'
import { deliverRawKey, dropShellKey, keepShellKey, shellTabSealed } from './shell-key-lane'
import {
  WORKTREE_DISPATCH_ENABLED,
  ensureWorktreeWorkspace,
  existingWorktree,
  existingWorktreeWorkspace,
  isSessionWorktree,
  pruneWorktrees,
  primaryCheckoutOf,
  laneRulesNote, worktreePromptNote,
} from '@/lib/agent-execution/worktree-workspace'

/** Leads the error of a model change that waits for the session to go idle;
 *  the cloud holds the command in the queue and tries it again. */
export const NEXT_IDLE_MARK = 'next-idle'

/** Leads the error of a resume that found nothing to resume; the cloud reads
 *  it as the 409 `session-ended` (lib/session-ended SESSION_ENDED_CODE). */
const SESSION_ENDED_MARK = 'session-ended'
import { dispatchLaunchDir, laneLaunchDir } from './lane-workspace'
import { baseProjectKey, isDerivedRunTab, runLaneOfTab, WORKTREE_GONE } from '@/lib/run-tab'
import { PROJECT_DEFAULT_BASE } from '@/lib/project-default-base'
import { materializeImages } from '@/lib/agent-attachments-fs'
import { newestLog, readRange } from './transcript-streamer'
import { newTranscriptState, reduceTranscriptLine, type TranscriptItem } from '@/lib/claude-transcript'
import { transcriptShowsPrompt } from '@/lib/prompt-evidence'

/** Commands that change the open-tab / agent set → trigger an immediate
 *  runtime-state push so the UI reflects them in ~1s, not at the next heartbeat. */
const PUSH_AFTER = new Set(['launch_agent', 'dispatch', 'switch_agent', 'close_tab', 'open_shell'])
import { validateCommand } from './command-validator'
import { openShellPty } from './shell-runtime'
import { loadToken, clearToken, isDevBaseOverride } from './token-store'
import { fetchWorkspaceSource } from './workspace-source'
import { fleetSessionsDir } from '@/lib/session-paths'
import { FLEET_RUNNER_COMMAND_TYPES_PARAM } from '@/lib/pending-command-contract'
import { setPollAsker } from '@/lib/command-poll'
import {
  answered,
  goesOn,
  outOfHand,
  pollAsker,
  pollGoesOut,
  restUntilWake,
  runApart,
  takeInHand,
  waitsForAPerson,
  wakeCommandLoop,
} from './command-intake'
import { redactSecrets, redactedErrorText } from '@/lib/secret-redact'
import { isSameModel } from '@/lib/session-settings'

/** Where Claude (and our handoff parser) writes the per-tab session file.
 *  Used by post-flight verification: if the file's mtime advances within a
 *  few seconds of an inject, we know the agent received and reacted. */
const SESSIONS_DIR = fleetSessionsDir()


/** Worktree-per-agent bookkeeping (see @/lib/agent-execution/worktree-workspace).
 *  Tracks, per tab, the primary checkout and the dir the last dispatch actually
 *  launched in — so (a) verification (transcript lookup is cwd-keyed) follows
 *  the agent into its worktree, and (b) close_tab knows where to prune. Runner
 *  restart empties the map; the next dispatch re-prunes, so nothing leaks. */
const worktreeByTab = new Map<string, { primaryDir: string; launchDir: string }>()

/** This builder's own checkout of a project. The cloud builder keeps one under
 *  its dev root and clones on demand (LOKI_BOX_PREPARE); a laptop works in the
 *  directory it was given. Throws when the box can neither find nor clone it.
 *  For a lane it only fetches: the project's own session may be working in
 *  that checkout (ensureBoxWorkspace `pull`). */
async function builderCheckoutDir(
  projectKey: string,
  requestedDir: string,
  opts: { forLane?: boolean } = {},
): Promise<string> {
  if (requestedDir.startsWith('workspace:') && !workspaceReferenceKey(requestedDir)) {
    throw new Error('Invalid workspace reference.')
  }
  if (process.env.LOKI_BOX_PREPARE !== 'true' && !workspaceReferenceKey(requestedDir)) return requestedDir
  const { ensureBoxWorkspace } = await import('@/lib/agent-execution/box-workspace')
  return ensureBoxWorkspace(projectKey, requestedDir, await fetchWorkspaceSource(projectKey), {
    pull: !opts.forLane,
  })
}

/** The same folder, with the branch a new worktree is cut from fetched into
 *  it first: a worktree starts from the branch as it is on GitHub now. */
async function withBaseBranch(
  projectKey: string,
  primaryDir: string,
  baseBranch: string | undefined,
): Promise<string> {
  const { fetchBaseBranch } = await import('@/lib/agent-execution/base-branch-fetch')
  const source =
    process.env.LOKI_BOX_PREPARE === 'true' ? await fetchWorkspaceSource(baseProjectKey(projectKey)) : null
  await fetchBaseBranch(primaryDir, baseBranch, source?.token ?? null)
  return primaryDir
}

/**
 * Where a live session of `tab` runs. After a builder restart the bookkeeping
 * above is empty but the session was reopened in its own folder
 * (tab-memory), and that folder is what pty-runtime recorded. The dispatch's
 * own dir is the last resort: on the cloud builder it is another machine's
 * path, so a live lane's dialog check, generating check and transcript all
 * looked in a folder that does not exist.
 */
function liveLaunchDir(tab: string, dispatchDir: string): string {
  return worktreeByTab.get(tab)?.launchDir ?? ptyDirForTab(tab) ?? dispatchDir
}

/** Another open AI session that works in this very folder, or null. */
function sessionInFolder(dir: string, notTab: string): string | null {
  const other = listPtyTabs().find(
    (t) => t.toLowerCase() !== notTab.toLowerCase() && ptyDirForTab(t) === dir && ptyAgentForTab(t),
  )
  return other ?? null
}

/** Remove a tab's clean worktrees, never one another open session works in. */
function sweepWorktrees(tab: string, primaryDir: string): void {
  const others = listPtyTabs().filter((t) => t.toLowerCase() !== tab.toLowerCase())
  const inUse = others.flatMap((t) =>
    [worktreeByTab.get(t)?.launchDir, ptyDirForTab(t)].filter((d): d is string => Boolean(d)),
  )
  pruneWorktrees(tab, primaryDir, inUse)
}

const COMMAND_DEDUP_DIR = path.join(os.tmpdir())
function dedupSentinelPath(commandId: string): string {
  return path.join(COMMAND_DEDUP_DIR, `fc-cmd-${commandId}.done`)
}

export type PollerState = 'idle' | 'connecting' | 'connected' | 'error'

export type PollerStatus = {
  state: PollerState
  baseUrl: string
  /** ms epoch of the last successful poll response (command or empty) */
  lastPollAt: number | null
  /** ms epoch of the most recent error */
  lastErrorAt: number | null
  /** Human-readable error message — never include the token */
  lastError: string | null
  /** First 12 chars + "…" so the UI can show which token is in use, never the full secret */
  tokenPrefix: string | null
  /** Number of commands successfully executed in this run */
  commandsHandled: number
  /** Number of commands rejected (unsupported type, etc.) */
  commandsRejected: number
}

type StatusListener = (s: PollerStatus) => void

const listeners = new Set<StatusListener>()
const COMMAND_POLL_IDLE_MS = 2_000
// Hard ceiling on a single wait=0 command poll. With wait=0 the server returns
// immediately, so this only ever fires on a stuck/half-open socket — bounding
// it stops the poller from wedging silently when the backend restarts.
const POLL_FETCH_TIMEOUT_MS = 20_000
let currentStatus: PollerStatus = {
  state: 'idle',
  baseUrl: (process.env.LOKI_WEB_URL || '').trim() || APP_URL,
  lastPollAt: null,
  lastErrorAt: null,
  lastError: null,
  tokenPrefix: null,
  commandsHandled: 0,
  commandsRejected: 0,
}
// Two abort controllers, both for stopPoller() alone:
//   - lifetimeCtrl: ends the loop.
//   - currentFetchCtrl: ends the poll that is on its way as the loop ends.
// Nothing else ends a poll. A wake from the bridge used to, and a poll the
// server had already answered then lost its command for a full lease (see
// command-intake.ts). A wake ends the rest between polls instead.
let lifetimeCtrl: AbortController | null = null
let currentFetchCtrl: AbortController | null = null
let running = false
let bridgeHandle: { stop: () => void } | null = null

function runnerPresenceChannel(): 'cloud' | 'local' | null {
  const raw = (process.env.LOKI_RUNNER_PRESENCE_CHANNEL ?? 'local').trim()
  return raw === 'cloud' || raw === 'local' ? raw : null
}

export function onPollerStatus(cb: StatusListener): () => void {
  listeners.add(cb)
  // Fire immediately so subscribers don't wait for the next change.
  try { cb(currentStatus) } catch { /* listener should not throw */ }
  return () => { listeners.delete(cb) }
}

export function getPollerStatus(): PollerStatus {
  return { ...currentStatus }
}

function updateStatus(patch: Partial<PollerStatus>): void {
  currentStatus = { ...currentStatus, ...patch }
  for (const cb of listeners) {
    try { cb(currentStatus) } catch { /* listener should not throw */ }
  }
}


/**
 * Start the poller. Idempotent — calling while already running is a no-op.
 * If no token is saved, transitions to `idle` and waits for `restartPoller()`
 * (called when the user pastes a token or the auto-mint flow saves one).
 */
export function startPoller(): void {
  if (running) return
  const token = loadToken()
  if (!token) {
    console.warn('[poller] not started: no saved token')
    updateStatus({ state: 'idle', tokenPrefix: null, lastError: null, lastErrorAt: null })
    return
  }
  // No part of the token in the journal: logs get pasted into issues and chats.
  console.log(`[poller] starting against ${currentStatus.baseUrl}`)
  running = true
  lifetimeCtrl = new AbortController()
  updateStatus({
    state: 'connecting',
    tokenPrefix: token.slice(0, 12) + '…',
    lastError: null,
    lastErrorAt: null,
  })
  // Open the bridge SSE subscription alongside the long-poll loop. Both laptops
  // and always-on user servers connect with their machineId; the bridge keeps
  // role=server out of local_connected presence while delivering instant wakes,
  // keystrokes, and terminal resizes straight to that server.
  bridgeHandle = startBridgeSubscriber(token, {
    machineId: machineId(),
    isServer: isServerRunner(),
    // A command arrived for this account: look now instead of in up to two
    // seconds. The poll on its way, if any, is left to finish.
    onCommandPending: () => wakeCommandLoop(),
    // Interactive terminal fast lane — write keystrokes/resizes straight to the
    // tab's PTY. Independent of the command-drain path, so it cannot affect the
    // autopilot loop.
    // A plain shell's keys arrive sealed and are typed only when they open
    // under that tab's key (shell-key-lane.ts); other tabs are unchanged.
    onRawKey: (event) =>
      deliverRawKey(event, { write: writeRawKey, channel: resolveRunnerPresenceChannel() }),
    onResize: ({ tab, c, r }) => {
      noteHomeSize(tab, c, r)
      resizePty(tab, c, r)
    },
  })
  void runLoop(token, lifetimeCtrl.signal)
}

export function stopPoller(): void {
  if (!running && !lifetimeCtrl && !bridgeHandle) return
  running = false
  lifetimeCtrl?.abort()
  lifetimeCtrl = null
  currentFetchCtrl?.abort()
  currentFetchCtrl = null
  bridgeHandle?.stop()
  bridgeHandle = null
  updateStatus({ state: 'idle' })
}

export function restartPoller(): void {
  stopPoller()
  startPoller()
}

async function runLoop(token: string, lifetimeSignal: AbortSignal): Promise<void> {
  const base = currentStatus.baseUrl
  console.log(`[poller] loop started; short-poll idle=${COMMAND_POLL_IDLE_MS}ms`)
  // Backoff for connection errors — successful polls reset it. The long-poll
  // already paces normal traffic to ~one request per 25s when there's no work.
  let backoffMs = 1_000

  while (!lifetimeSignal.aborted && running) {
    // One controller per poll, so stopPoller can end the one on its way.
    currentFetchCtrl = new AbortController()
    // This poll sees whatever the last wake was about.
    pollGoesOut()
    try {
      // Use wait=0 short polling. The production long-poll/SSE path is the
      // right architecture eventually, but dogfood showed it can leave desktop
      // commands claimed without visible progress under cloud/bridge edge
      // conditions. A 2s deterministic poll is cheap and makes phone/web
      // control reliable today.
      // The timeout guarantees the loop can NEVER hang forever on a half-open
      // connection (e.g. the backend restarts mid-request during a deploy).
      // Previously the poll had no timeout, so a hung socket left the poller
      // silently wedged with the process still alive — supervision couldn't
      // see it, and the autopilot loop stalled. A poll that times out may
      // have claimed a command on the server all the same: the next poll
      // says who asks, and is handed it again (lib/command-poll).
      const params = new URLSearchParams({ wait: '0', types: FLEET_RUNNER_COMMAND_TYPES_PARAM })
      const channel = runnerPresenceChannel()
      if (channel) params.set('channel', channel)
      params.set('machine', machineId())
      if (isServerRunner()) params.set('role', SERVER_ROLE)
      setPollAsker(params, pollAsker())
      const resp = await fetch(`${base}/api/control/commands?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}`, ...machineHeaders() },
        signal: AbortSignal.any([currentFetchCtrl.signal, AbortSignal.timeout(POLL_FETCH_TIMEOUT_MS)]),
      })

      if (resp.status === 401 || resp.status === 403) {
        // Token is dead — clear the stale file so the next auto-mint cycle
        // (FleetRunnerAutoMint, which gates on "no existing token") can
        // issue a fresh one from the user's signed-in session instead of
        // leaving them permanently offline. Pre-fix: poller stopped but the
        // bad token persisted, and auto-mint's "if (existing) return" guard
        // kept it stuck. The same fix landed in pusher.ts.
        // Never delete the SHARED token from a dev/preview instance — a 401
        // there means "wrong server", not "dead credential", and would log out
        // the user's real production runner. See isDevBaseOverride.
        if (isDevBaseOverride()) {
          console.warn(`[poller] token rejected (${resp.status}) against dev override ${base}; NOT clearing the shared production token`)
        } else {
          console.warn(`[poller] token rejected (${resp.status}); clearing stale token + stopping`)
          clearToken()
        }
        updateStatus({
          state: 'error',
          lastError: `Token rejected (${resp.status}). Reload the app — auto-mint will issue a fresh token from your signed-in session.`,
          lastErrorAt: Date.now(),
        })
        running = false
        return
      }
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} from /api/control/commands`)
      }

      // Successful connection — clear any prior error state.
      updateStatus({
        state: 'connected',
        lastPollAt: Date.now(),
        lastError: null,
        lastErrorAt: null,
      })
      backoffMs = 1_000

      const data = (await resp.json()) as { command: { id: string; type: string; payload: unknown } | null }
      const command = data.command
      if (command && !takeInHand(command.id)) {
        // Handed over again while it is still in hand here: its lease ran out
        // during a long wait. The first hand-over answers for it.
        console.log(`[poller] ${command.type} command ${command.id} is already in hand`)
        await restUntilWake(COMMAND_POLL_IDLE_MS)
      } else if (command) {
        console.log(`[poller] claimed ${command.type} command ${command.id}`)
        const work = async () => {
          try {
            await handleCommand(base, token, command)
          } finally {
            outOfHand(command.id)
          }
          // State-changing commands alter the open-tab / agent set. Push the new
          // runtime state immediately (coalesced) so the dashboard + /terminal "My
          // machine" reflect it in ~1s, instead of waiting up to RUNNER_HEARTBEAT_MS
          // (5 min) for the next heartbeat. This is why a freshly-launched agent
          // didn't appear until much later.
          if (PUSH_AFTER.has(command.type)) {
            void pushNow().catch(() => { /* next heartbeat picks it up */ })
          }
        }
        // A question to the person at this computer can stay open for
        // minutes. It runs beside the loop: a terminal asked for meanwhile
        // opens now, and a Stop reaches the question it is for.
        if (waitsForAPerson(command.type)) runApart(command.type, work)
        else await work()
      } else {
        // Nothing waits. Rest until the next look, or until the bridge says
        // a command arrived: whichever is first.
        await restUntilWake(COMMAND_POLL_IDLE_MS)
      }
    } catch (err) {
      // stopPoller ended the poll: leave. Anything else is a failed poll.
      if (lifetimeSignal.aborted) return
      const msg = (err as Error).message || 'unknown error'
      console.warn('[poller] loop error:', msg)
      updateStatus({
        state: 'error',
        lastError: msg,
        lastErrorAt: Date.now(),
      })
      await restUntilWake(backoffMs)
      backoffMs = Math.min(backoffMs * 2, 30_000)
    }
  }
}

/**
 * Post-flight verification for `inject`: did the agent actually receive
 * the prompt? Cheap heuristic — claude (and our session.md format) bump
 * the session file's mtime when an agent picks up a prompt. We snapshot
 * mtime before injection then poll for up to 5s. If it advances → the
 * agent received it. If not → injection landed in a shell, a stalled
 * agent, or zellij ate it.
 *
 * Returns the verification verdict; the caller decides what to do with it.
 */
function sessionFilePath(tab: string): string {
  return path.join(SESSIONS_DIR, `${tab}.md`)
}

function readMtimeMs(file: string): number {
  try { return fs.statSync(file).mtimeMs } catch { return 0 }
}

async function waitForSessionFileBump(tab: string, baselineMtime: number, timeoutMs = 5000): Promise<boolean> {
  const file = sessionFilePath(tab)
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const cur = readMtimeMs(file)
    if (cur > baselineMtime) return true
    await new Promise((r) => setTimeout(r, 200))
  }
  return false
}

/**
 * "Did the injected prompt actually submit?" — authoritative check against
 * the CLI's own live session status (~/.claude/sessions/<pid>.json flips off
 * "idle" the moment a prompt starts generating). Agents that don't write
 * live status files (hermes/codex/…) fall back to the output-activity
 * heuristic once, at the deadline.
 */

async function waitForAgentGenerating(dir: string, tab: string, timeoutMs = 8000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  let sawLiveSession = false
  while (Date.now() < deadline) {
    const live = claudeLiveSessionForDir(readClaudeLiveSessions(), dir)
    if (live) {
      sawLiveSession = true
      // Only a genuinely generating status verifies the submit. "idle" = at
      // the composer; "waiting" = BLOCKED on user input (permission prompt,
      // /login notice) — an inject acked against a "waiting" agent goes
      // nowhere (2026-07-03: agent stuck at a 401 /login notice was acked
      // "injected to running claude" with no warning).
      if (live.status !== 'idle' && live.status !== 'waiting') return true
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  return sawLiveSession ? false : isPtyBusy(tab)
}

/**
 * Whether the prompt shows up in the agent's own conversation log within
 * `timeoutMs`. Null when there is no log to read (another agent, a log folder
 * this runner cannot find): that is no evidence, not a refusal.
 */
async function waitForPromptInTranscript(
  dir: string,
  prompt: string,
  sinceMs: number,
  timeoutMs = 15_000,
): Promise<boolean | null> {
  const deadline = Date.now() + timeoutMs
  let sawLog = false
  while (Date.now() < deadline) {
    const log = await newestLog(dir).catch(() => null)
    if (log) {
      sawLog = true
      const start = Math.max(0, log.size - PROMPT_TAIL_BYTES)
      const lines = (await readRange(log.file, start, log.size).catch(() => '')).split('\n')
      if (start > 0) lines.shift()
      const state = newTranscriptState()
      const items: TranscriptItem[] = []
      for (const line of lines) items.push(...reduceTranscriptLine(state, line))
      if (transcriptShowsPrompt(items, prompt, sinceMs)) return true
    }
    await asleep(750)
  }
  return sawLog ? false : null
}

/** A prompt is near the end of the log just after it was typed. */
const PROMPT_TAIL_BYTES = 512_000

/**
 * PATCH the pending_commands row done. Always called once per command
 * (success, error, or already-done dedup hit) so a claimed row never
 * lingers waiting for the 90s stale-claim reaper.
 */
type AckPayload = { ok: boolean; error?: string; text?: string; verified?: boolean; warning?: string; workspaceId?: string; deliveredAt?: string; sealed?: boolean; laneHold?: import('@/lib/execution-status').LaneHold }

async function ackCommand(
  base: string,
  token: string,
  command: { id: string; type: string },
  body: AckPayload,
): Promise<void> {
  try {
    console.log(`[poller] acking ${command.type} command ${command.id}: ${body.ok ? 'ok' : body.laneHold ? 'waiting' : 'error'}${body.warning ? ` (${body.warning})` : ''}`)
    await fetch(`${base}/api/control/commands/${command.id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      // Redacted before it leaves the machine: an error is often a child
      // process's words, and a failing clone's carried the git credential
      // into the run and the UI (2026-12-13). The server redacts again.
      body: JSON.stringify({
        ok: body.ok,
        ...(body.error ? { error: redactSecrets(body.error) } : {}),
        ...(body.text !== undefined ? { text: redactSecrets(body.text) } : {}),
        ...(body.verified !== undefined ? { verified: body.verified } : {}),
        ...(body.warning ? { warning: redactSecrets(body.warning) } : {}),
        // When the prompt reached the agent, and in which workspace. Built by
        // the dispatch case and read by the server (delivery stamp, run
        // ledger), but dropped here until 2026-11-12, so delivery was stamped
        // at ack time, up to ~20s late.
        ...(body.deliveredAt ? { deliveredAt: body.deliveredAt } : {}),
        ...(body.workspaceId ? { workspaceId: body.workspaceId } : {}),
        // open_shell: this runner holds the tab's key and types only sealed keys.
        ...(body.sealed ? { sealed: true } : {}),
        ...(body.laneHold ? { laneHold: body.laneHold } : {}),
      }),
      signal: AbortSignal.timeout(5000),
    })
  } catch (e) {
    // If we can't reach the server to mark done, the next poll will retry the
    // command — the dedup sentinel above keeps the agent from running it twice.
    console.warn('[poller] failed to PATCH command done:', redactedErrorText(e))
  }
}

/** Non-blocking delay. A blocking sleep here would starve the event loop and
 *  would freeze the event loop (and the bridge SSE) — never use it inside the
 *  async command handlers. */
const asleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function handleCommand(
  base: string,
  token: string,
  command: { id: string; type: string; payload: unknown },
): Promise<void> {
  let ok = false
  let error: string | undefined
  let verified: boolean | undefined
  let warning: string | undefined
  let text: string | undefined
  // Stage 2 (workspace addressing): the runner reports WHICH workspace served
  // the command — today derived from the tab, later an opaque id; consumers
  // address by this, not by name.
  let workspaceId: string | undefined
  let injectedAt: string | undefined
  // open_shell: whether this runner holds the tab's key for the sealed key lane.
  let sealed: boolean | undefined
  let laneHold: import('@/lib/execution-status').LaneHold | undefined
  // Token accounting: set by the dispatch case when a Claude run is delivered;
  // consumed after the ack so tracking only starts for commands that landed.
  let usageTrack: { runId: string; dir: string; deliveredAtMs: number } | null = null
  // Progress heartbeat opens once the prompt verifiably landed (see run-progress.ts).
  let progressTrack: { runId: string; tab: string; dir: string } | null = null

  // Idempotency dedup. If the PATCH ack timed out on a previous run, the
  // server will hand us the same command again. Without this, the prompt
  // fires twice — which CAN be data loss (the agent runs both copies).
  // The sentinel survives across poller restarts but not reboots; that's
  // the right window (after reboot, queued commands are stale enough that
  // re-dispatch is fine).
  const sentinel = dedupSentinelPath(command.id)
  if (fs.existsSync(sentinel)) {
    console.log(`[poller] dedup hit for ${command.type} ${command.id} — already done, acking only`)
    // A re-served open_shell still says whether its tab is sealed here: the
    // first ack may be the one that never arrived.
    const doneTab = (command.payload as { tab?: unknown } | null)?.tab
    const stillSealed =
      command.type === 'open_shell' && typeof doneTab === 'string' && shellTabSealed(doneTab)
    await ackCommand(base, token, command, { ok: true, warning: 'already-done', sealed: stillSealed })
    return
  }

  // Validate at the IPC boundary BEFORE touching any executor. Pre-v0.7
  // the payload was an unchecked cast; once the autonomous scheduler (v0.7+)
  // starts queuing pending_commands unattended, an unchecked cast lets a
  // typo'd cron payload through to the PTY writer which would fail in a
  // less actionable place. See command-validator.ts for the contract.
  const validation = validateCommand(command)
  if (!validation.ok) {
    error = validation.error
  } else try {
    switch (validation.command.type) {
      case 'inject': {
        const { tab, attachments } = validation.command.payload
        // Screenshots become files here, where the agent runs; the prompt
        // then names their paths (lib/agent-attachments).
        const prompt = materializeImages(validation.command.payload.prompt, attachments ?? [])
        const baseline = readMtimeMs(sessionFilePath(tab))
        // Owned PTY or nothing. A bare inject cannot start an agent; the cloud
        // enqueues a DISPATCH (cold start) for a project with no live session,
        // so a miss here is a real error, reported as one — never a keystroke
        // typed into a guessed terminal tab.
        if (!isPtyBacked(tab)) {
          throw new Error(`no running agent for "${tab}" on this runner — dispatch to start one`)
        }
        injectPty(tab, prompt)
        ok = true
        // Post-flight verification — best effort, doesn't block the ack on
        // failure (we still report ok:true because the keystrokes landed).
        verified = await waitForSessionFileBump(tab, baseline, injectPickupMs())
        if (!verified) {
          warning = `delivered but agent did not pick up within ${injectPickupMs() / 1000}s (agent may be hung or idle)`
        }
        break
      }
      case 'close_tab': {
        const { tab, auto, saveWork, sendTo } = validation.command.payload
        if (sendTo) {
          // Its work goes on on another machine: all of it is sent first, and
          // the session closes only when it got there.
          const folder = handoffFolder(tab)
          const sent = folder
            ? await sendWork({ tab, dir: folder, branch: sendTo, source: await fetchWorkspaceSource(baseProjectKey(tab)) })
            : { ok: false as const, why: 'Its folder is no longer on this computer.' }
          if (!sent.ok) {
            error = sent.why
            break
          }
        }
        const workDir = saveWork && isPtyBacked(tab) ? ptyDirForTab(tab) : null
        // Asked to keep the work: nothing is closed until it is on a branch.
        const saved = workDir && isSessionWorktree(workDir) ? saveWorkToBranch(tab, workDir) : null
        if (saved && !saved.ok) {
          error = saved.why
          ok = false
          break
        }
        if (saved) text = savedWorkLine(saved)
        dropShellKey(tab)
        if (isPtyBacked(tab) && auto) {
          // Loki's own decision (the run closed, the one-off sat idle), not a
          // person's: a session at the heavy-step lock, or one holding work
          // that is nowhere else, stays open and is closed later
          // (lib/session-keep). Said in the result, so nothing reads "closed".
          const kept = await autoClosePty(tab)
          if (kept) {
            text = `kept open (${kept}): ${SESSION_KEEP_LINE[kept]}`
            warning = 'kept-open'
            ok = true
            break
          }
          clearHandoffSentinel(tab)
        } else if (isPtyBacked(tab)) {
          await terminatePty(tab)
          clearHandoffSentinel(tab)
        } else {
          text = `no running agent for "${tab}" — nothing to close`
        }
        // The home terminal closed by the person while its client was let
        // go: it is not brought back, and leaves the list of open tabs.
        forgetHomeLetGo(tab)
        // Worktree cleanup: sweep this tab's CLEAN worktrees (dirty ones are
        // never touched — an agent's unfinished work outlives its session).
        const wt = worktreeByTab.get(tab)
        if (wt) {
          try { sweepWorktrees(tab, wt.primaryDir) } catch { /* best-effort */ }
          worktreeByTab.delete(tab)
        }
        ok = true
        break
      }
      case 'open_shell': {
        const { tab, cols, rows, fk } = validation.command.payload
        // The key first, so the tab never takes an unsealed key once it is up.
        sealed = keepShellKey(tab, fk)
        try {
          await openShellPty(tab, { cols, rows })
        } catch (e) {
          dropShellKey(tab)
          sealed = false
          throw e
        }
        ok = true
        break
      }
      case 'launch_agent': {
        const { tab, dir: asked, agent, model, initialPrompt, resume, name, home, zellijSession, homeTool, baseBranch, effort, permission, worktreeDir, takeOverFrom } = validation.command.payload
        const dir = makeOwnFolder(asked)
        if (home) {
          // The home terminal: opens the chosen tool (claude, codex, antigravity/gemini,
          // or shell) or attaches directly to an existing Zellij session on this machine.
          text = JSON.stringify(
            await openHomePty(tab, {
              ...(zellijSession ? { zellijSession } : {}),
              ...(homeTool ? { tool: homeTool } : {}),
            }),
          )
          ok = true
          break
        }
        assertKnownLaunchAgent(agent)
        const takeOver = takeOverFrom ? handoffFolder(tab) : null
        if (takeOver) {
          // A session that is still open gives its own place to the next tool.
          const wait = isPtyBacked(tab) ? null : await laneAdmission(tab)
          if (wait) {
            laneHold = wait
            error = 'Waiting for the builder to admit this work.'
            break
          }
          await takeOverSession({ tab, from: takeOverFrom!, agent: agent as AgentOption, folder: takeOver, context: initialPrompt, model, effort, permission })
          clearHandoffSentinel(tab)
          ok = true
          break
        }
        // A launch never takes over a live session on the same tab (R134
        // item 12). Resume is a different command.
        if (isPtyBacked(tab) && !resume) {
          error = 'That session is already open. Start another session instead of replacing it.'
          break
        }
        // Admission first, before any checkout or worktree: a request that has
        // to wait for a free place costs the shared checkout nothing
        // (lane-census.ts; held and retried as builder-full).
        const waitForPlace = isPtyBacked(tab) ? null : await laneAdmission(tab)
        if (waitForPlace) {
          laneHold = waitForPlace
          error = 'Waiting for the builder to admit this work.'
          break
        }
        const prompt = initialPrompt?.trim()
        // A second session of a project (the terminal's "+") is a lane tab and
        // gets its own worktree — see lane-workspace.ts.
        // A kept worktree the person picked is used as it is, or the launch is
        // refused in words: never a different folder than the one they chose.
        const kept = worktreeDir ? existingWorktree(worktreeDir, tab) : null
        if (worktreeDir && (!kept || [...worktreeByTab].some(([t, w]) => w.launchDir === kept && isPtyBacked(t)))) {
          error = WORKTREE_GONE
          break
        }
        const lane = kept ? { kind: 'plain' as const, dir: kept } : await laneLaunchDir(tab, dir, {
          // Only ever called for a lane tab.
          baseDir: async (project, requested) =>
            withBaseBranch(project, await builderCheckoutDir(project, requested, { forLane: true }), baseBranch),
          worktree: (laneTab, primaryDir, runKey, chosenBase) => {
            sweepWorktrees(laneTab, primaryDir)
            return ensureWorktreeWorkspace(laneTab, primaryDir, runKey, chosenBase)
          },
        }, baseBranch)
        if (lane.kind === 'refused') {
          error = lane.error
          break
        }
        if (lane.kind === 'lane') worktreeByTab.set(tab, { primaryDir: lane.primaryDir, launchDir: lane.dir })
        let launchDir = lane.kind === 'plain' && !kept && workspaceReferenceKey(lane.dir)
          ? await builderCheckoutDir(tab, lane.dir)
          : lane.dir
        // A chosen base branch is a worktree of its own, even for the first
        // session: the primary checkout stays on whatever it was on (R99).
        if (kept) worktreeByTab.set(tab, { primaryDir: dir, launchDir: kept })
        else if (lane.kind === 'plain' && baseBranch?.trim()) {
          const runKey = `${tab}-${Date.now().toString(36)}`
          sweepWorktrees(tab, launchDir)
          await withBaseBranch(tab, launchDir, baseBranch)
          const cut = ensureWorktreeWorkspace(tab, launchDir, runKey, baseBranch.trim())
          // Never another branch than the one that was chosen, without a word.
          if (cut === launchDir && baseBranch.trim() !== PROJECT_DEFAULT_BASE) {
            error = `The branch “${baseBranch.trim()}” was not found on GitHub or on this computer, so nothing was started. Choose another base branch.`
            break
          }
          if (cut !== launchDir) {
            worktreeByTab.set(tab, { primaryDir: launchDir, launchDir: cut })
            launchDir = cut
          }
        }
        // Own the agent's PTY. A failed spawn is a failed launch, reported as
        // such — there is no other place for the agent to run.
        await launchAgentPty(tab, launchDir, agent as AgentOption, model, undefined, resume, { name, effort, permission })
        clearHandoffSentinel(tab)
        // Inject the initial prompt once the agent is actually up, not on a blind timer.
        if (prompt) {
          void waitForPtyReady(tab).then((ready) => setTimeout(() => {
            try { injectPty(tab, prompt) } catch (e) { console.warn('[poller] initial prompt after PTY launch failed:', redactedErrorText(e)) }
          }, ready ? 1500 : 0))
        }
        ok = true
        break
      }
      case 'dispatch': {
        // The reliable product loop, done where we have ground truth (the
        // local machine): ensure the tab + agent, then inject — and VERIFY,
        // so the cloud/UI learns the real outcome instead of a fake ok.
        const { tab, dir: asked, agent, model, runId, sessionId, attachments, name, resume, resumeOf, applyModel, baseBranch, effort } = validation.command.payload
        const dir = makeOwnFolder(asked)
        const prompt = materializeImages(validation.command.payload.prompt, attachments ?? [])
        assertKnownLaunchAgent(agent)
        // Worktree-per-agent (opt-in via LOKI_WORKTREE_DISPATCH): a FRESH
        // dispatch launch runs in its own git worktree so it can never collide
        // with the primary checkout or another agent on a shared index/HEAD
        // (the `git add -A` swallow, 2026-07-17). Injecting into an already-live
        // session never remaps — we follow wherever that session was launched
        // (worktreeByTab), because verification (transcript lookup) is cwd-keyed.
        let ptyAlreadyLive = isPtyBacked(tab)
        // A preference change must replace the old provider before Retry.
        // Injecting a Cursor task into a live Grok PTY both ignores the user's
        // choice and records the wrong provider on the run.
        if (
          ptyAlreadyLive &&
          shouldReplacePtyAgent(ptyAgentForTab(tab), agent as AgentOption)
        ) {
          await terminatePty(tab)
          ptyAlreadyLive = false
        }
        // A model the caller asked for by name is applied where a model can
        // be: at spawn. A live session on another model is reopened on it —
        // the same conversation, in the same folder — at its next idle point.
        // Mid-task, the command goes back to the queue with that reason, and
        // is tried again; nothing types `/model`, which would change the
        // default of every other session on the builder.
        let reopenForModel = false
        const keptDir = ptyAlreadyLive ? liveLaunchDir(tab, dir) : dir
        if (
          ptyAlreadyLive &&
          applyModel &&
          model &&
          agent === 'claude' &&
          !isSameModel(ptyStartedForTab(tab)?.model, model)
        ) {
          if (isPtyBusy(tab)) {
            error = `${NEXT_IDLE_MARK}: "${tab}" is mid-task; it is reopened on ${model} at its next idle point`
            break
          }
          await terminatePty(tab)
          ptyAlreadyLive = false
          reopenForModel = true
        }
        // A live Claude session showing a dialog would answer it with our
        // prompt. Escape closes it; if Claude still says a dialog is open, a
        // fresh session (resumed by id) is the only way to reach the composer.
        if (ptyAlreadyLive && agent === 'claude') {
          const liveDir = resolveRunnerWorkspaceDir(tab, liveLaunchDir(tab, dir))
          if (!(await dismissClaudeDialog(tab, liveDir))) {
            console.warn(`[poller] ${tab}: claude is stuck on a dialog; starting a fresh session`)
            await terminatePty(tab)
            ptyAlreadyLive = false
          }
        }
        let effDir = ptyAlreadyLive ? liveLaunchDir(tab, dir) : dir
        let effPrompt = prompt
        let primaryDir =
          worktreeByTab.get(tab)?.primaryDir ??
          (ptyAlreadyLive ? (primaryCheckoutOf(effDir) ?? effDir) : dir)
        // A fresh launch runs in THIS builder's checkout of the project, found
        // by project name — never in the path another machine registered — and
        // a derived run-tab ("<project>~<runId8>", same-project parallel
        // dispatch) FORCES a worktree of it regardless of the env flag: two
        // agents in one checkout is the incident this feature exists to kill.
        // See dispatchLaunchDir for the order and why it refuses.
        if (reopenForModel) {
          // The same folder: Claude keys a conversation by where it ran.
          effDir = keptDir
        } else if (!ptyAlreadyLive) {
          // Admission before the worktree step: a held command used to run git
          // on the shared checkout every 45 s while it waited (design §1).
          const waitForPlace = await laneAdmission(tab)
          if (waitForPlace) {
            laneHold = waitForPlace
            error = 'Waiting for the builder to admit this work.'
            break
          }
          const placed = await dispatchLaunchDir(tab, dir, resume ? (resumeOf ?? runId) : runId, {
            baseDir: async (project, requested) => {
              const base = await builderCheckoutDir(project, requested, { forLane: isDerivedRunTab(tab) })
              // Only a new worktree starts from a branch; a resume has its own.
              return !resume && (baseBranch || isDerivedRunTab(tab)) ? withBaseBranch(project, base, baseBranch) : base
            },
            worktree: (laneTab, base, runKey) => {
              // Resume in place: the SAME worktree on the same branch, never a
              // fresh one (and never the sweep, which removes a clean one).
              if (resume) {
                const prefix = runLaneOfTab(laneTab)?.runPrefix ?? ''
                return (
                  existingWorktreeWorkspace(laneTab, base, runKey) ??
                  existingWorktreeWorkspace(laneTab, base, prefix) ??
                  base
                )
              }
              sweepWorktrees(laneTab, base) // sweep clean leftovers before adding one
              return ensureWorktreeWorkspace(laneTab, base, runKey, baseBranch)
            },
            worktreeEveryRun: WORKTREE_DISPATCH_ENABLED,
          }, resume ? dir : null)
          if (resume && placed.kind === 'refused' && isDerivedRunTab(tab)) {
            // The words the cloud turns into a 409 "session-ended".
            error = `${SESSION_ENDED_MARK}: the work folder of "${tab}" is no longer on this builder, so there is nothing to resume`
            break
          }
          if (placed.kind === 'refused') {
            error = placed.error
            break
          }
          // Somebody went on with this work in another session meanwhile: two
          // sessions on one branch would undo each other (R134-15).
          const already = resume && placed.dir !== placed.primaryDir ? sessionInFolder(placed.dir, tab) : null
          if (already) {
            error = `Not resumed: the session "${already}" already works in this folder.`
            break
          }
          effDir = placed.dir
          primaryDir = placed.primaryDir
          // A resumed conversation was told this on its first turn.
          if (placed.isolated && runId && !resume) {
            // The lane's note, then the repository's standing rules by
            // reference (one line), then the task itself.
            const rules = laneRulesNote(placed.dir)
            effPrompt = [worktreePromptNote(runId), rules, prompt].filter(Boolean).join('\n\n')
          }
        }
        worktreeByTab.set(tab, { primaryDir, launchDir: effDir })
        // A workspace that is not on this machine cannot be worked on here.
        // The box clones on demand (LOKI_BOX_PREPARE); a laptop runner
        // does not, and launching claude in a directory that does not exist
        // produced three "inject did not stick" failures for a box-rooted
        // project on 2026-09-10 while the box sat idle. Routing now keeps such
        // projects on the box; this is the runner's own refusal in case a
        // command still arrives, so the ack names the real cause.
        if (
          !ptyAlreadyLive &&
          process.env.LOKI_BOX_PREPARE !== 'true' &&
          !fs.existsSync(effDir)
        ) {
          error = `workspace ${effDir} does not exist on this machine — the project lives on another builder; nothing was launched here`
          break
        }
        // Token accounting window opens at delivery. Claude-only: the usage
        // collector reads ~/.claude transcripts, which other agents don't write.
        //
        // Track the dir the agent will REALLY run in. `effDir` is still the
        // dispatch's laptop path on the box; the box-local resolution happens
        // later inside launchAgentPty and never came back out, so this recorded
        // `/home/g/dev/<p>` → slug `-home-g-dev-<p>` → a transcript directory
        // that cannot exist on the box → every report silently skipped. That is
        // why the first day of token accounting wrote zero rows (#145).
        // Identity on the laptop, where the requested dir exists.
        if (runId) progressTrack = { runId, tab, dir: resolveRunnerWorkspaceDir(tab, effDir) }
        if (runId && agent === 'claude') {
          usageTrack = {
            runId,
            dir: resolveRunnerWorkspaceDir(tab, effDir),
            deliveredAtMs: Date.now(),
          }
        }
        // Own the agent's PTY. A failed spawn fails the dispatch; the cloud
        // closes the run and says so. Nothing else can host the agent here.
        {
          let launched = false
          if (!ptyAlreadyLive) {
            // A live PTY already is the current session: inject in place.
            // Resume is only for a fresh PTY, so runner restarts never kill a
            // session merely because process-local bookkeeping was lost.
            await launchAgentPty(tab, effDir, agent as AgentOption, model, sessionId, resume === true || reopenForModel, {
              // Resuming a conversation keeps its branch; a new run starts fresh.
              runId: sessionId || resume || reopenForModel ? undefined : runId,
              name,
              effort,
            })
            clearHandoffSentinel(tab)
            launched = true
            // Wait for the agent to show life, then settle before pasting.
            if (await waitForPtyReady(tab, 15000)) await asleep(1800)
            // Gemini CLI probes the terminal and loads for several seconds
            // before its composer accepts input; a paste before that is lost.
            await waitForAgentComposer(tab, agent as AgentOption, 30000)
            // A fresh Claude can open on a dialog too ("Teach auto mode about
            // your environment?", 2026-09-26) — the live-session path above
            // closed those, the launch path did not, so the prompt answered
            // the dialog and the run was reported as Claude not responding.
            if (agent === 'claude') {
              await dismissClaudeDialog(tab, resolveRunnerWorkspaceDir(tab, effDir))
            }
          }
          {
            // Non-Claude CLIs do not expose Claude's session-status files.
            // Subscribe BEFORE writing so short output bursts cannot happen
            // between injection and verification setup.
            let outputAfterInject = agent === 'claude' ? null : waitForPtyOutput(tab, 8000, { agent: agent as AgentOption, prompt: effPrompt })
            // Everything the CLI says from here on — the only place a quota
            // wall can be, since the wall is its answer to this prompt.
            const saidSinceInject = startPtyOutputCapture(tab)
            try {
            injectPty(tab, effPrompt)
            // The moment the prompt reached the agent — reported in the ack so the
            // server stamps delivery HERE, not after the up-to-8s generating check
            // below. A task that finishes inside that check would otherwise write
            // a handoff that "predates" its own delivery and never close its run.
            injectedAt = new Date().toISOString()
            // Verify against the CLI's OWN session status (~/.claude/sessions/
            // <pid>.json): a submitted prompt flips status off "idle". The
            // previous output-activity heuristic (isPtyBusy) was fooled by
            // boot-screen redraw — on a fresh clone the trust-folder dialog
            // ate the paste (the injected Enter accepted the dialog), the TUI
            // kept redrawing, and six agents were acked "injected" while
            // sitting idle at an empty composer (2026-07-02). isPtyBusy stays
            // as the fallback for agents that don't write live status files.
            verified = outputAfterInject
              ? await outputAfterInject
              : await waitForAgentGenerating(resolveRunnerWorkspaceDir(tab, effDir), tab, 8000)
            if (!verified) {
              // Most likely failure: the prompt is SITTING in the composer
              // unsubmitted (paste landed, Enter got swallowed). A bare Enter
              // submits it without duplicating the text; verifiably-idle means
              // it can't interrupt a turn.
              outputAfterInject = agent === 'claude' ? null : waitForPtyOutput(tab, 6000, { agent: agent as AgentOption, prompt: effPrompt })
              writeRawKey(tab, '\r')
              verified = outputAfterInject
                ? await outputAfterInject
                : await waitForAgentGenerating(resolveRunnerWorkspaceDir(tab, effDir), tab, 6000)
            }
            if (!verified) {
              // Composer was actually empty (boot dialog ate the paste) —
              // re-inject the full prompt once.
              outputAfterInject = agent === 'claude' ? null : waitForPtyOutput(tab, 8000, { agent: agent as AgentOption, prompt: effPrompt })
              injectPty(tab, effPrompt)
              verified = outputAfterInject
                ? await outputAfterInject
                : await waitForAgentGenerating(resolveRunnerWorkspaceDir(tab, effDir), tab, 8000)
            }
            // Busy is not delivered: the request has to be in the agent's own
            // conversation log (prompt-evidence transcriptShowsPrompt). Only
            // where a log can be read; no log is no evidence either way.
            if (verified && agent === 'claude' && injectedAt) {
              const seen = await waitForPromptInTranscript(
                resolveRunnerWorkspaceDir(tab, effDir),
                effPrompt,
                Date.parse(injectedAt),
              )
              if (seen === false) {
                verified = false
                warning =
                  'the agent is working, but your request is not in its conversation: it may be carrying on with something else. Open the session to see what it is doing.'
              }
            }
            ok = true
            workspaceId = runnerWorkspaceId(tab)
            text = launched ? `launched ${agent} (pty) + injected` : `injected to running ${agent} (pty)`
            // Auth failure is a HARD failure, and it must WIN over a "verified"
            // success: a 401 emits the "/login" error, which counts as output
            // and can false-positive waitForAgentGenerating — so a dispatch that
            // never ran was being acked ok/verified with the UI cheerfully
            // saying "starting shortly" (dogfood 2026-07-10: dispatches 401'd
            // while every layer reported success). The 401 also lands in the
            // transcript slightly AFTER the generate-verify window, so a single
            // check races it. Poll for ~12s REGARDLESS of verify (a verified 401
            // is exactly the false-positive we must catch). This runs on the
            // background ack, not the operator's initial feedback, so the wait
            // never delays the person; on a real success every check is false.
            let authFailed = false
            // Resolved dir, not the dispatch's: on the box `effDir` is still the
            // laptop path, whose transcript slug can't exist there — so this
            // canary silently never fired on the very runner whose dead
            // credentials it was written for (2026-07-02/03).
            const transcriptDir = resolveRunnerWorkspaceDir(tab, effDir)
            for (let i = 0; i < 6 && !authFailed; i++) {
              authFailed = detectAuthFailure(transcriptDir, {
                agent,
                since: injectedAt ? Date.parse(injectedAt) : undefined,
                screen: saidSinceInject.text(),
                prompt: effPrompt,
              })
              if (!authFailed && i < 5) await asleep(2000)
            }
            if (authFailed) {
              ok = false
              verified = false
              warning = undefined
              error = authFailureMessage(agent)
            } else {
              let capacityFailure = detectPtyCapacityFailure(tab, agent as AgentOption, {
                since: saidSinceInject.text(),
                prompt: effPrompt,
              })
              // Claude reports its own state. A session still generating ~12s
              // after the submit has not hit a wall, whatever its screen says —
              // "Approaching usage limit" is a warning it prints WHILE working.
              // Claude: only its own API error entry since the prompt is a
              // wall. The screen echoes our brief, and a brief that talks
              // about rate limits is not Claude running out.
              if (
                capacityFailure &&
                agent === 'claude' &&
                !claudeReportedCapacityWall(transcriptDir, injectedAt ? Date.parse(injectedAt) : undefined)
              ) {
                capacityFailure = null
              }
              if (capacityFailure && agent === 'claude') {
                const live = claudeLiveSessionForDir(
                  readClaudeLiveSessions(),
                  resolveRunnerWorkspaceDir(tab, effDir),
                )
                if (live && live.status !== 'idle' && live.status !== 'waiting') capacityFailure = null
              }
              if (capacityFailure) {
                ok = false
                verified = false
                warning = undefined
                error = capacityFailure
              } else if (!verified && !warning) {
              // Unverified inject is a soft failure for the captain loop: "Install
              // dispatched" with no generation is how botsmann stayed Not live
              // while Activity looked busy. Prefer Failed over fake success.
              ok = false
              warning = undefined
              error = `${text}, but Loki could not verify generation. ${explainPtyDispatchFailure(tab, agent as AgentOption)}`
              }
            }
            } finally {
              saidSinceInject.stop()
            }
            break
          }
        }
        break
      }
      case 'switch_agent': {
        const { tab, dir: asked, toAgent, fromAgent, model } = validation.command.payload
        const dir = makeOwnFolder(asked)
        assertKnownLaunchAgent(toAgent)
        // Switching = replacing the owned process: terminate, settle, respawn.
        void fromAgent
        if (isPtyBacked(tab)) {
          await terminatePty(tab)
          await asleep(400)
        }
        await launchAgentPty(tab, dir, toAgent as AgentOption, model)
        clearHandoffSentinel(tab)
        ok = true
        break
      }
      case 'auto_continue': {
        applyAutoContinue(validation.command.payload.tab, validation.command.payload.enabled)
        ok = true
        break
      }
      case 'install_cli': {
        await openInstallerPty(validation.command.payload.agent)
        ok = true
        break
      }
      case 'review_run': {
        // The review browser is a process of this runner, never an AI session.
        const { startReviewWorker } = await import('./review-run')
        try {
          await startReviewWorker(validation.command.payload)
          await ackCommand(base, token, command, { ok: true })
        } catch (e) {
          await ackCommand(base, token, command, {
            ok: false,
            error: redactedErrorText(e) || 'The review browser did not start',
          })
        }
        console.log(`[poller] handled ${command.type} command ${command.id}`)
        updateStatus({ commandsHandled: currentStatus.commandsHandled + 1 })
        return
      }
      case 'provider_check': {
        // Compute asked for a fresh report: re-probe every tool now (identity,
        // sign-in, subscription prompt), then push so the page is not waiting
        // on the five-minute heartbeat.
        const { probeProviderInventory } = await import('@/lib/agents/provider-inventory')
        const channel =
          (process.env.LOKI_RUNNER_PRESENCE_CHANNEL ?? 'local').trim() === 'cloud' ? 'cloud' : 'local'
        try {
          await probeProviderInventory(channel, Date.now(), { force: true })
          await pushNow()
          await ackCommand(base, token, command, { ok: true })
        } catch (e) {
          await ackCommand(base, token, command, {
            ok: false,
            error: redactedErrorText(e) || 'The AI tool check failed',
          })
        }
        console.log(`[poller] handled ${command.type} command ${command.id}`)
        updateStatus({ commandsHandled: currentStatus.commandsHandled + 1 })
        return
      }
      case 'machine_cleanup': {
        // Reading every worktree takes minutes, so the command loop goes on
        // meanwhile. The command stays in hand until it answers: a row
        // served again while it runs is the same job (command-intake).
        if (!goesOn(command.id)) return
        const { planId, only } = validation.command.payload
        void cleanMachine(planId, only)
          .then((text) => ackCommand(base, token, command, { ok: true, text }))
          .catch((e: unknown) =>
            ackCommand(base, token, command, { ok: false, error: redactedErrorText(e) || 'The cleanup failed' }),
          )
          .finally(() => answered(command.id))
        updateStatus({ commandsHandled: currentStatus.commandsHandled + 1 })
        return
      }
      case 'app_update': {
        // Downloading takes a while, so the loop goes on. Loki has the answer
        // before the app that gives it ends.
        if (!goesOn(command.id)) return
        const { updateApp } = await import('./app-update-hook')
        void updateApp(validation.command.payload.anyway)
          .then(async (step) => {
            await ackCommand(base, token, command, { ok: true, text: JSON.stringify(step.answer) })
            step.install?.()
          })
          .catch((e: unknown) =>
            ackCommand(base, token, command, { ok: false, error: redactedErrorText(e) || 'The update failed' }),
          )
          .finally(() => answered(command.id))
        updateStatus({ commandsHandled: currentStatus.commandsHandled + 1 })
        return
      }
      case 'provider_login': {
        // Sign-in panel: spawn the CLI's own login, answer with ONLY the user
        // code and approval link. The CLI keeps waiting for approval on its
        // own; the credential it writes shows as signed in on the next heartbeat.
        const { startProviderLogin } = await import('@/lib/agents/provider-login-run')
        const started = await startProviderLogin(validation.command.payload.provider)
        await ackCommand(
          base,
          token,
          command,
          started.ok
            ? { ok: true, text: JSON.stringify({ code: started.code, url: started.url }) }
            : { ok: false, error: started.error },
        )
        console.log(`[poller] handled ${command.type} command ${command.id}`)
        updateStatus({ commandsHandled: currentStatus.commandsHandled + 1 })
        return
      }
      case 'peek_tab': {
        const { tab, transcript } = validation.command.payload
        // The conversation, from the CLI's own log: answers with no viewer
        // attached and after the screen is gone (session-transcript-read).
        // The items are the command's text; nothing of them is logged.
        if (transcript) {
          const { readSessionTranscript } = await import('./session-transcript-read')
          const read = await readSessionTranscript({ tab, ...transcript })
          await ackCommand(base, token, command, { ok: true, text: JSON.stringify(read) })
          console.log(`[poller] handled ${command.type} (transcript) command ${command.id}`)
          updateStatus({ commandsHandled: currentStatus.commandsHandled + 1 })
          return
        }
        // Owned PTY → its in-memory buffer (non-blocking). No PTY, no screen:
        // there is no other terminal on this machine to dump.
        const content = peekPtyBuffer(tab) ?? `No running agent for "${tab}" on this runner.`
        ok = true
        await ackCommand(base, token, command, { ok, text: content })
        console.log(`[poller] handled ${command.type} command ${command.id}`)
        updateStatus({ commandsHandled: currentStatus.commandsHandled + 1 })
        return
      }
      case 'peek_start': {
        // Live terminal: start streaming this tab's screen to the cloud until a
        // peek_stop (last viewer left). See docs/architecture/embedded-terminal.md.
        // startPeek joins a stream that is already running (no restart, so
        // no reset for the windows already open) and replaces a placeholder
        // started before the AI tool was up with the real byte stream.
        startPeek(base, token, validation.command.payload.tab)
        ok = true
        break
      }
      case 'peek_stop': {
        stopPeek(validation.command.payload.tab)
        ok = true
        break
      }
      case 'remote_revoke': {
        const { revokePortalGrant } = await import('./remote-grant')
        revokePortalGrant()
        if (!process.versions.electron) {
          // The headless agent shows no screen itself: the helper in the
          // person's desktop session does. Untold, it went on showing a
          // session the server no longer knew of. The permission is gone
          // either way, so no helper running is not a failure.
          const helper = await import('./screen-helper')
          await helper.askScreenHelper({ type: 'remote_revoke', base }, 5_000)
          ok = true
          break
        }
        const remote = await import('./remote-host')
        // A question still open here, or a share dialog, ends with it.
        remote.withdrawRemoteStarts()
        await remote.stopRemoteHostAndTell()
        ok = true
        break
      }
      case 'remote_start':
      case 'remote_stop': {
        console.info('[remote]', validation.command.payload.sessionId, validation.command.type, 'claimed')
        // The bundled headless agent stubs electron as an empty module, so a
        // successful import proves nothing. Only a real Electron process hosts.
        const electronHere = Boolean(process.versions.electron)
        if (!electronHere) {
          const helper = await import('./screen-helper')
          const started = await helper.askScreenHelper({
            type: validation.command.type,
            sessionId: validation.command.payload.sessionId,
            permission: validation.command.type === 'remote_start' ? validation.command.payload.permission : undefined,
            base,
          })
          ok = started.ok
          if (started.error) error = started.error
          break
        }
        const remote = await import('./remote-host')
        if (validation.command.type === 'remote_start') {
          const started = await remote.startRemoteHost(
            base,
            token,
            validation.command.payload.sessionId,
            validation.command.payload.permission,
          )
          ok = started.ok
          if (started.error) error = started.error
        } else {
          remote.stopRemoteHost(validation.command.payload.sessionId)
          ok = true
        }
        break
      }
      case 'away_ask': {
        if (!process.versions.electron) {
          ok = false
          error = 'Only Loki Desktop can confirm this.'
          break
        }
        const { dialog } = await import('electron')
        const permission = validation.command.payload.permission
        const nonce = validation.command.payload.nonce
        const answer = await dialog.showMessageBox({
          type: 'question',
          buttons: ['Not now', permission === 'control' ? 'Allow control while away' : 'Allow viewing while away'],
          defaultId: 0,
          cancelId: 0,
          message:
            permission === 'control'
              ? 'Allow control of this computer while you are away?'
              : 'Allow viewing of this computer while you are away?',
          detail: 'Loki asked because you signed in again and asked for this. A web page alone cannot turn it on.',
        })
        const { machineHeaders } = await import('./machine-id')
        const res = await fetch(`${base}/api/machines/${encodeURIComponent(machineId())}/away/confirm`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            ...machineHeaders(),
          },
          body: JSON.stringify({ yes: answer.response === 1, permission, nonce }),
          // One small call: it may fail, it may not hang.
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null)
        ok = Boolean(res?.ok)
        if (!ok) error = 'This computer could not confirm that setting.'
        break
      }
      case 'screen_start':
      case 'screen_stop':
      case 'screen_input': {
        ok = false
        error = 'Watching this computer uses the live session.'
        break
      }
      case 'browser_task': {
        // Not awaited: the operator may take minutes to sign in, and the
        // command loop must keep serving agent work meanwhile. The ack says
        // the window is open; the window itself says when it is their turn.
        const { task } = validation.command.payload
        // Loaded here, not at the top: browser-handoff imports Electron, and
        // this poller is also the headless box-runner's, which runs under
        // plain Node where Electron does not exist. A top-level import
        // crash-looped the cloud builder from 2026-10-11 22:25 UTC (#1152)
        // until this — 220 restarts, every dispatch queued behind it.
        // scripts/test/box-runner-headless.ts keeps Electron out of its graph.
        void import('./browser-handoff')
          .then(({ openBrowserHandoff }) => openBrowserHandoff(task))
          .then((outcome) =>
            console.log(`[poller] browser_task "${task.title}": ${outcome.state}`),
          )
          .catch((e: unknown) =>
            console.error(`[poller] browser_task "${task.title}" failed:`, redactedErrorText(e)),
          )
        ok = true
        text = `Opened "${task.title}" in Loki's browser on this computer. Loki fills it and stops at "${task.handoff.button}".`
        break
      }
    }
  } catch (e) {
    ok = false
    if (e instanceof BuilderFullError) laneHold = e.hold
    // The command's failure text goes to the server, the run and the UI:
    // a clone's error carries git's words (docs/security/secret-redaction.md).
    error = redactedErrorText(e)
  }

  // Drop the dedup sentinel on success so a re-served command (PATCH ack
  // race) doesn't get re-executed. Skip for error paths because retry is
  // the right behavior there.
  if (ok) {
    try { fs.writeFileSync(sentinel, '1', 'utf-8') } catch { /* tmpdir unwritable — fall back to "best effort" */ }
  }

  await ackCommand(base, token, command, { ok, error, verified, warning, text, workspaceId, deliveredAt: injectedAt, sealed, laneHold })

  // Only start metering runs whose prompt actually landed — a nacked dispatch
  // is closed server-side and would never answer done:true.
  if (ok && usageTrack) trackRunUsage(usageTrack)
  // Same bar for the heartbeat: only a run whose prompt landed can make progress.
  if (ok && !warning && progressTrack)
    startRunProgress(base, token, progressTrack.runId, progressTrack.tab, progressTrack.dir)

  if (ok) {
    console.log(`[poller] handled ${command.type} command ${command.id}`)
    updateStatus({ commandsHandled: currentStatus.commandsHandled + 1 })
  } else if (laneHold || /^(?:builder-full|next-idle)\b/.test(error ?? '')) {
    // Held is not refused: the queue offers it again (R140.4).
    console.log(`[poller] waiting ${command.type} command ${command.id}: ${laneHold?.detail ?? error ?? ''}`)
  } else {
    console.warn(`[poller] rejected ${command.type} command ${command.id}: ${error ?? 'unknown error'}`)
    updateStatus({ commandsRejected: currentStatus.commandsRejected + 1 })
  }
}

/** Compute's cleanup: a plan, or what became of the plan a person confirmed. */
async function cleanMachine(planId: string | undefined, only?: 'program'): Promise<string> {
  const { cleanupPlaces, machineInUse, planCleanup, runCleanup } = await import('./machine-cleanup')
  if (!planId) return JSON.stringify({ plan: await planCleanup(cleanupPlaces(), await machineInUse(), Date.now, only) })
  const done = await runCleanup(planId, cleanupPlaces(), machineInUse)
  if (done.ok) await pushNow()
  return JSON.stringify({ done })
}

function assertKnownLaunchAgent(agent: string): void {
  if (!listAgentRegistry().some((entry) => entry.id === agent && entry.capabilities.tabSwitching)) {
    throw new Error(`unknown or non-launchable agent: ${agent}`)
  }
}

function clearHandoffSentinel(tab: string): void {
  try { fs.unlinkSync(`/tmp/agent-handoff-sent-${tab}`) } catch { /* absent */ }
}

function autoContinueSentinel(tab: string): string {
  return `/tmp/${APP_SLUG}-auto-continue-${tab.toLowerCase()}`
}

function applyAutoContinue(tab: string, enabled: boolean): void {
  if (enabled) {
    try { fs.unlinkSync(autoContinueSentinel(tab)) } catch { /* absent */ }
  } else {
    fs.writeFileSync(autoContinueSentinel(tab), 'off', 'utf8')
  }
}

/**
 * Run an agent CLI's installer in an owned PTY named `Install <label>`, so it
 * streams to the web terminal like any agent session. Login-interactive shell
 * for the same reason agent launches use one: PATH is only complete after the
 * profile/nvm chain loads.
 */
async function openInstallerPty(agent: string): Promise<void> {
  const command = getAgentInstallCommand(agent as AgentOption)
  if (!command) throw new Error(`unknown agent for install: ${agent}`)
  const label = listAgentRegistry().find((entry) => entry.id === agent)?.label ?? agent
  const tab = `Install ${label}`
  await executor.provision({
    id: runnerWorkspaceId(tab),
    cwd: os.homedir(),
    command: 'bash',
    args: ['-lic', command],
  })
}

/**
 * Format a tray tooltip from the live status. Pure function so the index/main
 * module can call it without re-implementing the UX shape.
 */
export function formatTrayTooltip(s: PollerStatus): string {
  const head = 'Loki Desktop'
  switch (s.state) {
    case 'idle':
      return `${head} · waiting for token (paste from Settings → Agent tokens)`
    case 'connecting':
      return `${head} · connecting…`
    case 'connected': {
      const ago = s.lastPollAt ? Math.max(0, Math.floor((Date.now() - s.lastPollAt) / 1000)) : null
      const counter = s.commandsHandled > 0 ? ` · ${s.commandsHandled} ran` : ''
      return `${head} · connected${ago !== null ? ` · last poll ${ago}s ago` : ''}${counter}`
    }
    case 'error':
      return `${head} · ${s.lastError ?? 'error'}`
  }
}

/** Close a dialog Claude reports over its composer. True once none is open. */
async function dismissClaudeDialog(tab: string, dir: string): Promise<boolean> {
  for (let i = 0; i < 2; i++) {
    if (!claudeDialogOpen(claudeLiveSessionForDir(readClaudeLiveSessions(), dir))) return true
    writeRawKey(tab, '\x1b')
    await asleep(1500)
  }
  return !claudeDialogOpen(claudeLiveSessionForDir(readClaudeLiveSessions(), dir))
}
