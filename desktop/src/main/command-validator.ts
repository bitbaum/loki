/**
 * Typed IPC boundary for cloud-dispatched pending_commands rows.
 *
 * Pre-v0.7 the poller did `command.payload as { tab?: string; prompt?: string }`
 * — an unchecked cast. That worked while the cloud was the only source of
 * commands and we trusted its serialization. Once the autonomous scheduler
 * (Change 5) starts INSERT'ing pending_commands unattended via cron, the
 * boundary needs to refuse:
 *   - unknown command.type values (a misconfigured cron typo)
 *   - missing required payload fields (the cron forgot to attach a tab)
 *   - non-string fields where strings are expected (DB corruption, manual
 *     INSERT with wrong types)
 *
 * Hand-rolled guards rather than zod because the desktop main-process
 * bundle stays lean — adding a runtime validation dep for one function
 * is overkill. If we add more command types in the desktop's pipeline,
 * revisit the dep tradeoff.
 *
 * Mirrors the per-type payload contracts defined in
 * src/db/schema/pending-commands.ts on the cloud side. The executable type
 * list is shared through src/lib/pending-command-contract.ts.
 */

import { isShellCommandType, isShellTab } from '@/lib/shell-session'
import { homeCommandRefusal } from '@/lib/home-terminal'
import { isHandoffBranch } from '@/lib/handoff/branch'
import { isFleetRunnerCommandType } from '@/lib/pending-command-contract'
import { parseAgentImages, type AgentImage } from '@/lib/agent-attachments'
import { resolveBrowserTask, type BrowserTask } from '@/config/browser-tasks'
import { isTranscriptProvider, type TranscriptProvider } from '@/lib/transcript-providers'
import { parseScreenInput, type ScreenInput } from '@/lib/computer-screen'

export interface InjectCommand {
  type: 'inject'
  payload: {
    tab: string
    prompt: string
    /** Screenshots the runner writes to files (lib/agent-attachments). */
    attachments?: AgentImage[]
    /** Optional model + adapter hints — daemon-bash respects these but the
     *  desktop's inject path just types into the existing zellij tab, so
     *  we accept-but-don't-act on them rather than rejecting. */
    promptKey?: string
    promptLabel?: string
    adapter?: string
    model?: string
    projectId?: string | null
    projectKey?: string
    runId?: string
    sessionId?: string
  }
}

export interface TabCommand {
  type: 'close_tab'
  payload: {
    tab: string
    /** Loki's own close (a run closed, a one-off sat idle), not a person's:
     *  the builder keeps a session that is at the heavy-step lock or holds
     *  work that is nowhere else (lib/session-keep). */
    auto?: boolean
    /** A person's: put its uncommitted work on a branch first, and leave it
     *  open when that fails (lib/agent-execution/save-work). */
    saveWork?: boolean
    /** Its work goes on elsewhere: send all of it to this branch of the
     *  project's repository first (lib/agent-execution/send-work). */
    sendTo?: string
  }
}

export interface LaunchAgentCommand {
  type: 'launch_agent'
  payload: {
    tab: string
    dir: string
    agent: string
    model?: string
    /** The session's label (`claude --name`). */
    name?: string
    initialPrompt?: string
    /** Continue the project's last Claude conversation instead of a new one. */
    resume?: boolean
    /** Open the home terminal (lib/home-terminal), not a project's agent. */
    home?: boolean
    /** Optional existing Zellij session to attach to when opening the home terminal. */
    zellijSession?: string
    /** Optional tool to launch inside a fresh home terminal (claude | codex | gemini | shell). */
    homeTool?: 'claude' | 'codex' | 'gemini' | 'shell'
    /** The branch the worktree is cut from. */
    baseBranch?: string
    effort?: string
    permission?: 'ask' | 'auto' | 'full'
    /** Work in this kept worktree instead of cutting a new one. */
    worktreeDir?: string
    /** Go on with this tab's session, whose AI tool (named here) ran out. */
    takeOverFrom?: string
  }
}

export interface OpenShellCommand {
  type: 'open_shell'
  /** `fk`: the tab's key for the sealed key lane (shell-key-lane.ts), when the
   *  web app sent one. */
  payload: { tab: string; cols?: number; rows?: number; fk?: string }
}

