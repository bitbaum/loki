// Run progress heartbeat — see src/lib/run-progress.ts for the contract.
//
// After a dispatch's prompt verifiably landed, this subscribes to the tab's
// owned PTY (same in-memory stream the peek streamer uses; pure, no I/O) and
// reports "still printing" to the cloud at most every RUN_PROGRESS_BEAT_MS.
// The cloud stamps payload.lastProgressAt on the run and appends a `progress`
// event, which is what turns Feedback's "Queued" into "Working · 12 min" and
// lets it call a silent agent stalled instead of guessing.
import { executor } from '@/lib/agent-execution'
import { peekPtyBuffer, ptyAgentForTab, ptyKeepReason, runnerWorkspaceId, terminatePty, writeRawKey } from './pty-runtime'
import { HEAVY_STEP_PROGRESS } from '@/lib/session-keep'
import { detectAuthFailure } from './agent-auth'
import { findShippedPr, salvageShip } from './salvage-ship'
import { salvageSentence } from '@/lib/salvage-plan'
import { newestLog, readRange } from './transcript-streamer'
import { newTranscriptState, reduceTranscriptLine, type TranscriptItem } from '@/lib/claude-transcript'
import { latestRunStep } from '@/lib/run-step'
import { cleanBranchName } from '@/lib/run-branches'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { codexLog } from './session-transcript-read'
import { codexTranscriptItems } from '@/lib/session-transcript'
import { execFile } from 'child_process'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)
import {
  RUN_BLOCKED,
  RUN_PROGRESS_BEAT_MS,
  detectPermissionPrompt,
  sealedAutoApproval,
  shouldBeat,
  shouldDiagnoseSilence,
  shouldCheckShipped,
  SHIPPED_IDLE_MS,
  isRunBusy,
  type RunBlocked,
  type RunBusy,
  type RunProgressBeat,
} from '@/lib/run-progress'

type Track = {
  runId: string
  tab: string
  bytesSinceBeat: number
  lastOutputAt: number
  lastBeatAt: number
  startedAt: number
  unsub: () => void
  timer: ReturnType<typeof setInterval>
  /** The workspace dir, so a silent agent can be asked WHY it is silent. */
  dir: string
  blocked: RunBlocked | null
  question: string | null
  /** At the heavy-step lock (waiting for it, or running under it). */
  busy: RunBusy | null
  /** Last time we asked git/gh whether the agent already shipped its PR. */
  shipCheckedAt: number
}

const tracks = new Map<string, Track>()

export function startRunProgress(
  base: string,
  token: string,
  runId: string,
  tab: string,
  dir: string,
): void {
  stopRunProgress(runId)
  // One agent per tab: a newer run on the same tab supersedes the old track,
  // otherwise the old run would keep looking alive on the new run's output.
  for (const t of tracks.values()) if (t.tab === tab) stopRunProgress(t.runId)
  const now = Date.now()
  const track: Track = {
    runId,
    tab,
    bytesSinceBeat: 0,
    lastOutputAt: now,
    lastBeatAt: now,
    startedAt: now,
    unsub: () => {},
    dir,
    blocked: null,
    question: null,
    busy: null,
    shipCheckedAt: 0,
    timer: setInterval(() => void tick(base, token, runId), Math.min(RUN_PROGRESS_BEAT_MS, 15_000)),
  }
  // subscribe replays the retained buffer synchronously; skip it — the replay
  // is history, not progress.
  let replaying = true
  track.unsub = executor.subscribe(runnerWorkspaceId(tab), 0, (e) => {
    if (replaying) return
    if (e.kind === 'exit') {
      // Say so once, at once, then stop: a dead agent is not Working.
      const code = e.exitCode
      stopRunProgress(runId)
      const why = code == null ? 'the agent process was killed' : `the agent process exited (code ${code})`
      const beat = (question: string) =>
        // Read at the end, after salvage: a branch it made for the agent's
        // leftovers is the run's too.
        currentBranches(dir).then((branches) =>
          sendBeat(base, token, runId, {
            outputBytes: 0,
            lastOutputAt: new Date(track.lastOutputAt).toISOString(),
            blocked: RUN_BLOCKED.EXITED,
            question,
            ...branches,
          }),
        )
      // Work it left behind still ships first (commit, push, draft PR), then
      // one beat closes the run as Failed with the cause and the PR.
      void salvageShip(tab, dir, runId)
        .catch(() => null)
        .then((outcome) => beat(salvageSentence(why, outcome)))
      return
    }
    if (e.kind !== 'output' || !e.data) return
    track.bytesSinceBeat += e.data.length
    track.lastOutputAt = Date.now()
    scheduleSealedApproval(track)
  })
  replaying = false
  tracks.set(runId, track)
}