export interface DispatchCommand {
  type: 'dispatch'
  payload: {
    tab: string
    dir: string
    agent: string
    prompt: string
    /** Screenshots the runner writes to files (lib/agent-attachments). */
    attachments?: AgentImage[]
    model?: string
    promptKey?: string
    promptLabel?: string
    projectKey?: string
    runId?: string
    sessionId?: string
    /** The session's label (`claude --name`). */
    name?: string
    /** Reopen the tab's ended session in its own worktree (resume in place). */
    resume?: boolean
    /** The run whose worktree a resume reopens. */
    resumeOf?: string
    /** The caller named this model: reopen a live session on it when idle. */
    applyModel?: boolean
    /** The branch the worktree is cut from. */
    baseBranch?: string
    /** How hard a new session thinks; a live one keeps its own. */
    effort?: string
  }
}

export interface SwitchAgentCommand {
  type: 'switch_agent'
  payload: {
    tab: string
    dir: string
    toAgent: string
    fromAgent?: string
    model?: string
  }
}

export interface AutoContinueCommand {
  type: 'auto_continue'
  payload: {
    tab: string
    enabled: boolean
  }
}

export interface InstallCliCommand {
  type: 'install_cli'
  payload: {
    agent: string
  }
}

export interface ProviderLoginCommand {
  type: 'provider_login'
  payload: {
    provider: string
  }
}

export interface ProviderCheckCommand {
  type: 'provider_check'
  payload: Record<string, never>
}

export interface MachineCleanupCommand {
  type: 'machine_cleanup'
  /** No plan id: make a plan. With one: do that plan, which a person confirmed. */
  payload: { planId?: string; only?: 'program' }
}

export interface AppUpdateCommand {
  type: 'app_update'
  /** Go on although sessions are working: the person was told and said so. */
  payload: { anyway: boolean }
}

export interface ReviewRunCommand {
  type: 'review_run'
  payload: {
    reviewId: string
    endpoint: string
    token: string
    source: string
  }
}

export interface PeekTabCommand {
  type: 'peek_tab'
  payload: {
    tab: string
    /** Read the conversation from the CLI's log instead of the screen. */
    transcript?: { last: number; provider?: TranscriptProvider; dir?: string; sessionId?: string }
  }
}

export interface PeekStreamCommand {
  type: 'peek_start' | 'peek_stop'
  payload: {
    tab: string
  }
}

/** The computer's screen in Loki (lib/computer-screen). The input is parsed
 *  again here, so a row can only ever press an allowed key or a point. */
export type ScreenCommand =
  | { type: 'screen_start'; payload: { allowViewAway: boolean } }
  | { type: 'screen_stop'; payload: Record<string, never> }
  | { type: 'away_ask'; payload: { permission: 'view' | 'control'; nonce: string } }
  | { type: 'screen_input'; payload: { input: ScreenInput } }

export type RemoteCommand =
  | { type: 'remote_start'; payload: { sessionId: string; permission: 'view' | 'control' } }
  | { type: 'remote_stop'; payload: { sessionId: string } }
  | { type: 'remote_revoke'; payload: Record<string, never> }

/** A form to fill in Loki's browser window. Resolved from a named recipe on
 *  THIS side too, so a row can never carry free-form steps or a raw url. */
export interface BrowserTaskCommand {
  type: 'browser_task'
  payload: { task: BrowserTask }
}

/** Every command type the desktop is allowed to execute today. Adding a
 *  new type means: extend this union + write a guard + handle it in poller. */
export type ValidatedCommand =
  | InjectCommand
  | DispatchCommand
  | TabCommand
  | LaunchAgentCommand
  | OpenShellCommand
  | SwitchAgentCommand
  | AutoContinueCommand
  | InstallCliCommand
  | ProviderLoginCommand
  | ProviderCheckCommand
  | MachineCleanupCommand
  | AppUpdateCommand
  | ReviewRunCommand
  | PeekTabCommand
  | PeekStreamCommand
  | BrowserTaskCommand
  | ScreenCommand
  | RemoteCommand

export type ValidationResult =
  | { ok: true; command: ValidatedCommand }
  | { ok: false; error: string }

/**
 * Validate a raw command row pulled from /api/control/commands or the
 * bridge SSE payload. Returns either a tagged-union narrowed command or
 * a structured error explaining the rejection.
 */
export function validateCommand(raw: unknown): ValidationResult {
  if (!isObject(raw)) {
    return { ok: false, error: 'Command must be an object' }
  }
  const type = (raw as { type?: unknown }).type
  if (typeof type !== 'string') {
    return { ok: false, error: 'Command.type must be a string' }
  }
  const payload = (raw as { payload?: unknown }).payload
  if (!isObject(payload)) {
    return { ok: false, error: 'Command.payload must be an object' }
  }

  if (!isFleetRunnerCommandType(type)) {
    return {
      ok: false,
      error: `Loki Desktop does not handle command type '${type}'. Add it to command-validator.ts when you wire a new executor.`,
    }
  }

  // A shell tab takes only open / close / peek. An inject, dispatch or agent
  // switch aimed at one would type words someone else wrote into a shell.
  if (typeof payload.tab === 'string' && isShellTab(payload.tab) && !isShellCommandType(type)) {
    return { ok: false, error: `'${type}' cannot target a shell tab` }
  }

  // The home terminal is the owner's own Claude: opened, closed and shown,
  // never typed into by a queued command (lib/home-terminal).
  const homeRefusal = homeCommandRefusal(type, payload)
  if (homeRefusal) return { ok: false, error: homeRefusal }

  switch (type) {
    case 'inject':
      return validateInject(payload)
    case 'dispatch':
      return validateDispatch(payload)
    case 'close_tab':
      return validateTab(type, payload)
    case 'launch_agent':
      return validateLaunchAgent(payload)
    case 'open_shell':
      return validateOpenShell(payload)
    case 'switch_agent':
      return validateSwitchAgent(payload)
    case 'auto_continue':
      return validateAutoContinue(payload)
    case 'install_cli':
      return validateInstallCli(payload)
    case 'provider_login':
      return validateProviderLogin(payload)
    case 'provider_check':
      return { ok: true, command: { type: 'provider_check', payload: {} } }
    case 'machine_cleanup': {
      const { planId } = payload
      if (planId !== undefined && (typeof planId !== 'string' || !/^[0-9a-f]{8}$/.test(planId))) {
        return { ok: false, error: 'machine_cleanup: not a plan id' }
      }
      const only = payload.only === 'program' ? { only: 'program' as const } : {}
      return { ok: true, command: { type, payload: planId ? { planId } : only } }
    }
    case 'app_update':
      return { ok: true, command: { type, payload: { anyway: payload.anyway === true } } }
    case 'review_run':
      return validateReviewRun(payload)
    case 'peek_tab':
      return validatePeekTab(payload)
    case 'peek_start':
    case 'peek_stop':
      return validatePeekStream(type, payload)
    case 'screen_start':
      return {
        ok: true,
        command: { type: 'screen_start', payload: { allowViewAway: payload.allowViewAway === true } },
      }
    case 'screen_stop':
      return { ok: true, command: { type: 'screen_stop', payload: {} } }
    case 'away_ask': {
      const permission = payload.permission === 'control' ? 'control' : payload.permission === 'view' ? 'view' : null
      const nonce = typeof payload.nonce === 'string' && /^[0-9a-f]{32}$/.test(payload.nonce) ? payload.nonce : null
      if (!permission || !nonce) return { ok: false, error: 'away_ask: permission or nonce missing' }
      return { ok: true, command: { type: 'away_ask', payload: { permission, nonce } } }
    }
    case 'screen_input': {
      const parsed = parseScreenInput(payload.input)
      if (!parsed.ok) return { ok: false, error: `screen_input: ${parsed.error}` }
      return { ok: true, command: { type: 'screen_input', payload: { input: parsed.input } } }
    }
    case 'remote_start': {
      const sessionId = payload.sessionId
      if (typeof sessionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(sessionId)) {
        return { ok: false, error: 'remote_start: session missing' }
      }
      const permission = payload.permission === 'control' ? 'control' : 'view'
      return { ok: true, command: { type: 'remote_start', payload: { sessionId, permission } } }
    }
    case 'remote_stop': {
      const sessionId = payload.sessionId
      if (typeof sessionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(sessionId)) {
        return { ok: false, error: 'remote_stop: session missing' }
      }
      return { ok: true, command: { type: 'remote_stop', payload: { sessionId } } }
    }
    case 'remote_revoke': {
      return { ok: true, command: { type: 'remote_revoke', payload: {} } }
    }
    case 'browser_task': {
      const task = resolveBrowserTask(payload.recipe, payload.params)
      if (!task) return { ok: false, error: `browser_task: unknown recipe or invalid params (${String(payload.recipe)})` }
      return { ok: true, command: { type: 'browser_task', payload: { task } } }
    }
  }
}