const SEALED = process.env.LOKI_EXECUTOR === 'sandbox'
const approvalTimers = new Map<string, ReturnType<typeof setTimeout>>()
const lastApprovalAt = new Map<string, number>()

/** Answer Gemini's "Allow once" in a sealed build once the menu settles. */
function scheduleSealedApproval(t: Track): void {
  if (!SEALED) return
  clearTimeout(approvalTimers.get(t.runId))
  approvalTimers.set(
    t.runId,
    setTimeout(() => {
      approvalTimers.delete(t.runId)
      if (!tracks.has(t.runId)) return
      if (Date.now() - (lastApprovalAt.get(t.runId) ?? 0) < 3000) return
      const asked = sealedAutoApproval(peekPtyBuffer(t.tab) ?? '', ptyAgentForTab(t.tab), SEALED)
      if (!asked) return
      lastApprovalAt.set(t.runId, Date.now())
      console.log(`[sealed-approve] ${t.tab} run ${t.runId}: answered "Allow once" to: ${asked}`)
      writeRawKey(t.tab, '\r')
    }, 800),
  )
}

export function stopRunProgress(runId: string): void {
  const t = tracks.get(runId)
  if (!t) return
  clearInterval(t.timer)
  t.unsub()
  tracks.delete(runId)
}

async function tick(base: string, token: string, runId: string): Promise<void> {
  const t = tracks.get(runId)
  if (!t) return
  // Silence has two meanings and the operator can only act on one. Before
  // deciding whether to beat, work out whether this quiet agent is thinking or
  // waiting for a human — the runner is the only thing that can tell.
  // A tool-approval prompt is checked on every tick, not only after the long
  // silence: the agent is waiting on a human the moment it asks, and its
  // spinner may keep redrawing (Gemini 0.65 at "Allow execution of [Shell]?",
  // 2026-10-21, shown as Working).
  const screen = peekPtyBuffer(t.tab) ?? ''
  // In a sealed build Loki answers Gemini's own approvals (scheduleSealedApproval).
  const asked = sealedAutoApproval(screen, ptyAgentForTab(t.tab), SEALED) ? null : detectPermissionPrompt(screen)
  if (asked) {
    const changed = t.blocked !== RUN_BLOCKED.PERMISSION || t.question !== asked
    t.blocked = RUN_BLOCKED.PERMISSION
    t.question = asked
    // Say it now, not at the next 45s beat.
    if (changed) t.lastBeatAt = 0
  } else if (shouldDiagnoseSilence(t)) {
    t.blocked = detectAuthFailure(t.dir, {
      agent: ptyAgentForTab(t.tab) ?? undefined,
      since: t.startedAt,
      screen,
    })
      ? RUN_BLOCKED.AUTH
      : null
    t.question = null
  } else if (t.bytesSinceBeat > 0) {
    t.blocked = null
    t.question = null
  }
  // Quiet at the heavy-step lock is work: waiting its turn for a typecheck or
  // a test run prints nothing for as long as another session's takes. So is
  // quiet while a command of its own runs (a verify in the background). Lock,
  // waiter and watcher records are files, so this costs three reads (no git).
  const keep = ptyKeepReason(t.tab, { withWork: false })
  t.busy = isRunBusy(keep) ? keep : null
  // Done is the agent's own PR, open, at exactly what it left checked out,
  // while it sits quiet at its prompt: close the run Done with that link and
  // stop the agent, instead of "Working" until a reaper.
  if (!t.blocked && !t.busy && shouldCheckShipped(t)) {
    t.shipCheckedAt = Date.now()
    const url = await findShippedPr(t.tab, t.dir, t.startedAt)
    if (url && tracks.get(runId) === t && Date.now() - t.lastOutputAt >= SHIPPED_IDLE_MS) {
      stopRunProgress(runId)
      console.log(`[run-done] ${t.tab} run ${runId}: agent shipped ${url} and is idle; closing Done`)
      const answer = await sendBeat(base, token, runId, {
        outputBytes: 0,
        lastOutputAt: new Date(t.lastOutputAt).toISOString(),
        blocked: null,
        shipped: url,
        ...(await currentBranches(t.dir)),
      })
      // Stop the agent only when the server closed THIS run with that pull
      // request. A run already closed another way answers live:false too, and
      // its session may by now be serving the next run.
      if (answer?.closed === true) {
        await terminatePty(t.tab, 'exit').catch((e) => console.warn('[run-done] stop failed:', (e as Error).message))
      }
      return
    }
  }
  const decision = shouldBeat(t)
  if (decision === 'stop') { stopRunProgress(runId); return }
  if (decision === 'wait') return
  const activity = await sessionLogActivity(t).catch(() => null)
  const step = activity?.step
  const branches = await currentBranches(t.dir)
  const beat: RunProgressBeat = {
    outputBytes: t.bytesSinceBeat,
    lastOutputAt: new Date(t.lastOutputAt).toISOString(),
    blocked: t.blocked,
    ...(t.question ? { question: t.question } : {}),
    ...(t.busy ? { busy: t.busy, step: HEAVY_STEP_PROGRESS[t.busy] } : step ? { step } : {}),
    ...(activity ? { lastLogAt: activity.lastLogAt } : {}),
    ...branches,
  }
  t.bytesSinceBeat = 0
  t.lastBeatAt = Date.now()
  await sendBeat(base, token, runId, beat)
}