function validatePeekTab(payload: Record<string, unknown>): ValidationResult {
  const tab = payload.tab
  if (typeof tab !== 'string' || tab.trim().length === 0) {
    return { ok: false, error: "peek_tab payload missing required string 'tab'" }
  }
  // `transcript`: answer with the session's conversation from the CLI's own
  // log (session-transcript-read) instead of its screen.
  const want = payload.transcript
  if (want && typeof want === 'object') {
    const w = want as Record<string, unknown>
    const last = typeof w.last === 'number' && w.last > 0 ? Math.min(Math.floor(w.last), 200) : 20
    return {
      ok: true,
      command: {
        type: 'peek_tab',
        payload: {
          tab,
          transcript: {
            last,
            ...(isTranscriptProvider(w.provider) ? { provider: w.provider } : {}),
            ...(typeof w.dir === 'string' && w.dir.trim() ? { dir: w.dir } : {}),
            ...(typeof w.sessionId === 'string' && /^[0-9a-f-]{8,64}$/i.test(w.sessionId)
              ? { sessionId: w.sessionId }
              : {}),
          },
        },
      },
    }
  }
  return { ok: true, command: { type: 'peek_tab', payload: { tab } } }
}

function validatePeekStream(type: 'peek_start' | 'peek_stop', payload: Record<string, unknown>): ValidationResult {
  const tab = payload.tab
  if (typeof tab !== 'string' || tab.trim().length === 0) {
    return { ok: false, error: `${type} payload missing required string 'tab'` }
  }
  return { ok: true, command: { type, payload: { tab } } }
}

function validateInject(payload: Record<string, unknown>): ValidationResult {
  const tab = payload.tab
  const prompt = payload.prompt
  if (typeof tab !== 'string' || tab.trim().length === 0) {
    return { ok: false, error: "Inject payload missing required string 'tab'" }
  }
  if (typeof prompt !== 'string' || prompt.length === 0) {
    return { ok: false, error: "Inject payload missing required string 'prompt'" }
  }
  // Optional fields — accept if absent or if the right primitive type;
  // refuse if present-but-wrong-type so the boundary catches drift early.
  for (const field of ['promptKey', 'promptLabel', 'adapter', 'model', 'projectKey', 'runId', 'sessionId'] as const) {
    const v = payload[field]
    if (v !== undefined && typeof v !== 'string') {
      return { ok: false, error: `Inject payload field '${field}' must be a string if present` }
    }
  }
  if (payload.projectId !== undefined && payload.projectId !== null && typeof payload.projectId !== 'string') {
    return { ok: false, error: "Inject payload field 'projectId' must be a string or null if present" }
  }
  const injectImages = parseAgentImages(payload.attachments)
  if (!injectImages.ok) return { ok: false, error: `Inject payload: ${injectImages.error}` }

  return {
    ok: true,
    command: {
      type: 'inject',
      payload: {
        tab,
        prompt,
        promptKey: payload.promptKey as string | undefined,
        promptLabel: payload.promptLabel as string | undefined,
        adapter: payload.adapter as string | undefined,
        model: payload.model as string | undefined,
        projectId: (payload.projectId ?? null) as string | null,
        projectKey: payload.projectKey as string | undefined,
        runId: payload.runId as string | undefined,
        sessionId: payload.sessionId as string | undefined,
        ...(injectImages.images.length > 0 ? { attachments: injectImages.images } : {}),
      },
    },
  }
}

function validateDispatch(payload: Record<string, unknown>): ValidationResult {
  const tab = payload.tab
  const dir = payload.dir
  const agent = payload.agent
  const prompt = payload.prompt
  if (typeof tab !== 'string' || tab.trim().length === 0) {
    return { ok: false, error: "dispatch payload missing required string 'tab'" }
  }
  if (typeof dir !== 'string' || dir.trim().length === 0) {
    return { ok: false, error: "dispatch payload missing required string 'dir'" }
  }
  if (typeof agent !== 'string' || agent.trim().length === 0) {
    return { ok: false, error: "dispatch payload missing required string 'agent'" }
  }
  if (typeof prompt !== 'string' || prompt.length === 0) {
    return { ok: false, error: "dispatch payload missing required string 'prompt'" }
  }
  for (const field of ['model', 'promptKey', 'promptLabel', 'projectKey', 'runId', 'sessionId', 'name', 'resumeOf', 'baseBranch', 'effort'] as const) {
    const v = payload[field]
    if (v !== undefined && typeof v !== 'string') {
      return { ok: false, error: `dispatch payload field '${field}' must be a string if present` }
    }
  }
  const dispatchImages = parseAgentImages(payload.attachments)
  if (!dispatchImages.ok) return { ok: false, error: `dispatch payload: ${dispatchImages.error}` }
  return {
    ok: true,
    command: {
      type: 'dispatch',
      payload: {
        tab,
        dir,
        agent,
        prompt,
        model: payload.model as string | undefined,
        promptKey: payload.promptKey as string | undefined,
        promptLabel: payload.promptLabel as string | undefined,
        projectKey: payload.projectKey as string | undefined,
        runId: payload.runId as string | undefined,
        sessionId: payload.sessionId as string | undefined,
        name: payload.name as string | undefined,
        resume: payload.resume === true ? true : undefined,
        resumeOf: payload.resume === true ? (payload.resumeOf as string | undefined) : undefined,
        applyModel: payload.applyModel === true ? true : undefined,
        ...(typeof payload.baseBranch === 'string' && payload.baseBranch.trim()
          ? { baseBranch: payload.baseBranch.trim() }
          : {}),
        ...(typeof payload.effort === 'string' && payload.effort.trim() ? { effort: payload.effort.trim() } : {}),
        ...(dispatchImages.images.length > 0 ? { attachments: dispatchImages.images } : {}),
      },
    },
  }
}

function validateTab(type: 'close_tab', payload: Record<string, unknown>): ValidationResult {
  const tab = payload.tab
  if (typeof tab !== 'string' || tab.trim().length === 0) {
    return { ok: false, error: `${type} payload missing required string 'tab'` }
  }
  return {
    ok: true,
    command: {
      type,
      payload: {
        tab,
        ...(payload.auto === true ? { auto: true } : {}),
        ...(payload.saveWork === true ? { saveWork: true } : {}),
        ...(typeof payload.sendTo === 'string' && isHandoffBranch(payload.sendTo) ? { sendTo: payload.sendTo } : {}),
      },
    },
  }
}

function validateOpenShell(payload: Record<string, unknown>): ValidationResult {
  const tab = payload.tab
  if (typeof tab !== 'string' || !isShellTab(tab)) {
    return { ok: false, error: "open_shell payload needs a shell tab name ('loki-shell-' and 8 hex digits)" }
  }
  const size = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1000 ? v : undefined)
  const fk = typeof payload.fk === 'string' ? payload.fk : undefined
  return { ok: true, command: { type: 'open_shell', payload: { tab, cols: size(payload.cols), rows: size(payload.rows), ...(fk ? { fk } : {}) } } }
}