async function sendBeat(
  base: string,
  token: string,
  runId: string,
  beat: RunProgressBeat,
): Promise<{ live?: boolean; closed?: boolean } | null> {
  try {
    const res = await fetch(`${base}/api/control/runs/${runId}/progress`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(beat),
      signal: AbortSignal.timeout(5000),
    })
    // The cloud answers live:false once the run is closed — nothing left to
    // report on. A 404 means the same (run pruned).
    if (res.status === 404) { stopRunProgress(runId); return null }
    const body = (await res.json().catch(() => null)) as { live?: boolean; closed?: boolean } | null
    if (body && body.live === false) stopRunProgress(runId)
    return body
  } catch (e) {
    // Telemetry: the next tick retries; bytes since then are counted again.
    console.warn('[run-progress] beat failed:', (e as Error).message)
    return null
  }
}

/**
 * The branch the agent's checkout is on, so the server can tell this run's
 * pull request from one somebody else opened meanwhile (lib/run-branches).
 * Null outside a repository or on a detached HEAD.
 */
async function currentBranches(dir: string): Promise<Pick<RunProgressBeat, 'branch' | 'upstream'>> {
  const git = (args: string[]) =>
    execFileAsync('git', ['-C', dir, ...args], { timeout: 5000 })
      .then(({ stdout }) => stdout.trim())
      .catch(() => '')
  const [head, tracking, originHead] = await Promise.all([
    git(['rev-parse', '--abbrev-ref', 'HEAD']),
    git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']),
    git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']),
  ])
  // The repository's default branch is everybody's: being on it attributes
  // nothing, whatever it is called (main, dev, production).
  const defaultBranch = originHead.replace(/^origin\//, '')
  const keep = (name: string) => {
    const clean = cleanBranchName(name)
    return clean && clean !== defaultBranch ? clean : undefined
  }
  const branch = keep(head)
  const upstream = keep(tracking.replace(/^[^/]+\//, ''))
  return {
    ...(branch ? { branch } : {}),
    ...(upstream && upstream !== branch ? { upstream } : {}),
  }
}

/** Only the end of the log is read: the newest step is all a beat carries. */
const STEP_TAIL_BYTES = 96_000

/**
 * What the agent is doing now, from the tail of its own session log — the
 * same log the conversation view reads, so a Control card can say "Editing
 * Header.tsx" with nobody watching. Null for agents that keep no Claude log.
 */
async function sessionLogActivity(track: Track): Promise<{ step: string | null; lastLogAt: string } | null> {
  const agent = ptyAgentForTab(track.tab)
  const codex = agent === 'codex'
  if (!codex && agent !== 'claude') return null
  const file = codex
    ? await codexLog(track.dir, homedir())
    : (await newestLog(track.dir))?.file
  if (!file) return null
  const { size, mtime } = await stat(file)
  if (mtime.getTime() < track.startedAt) return null
  const start = Math.max(0, size - STEP_TAIL_BYTES)
  const lines = (await readRange(file, start, size)).split('\n')
  if (start > 0) lines.shift()
  const lastLogAt = mtime.toISOString()
  if (codex) {
    const latest = codexTranscriptItems(lines.join('\n'), 1)[0]
    return { lastLogAt, step: latest?.role === 'tool' ? latest.tool ?? null : latest?.text ?? null }
  }
  const state = newTranscriptState()
  const items: TranscriptItem[] = []
  for (const line of lines) items.push(...reduceTranscriptLine(state, line))
  return { lastLogAt, step: latestRunStep(items) }
}