function validateLaunchAgent(payload: Record<string, unknown>): ValidationResult {
  const tab = payload.tab
  const dir = payload.dir
  const agent = payload.agent
  if (typeof tab !== 'string' || tab.trim().length === 0) {
    return { ok: false, error: "launch_agent payload missing required string 'tab'" }
  }
  if (typeof dir !== 'string' || dir.trim().length === 0) {
    return { ok: false, error: "launch_agent payload missing required string 'dir'" }
  }
  if (typeof agent !== 'string' || agent.trim().length === 0) {
    return { ok: false, error: "launch_agent payload missing required string 'agent'" }
  }
  for (const field of ['model', 'initialPrompt', 'name', 'baseBranch', 'effort', 'permission', 'worktreeDir', 'takeOverFrom'] as const) {
    const v = payload[field]
    if (v !== undefined && typeof v !== 'string') {
      return { ok: false, error: `launch_agent payload field '${field}' must be a string if present` }
    }
  }
  return {
    ok: true,
    command: {
      type: 'launch_agent',
      payload: {
        tab,
        dir,
        agent,
        model: payload.model as string | undefined,
        name: payload.name as string | undefined,
        initialPrompt: payload.initialPrompt as string | undefined,
        resume: payload.resume === true ? true : undefined,
        ...(payload.home === true ? { home: true } : {}),
        ...(typeof payload.zellijSession === 'string' &&
        /^(?:(?:abduco|tmux|zellij):)?[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(
          payload.zellijSession.trim(),
        )
          ? { zellijSession: payload.zellijSession.trim() }
          : {}),
        ...(payload.homeTool === 'claude' ||
        payload.homeTool === 'codex' ||
        payload.homeTool === 'gemini' ||
        payload.homeTool === 'shell'
          ? { homeTool: payload.homeTool }
          : {}),
        ...(typeof payload.baseBranch === 'string' && payload.baseBranch.trim()
          ? { baseBranch: payload.baseBranch.trim() }
          : {}),
        ...(typeof payload.effort === 'string' && payload.effort.trim()
          ? { effort: payload.effort.trim() }
          : {}),
        ...(typeof payload.worktreeDir === 'string' && payload.worktreeDir.trim()
          ? { worktreeDir: payload.worktreeDir.trim() }
          : {}),
        ...(typeof payload.takeOverFrom === 'string' && payload.takeOverFrom.trim()
          ? { takeOverFrom: payload.takeOverFrom.trim() }
          : {}),
        ...(payload.permission === 'ask' || payload.permission === 'auto' || payload.permission === 'full'
          ? { permission: payload.permission }
          : {}),
      },
    },
  }
}

function validateSwitchAgent(payload: Record<string, unknown>): ValidationResult {
  const tab = payload.tab
  const dir = payload.dir
  const toAgent = payload.toAgent
  if (typeof tab !== 'string' || tab.trim().length === 0) {
    return { ok: false, error: "switch_agent payload missing required string 'tab'" }
  }
  if (typeof dir !== 'string' || dir.trim().length === 0) {
    return { ok: false, error: "switch_agent payload missing required string 'dir'" }
  }
  if (typeof toAgent !== 'string' || toAgent.trim().length === 0) {
    return { ok: false, error: "switch_agent payload missing required string 'toAgent'" }
  }
  for (const field of ['fromAgent', 'model'] as const) {
    const v = payload[field]
    if (v !== undefined && typeof v !== 'string') {
      return { ok: false, error: `switch_agent payload field '${field}' must be a string if present` }
    }
  }
  return {
    ok: true,
    command: {
      type: 'switch_agent',
      payload: {
        tab,
        dir,
        toAgent,
        fromAgent: payload.fromAgent as string | undefined,
        model: payload.model as string | undefined,
      },
    },
  }
}

function validateAutoContinue(payload: Record<string, unknown>): ValidationResult {
  const tab = payload.tab
  const enabled = payload.enabled
  if (typeof tab !== 'string' || tab.trim().length === 0) {
    return { ok: false, error: "auto_continue payload missing required string 'tab'" }
  }
  if (typeof enabled !== 'boolean') {
    return { ok: false, error: "auto_continue payload missing required boolean 'enabled'" }
  }
  return { ok: true, command: { type: 'auto_continue', payload: { tab, enabled } } }
}

// Only the tools whose sign-in may start from Loki. Grok is locked: the runner
// refuses it even if a row names it. Cursor is asked for only where the
// account turned it on (the login route).
const LOGIN_PROVIDERS = ['claude', 'codex', 'gemini', 'cursor']
function validateProviderLogin(payload: Record<string, unknown>): ValidationResult {
  const provider = payload.provider
  if (typeof provider !== 'string' || !LOGIN_PROVIDERS.includes(provider)) {
    return { ok: false, error: "provider_login payload 'provider' must be claude, codex, gemini or cursor" }
  }
  return { ok: true, command: { type: 'provider_login', payload: { provider } } }
}

function validateInstallCli(payload: Record<string, unknown>): ValidationResult {
  const agent = payload.agent
  if (typeof agent !== 'string' || agent.trim().length === 0) {
    return { ok: false, error: "install_cli payload missing required string 'agent'" }
  }
  return { ok: true, command: { type: 'install_cli', payload: { agent } } }
}

const REVIEW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function validateReviewRun(payload: Record<string, unknown>): ValidationResult {
  const reviewId = payload.reviewId
  const endpoint = payload.endpoint
  const token = payload.token
  const source = payload.source
  if (typeof reviewId !== 'string' || !REVIEW_ID.test(reviewId)) {
    return { ok: false, error: "review_run payload missing required review id" }
  }
  for (const [field, value] of [
    ['endpoint', endpoint],
    ['source', source],
  ] as const) {
    if (typeof value !== 'string' || !/^https?:\/\//.test(value)) {
      return { ok: false, error: `review_run payload '${field}' must be an http(s) address` }
    }
  }
  if (typeof token !== 'string' || token.trim().length < 16) {
    return { ok: false, error: "review_run payload missing required token" }
  }
  return {
    ok: true,
    command: {
      type: 'review_run',
      payload: {
        reviewId,
        endpoint: endpoint as string,
        token,
        source: source as string,
      },
    },
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}
