/**
 * Runner-side PTY execution — the Loki Desktop owning each agent's PTY directly
 * instead of puppeting zellij. Reuses the exact same Executor + launch helper the
 * server uses (src/lib/agent-execution), so a launch on the runner is byte-for-byte
 * the launch on the box: `bash -lic <registry launch command>` in an owned PTY.
 *
 * Why: a zellij `action go-to-tab-name` blocks forever on a detached session (a
 * headless/unattended laptop has no attached client), which is what made
 * launch/dispatch into revampit/kivvi time out. Owning the PTY removes the
 * dependency on an attached human terminal entirely.
 *
 * The owned PTY is the only place an agent runs on this runner. A tab with no
 * live workspace has no agent; inject fails loudly and the cloud dispatches a
 * cold start instead. There is no zellij path to fall back to.
 */
import fs from "fs";
import os from "os";
import { executor } from "@/lib/agent-execution";
import { isShellTab } from "@/lib/shell-session";
import { isHomeTab, isPersonTab } from "@/lib/home-terminal";
import { BuilderFullError, agentLimitRefusal, quietSessions, sessionToPark } from "@/lib/agent-session-limit";
import { detectSessionWaiting } from "@/lib/agents/session-steering";
import { readHeavyLock, readHeavyLockWaiters } from "./session-liveness";
import { forgetSessionFolderWork, sessionKeep, sessionWatchFile } from "./session-work";
import { deferredClosesDue, type SessionKeepReason } from "@/lib/session-keep";
import { agentIdleCloseMs, idleSessionsToClose } from "@/lib/idle-sessions";
import { provisionAgentWorkspace } from "@/lib/agent-execution/launch";
import { commandGuardFiles, sealedSessions } from "@/lib/command-guard";
import { shellCheckLine, shellPreflightFailure } from "@/lib/agent-execution/shell-preflight";
import { readConnectorApprovals } from "@/lib/agents/codex";
import { isTemporaryFolder } from "@/lib/agent-execution/folder-storage";
import { unsentAfter } from "@/lib/unsent-input";
import type { AgentOption } from "@/lib/agent-registry";
import { lokiUpdatesTools } from "@/lib/agents/tool-updates";
import { keepClaudeStarting } from "./claude-start";
import { missingAgentReason } from "@/lib/agents/launch-check";
import { ensureGrokWorkspaceTrusted } from "./grok-prep";
import { fetchWorkspaceSource, repoTokenEnv } from "./workspace-source";
import { baseProjectKey } from "@/lib/run-tab";
import { looksLikeAgentCapacityIssue } from "@/lib/agent-resolution";
import { EXIT_SETTLE_MS, forgetTab, rememberTab, updateRememberedTab } from "./tab-memory";
import {
  forgetWatchdogStop,
  recentlyRecorded,
  recordSessionEnd,
  watchdogStopOf,
} from "./session-ends";
import { oomKilledJustNow } from "./oom-watch";
import { snapshotWorktree, stopKeptLine, type SnapshotResult } from "@/lib/session-snapshot";
import { endOfOwnExit, sessionEndUnexpected, type SessionEndWhy } from "@/lib/session-end";
import { stripReportResidue, stripTerminalReports } from "@/lib/terminal-reports";
import { containerStartFailure, promptAcceptedEvidence, WORKING_MARKERS } from "@/lib/prompt-evidence";
import { atUsageLimit, engineLimit } from "@/lib/handoff/limit-screen";
import { noteEngineReset, resetForEngine } from "./engine-resets";
import { redactedErrorText } from "@/lib/secret-redact";
import type { SessionSettings } from "@/lib/session-settings";
import { saysRepoMissing } from "@/lib/git-repo-missing";

const agentByTab = new Map<string, AgentOption>();
/** The directory each tab's agent was actually launched in (after box
 *  workspace resolution) — where Claude Code writes its session log. */
const dirByTab = new Map<string, string>();
/** What each tab's agent was started with (label, resumed id), and the model
 *  and effort it is on: changed inside the session, they change here. */
const startedByTab = new Map<
  string,
  {
    model?: string;
    effort?: string;
    name?: string;
    sessionId?: string;
    permission?: "ask" | "auto" | "full";
    startedAt: number;
  }
>();
/** Tabs Loki closed on purpose, so an exit is not recorded as a crash. */
const closedOnPurpose = new Set<string>();
/** The exit watch on each tab's current PTY (tab-memory). */
const exitWatch = new Map<string, () => void>();
/** When each tab's screen last printed anything (epoch ms). */
const lastOutputByTab = new Map<string, number>();

/** When the session's screen last printed, or null before its first byte. */
export function ptyLastOutputAt(tab: string): number | null {
  return lastOutputByTab.get(tab.toLowerCase()) ?? null;
}

/** The launch cwd of this tab's live agent, or null when none was launched. */
export function ptyDirForTab(tab: string): string | null {
  return dirByTab.get(tab.toLowerCase()) ?? null;
}

/**
 * Stable runner-local workspace id for a project tab. The runner has no server
 * userId locally, so it keys by tab; the cloud stream relay namespaces by the
 * runner's bearer token (→ userId) server-side.
 */
export function runnerWorkspaceId(tab: string): string {
  return `runner:${tab.toLowerCase()}`;
}

/** True when this tab is driven by a live Loki-owned PTY. */
export function isPtyBacked(tab: string): boolean {
  const handle = executor.get(runnerWorkspaceId(tab));
  return !!handle && handle.status !== "exited";
}

/**
 * The owned PTY's retained output as a single string, or null if no owned PTY.
 * Pure in-memory (executor.subscribe replays the ring buffer synchronously),
 * so it never blocks the event loop — unlike a zellij dump-screen. Used by the
 * one-shot peek so it shows the agent, not an empty/blocking zellij snapshot.
 */
export function peekPtyBuffer(tab: string): string | null {
  if (!isPtyBacked(tab)) return null;
  let buf = "";
  const unsub = executor.subscribe(runnerWorkspaceId(tab), 0, (e) => {
    if (e.kind === "output" && e.data) buf += e.data;
  });
  unsub();
  return buf;
}

/** Provision (or re-attach to) the agent's PTY. Idempotent per tab. */
export async function launchAgentPty(
  tab: string,
  dir: string,
  agent: AgentOption,
  model?: string,
  sessionId?: string,
  /** Continue the newest Claude conversation in the folder (Resume). */
  resumeLatest = false,
  /** A new run: start the box checkout on a fresh branch off the default. */
  opts: { runId?: string; name?: string; effort?: string; permission?: "ask" | "auto" | "full" } = {},
): Promise<void> {
  // Refuse a CLI this builder does not have before opening a terminal for it:
  // otherwise the shell says "command not found" and the run reads as an agent
  // that never answered.
  const until = resetForEngine(agent, model);
  if (until) throw new Error(`The engine has reached its usage limit until ${new Date(until).toISOString()}.`);
  const presence = (process.env.LOKI_RUNNER_PRESENCE_CHANNEL ?? "local").trim();
  const where = presence === "cloud" || presence === "local" ? presence : null;
  let missing = missingAgentReason(agent, where);
  // Its newest version may be the only thing that is wrong (R137.9).
  if (missing && agent === "claude" && keepClaudeStarting())
    missing = missingAgentReason(agent, where);
  if (missing) throw new Error(missing);
  // The cloud builder runs a limited number of agents at once (27 open took
  // every site down). Checked here because every way in ends here: a launch,
  // a dispatch, a switch, and the tabs brought back after a restart.
  const full = await ensureAgentSlot(tab);
  if (full) throw new BuilderFullError(full);
  let effectiveDir = dir;
  // Box-runner: the dispatch's dir is the LAPTOP path and won't exist here.
  // Resolve a box-local workspace (clone-on-demand + pre-trust for claude)
  // before provisioning. What to clone, and the token for it, come from the
  // control plane for THIS runner's account (workspace-source.ts); the same
  // token is the run's own GITHUB_TOKEN. Dynamic import keeps git out of the
  // desktop bundle — only the box-runner sets this env.
  let runEnv: Record<string, string> = {};
  if (process.env.LOKI_BOX_PREPARE === "true") {
    try {
      const { ensureBoxWorkspace, startRunBranch } = await import(
        "@/lib/agent-execution/box-workspace"
      );
      // The PROJECT's repository and token: a parallel run's tab
      // ("<project>~<run>") names no project of its own.
      const source = await fetchWorkspaceSource(baseProjectKey(tab));
      runEnv = repoTokenEnv(source);
      effectiveDir = await ensureBoxWorkspace(tab, dir, source);
      if (opts.runId) {
        const branch = startRunBranch(effectiveDir, opts.runId, source?.token ?? null);
        if (branch) console.log(`[box-prepare] ${tab}: run ${opts.runId} starts on ${branch}`);
      }
    } catch (e) {
      // The reason becomes the dispatch's failure text: redacted (2026-12-13).
      const reason = redactedErrorText(e);
      console.error(`[box-prepare] ${tab}: ${reason}`);
      // A directory that is not on this builder is another machine's path.
      // Handing it on used to end as "Sandbox cwd does not exist:
      // /home/g/dev/<project>", which names the laptop and hides the cause.
      if (!effectiveDir || !fs.existsSync(effectiveDir)) {
        // A repository that is not there already says what to do; "no
        // checkout" in front of it only hid that (Dev Nerd, bitbaum/nerd).
        if (saysRepoMissing(reason)) throw new Error(reason);
        throw new Error(`no checkout of "${baseProjectKey(tab)}" on this builder: ${reason}`);
      }
    }
  }
  // Unattended-launch prep for claude on EVERY runner (not just the box):
  // pre-trust the workspace and merge the unattended allowlist so a dispatched
  // agent can never hang on a trust dialog or an out-of-cwd permission ask
  // (e.g. the final session-handoff write to ~/.loki/sessions/<tab>.md) —
  // with nobody at the PTY, an unanswered prompt is a dead run. Pure fs, no
  // dotfiles or hand-tuned settings required on the user's machine.
  if (agent === "claude") {
    try {
      const { ensureClaudeReady } = await import("@/lib/agent-execution/claude-prep");
      ensureClaudeReady(effectiveDir);
    } catch (e) {
      console.warn(`[claude-prep] ${tab}: ${redactedErrorText(e)}`);
    }
  }
  if (agent === "grok") {
    try {
      ensureGrokWorkspaceTrusted(effectiveDir);
    } catch (e) {
      console.warn(`[grok-prep] ${tab}: ${redactedErrorText(e)}`);
    }
  }
  // Resume: the folder's newest Claude conversation, found where it is
  // written — after the box workspace resolved, since that is the folder
  // Claude Code keyed its log by. None yet: a fresh session, not an error.
  if (resumeLatest && !sessionId && agent === "claude") {
    const { newestLog } = await import("./transcript-streamer");
    const log = await newestLog(effectiveDir).catch(() => null);
    sessionId = log ? log.file.split("/").pop()?.replace(/\.jsonl$/, "") : undefined;
  }
  await provisionAgentWorkspace("runner", {
    projectKey: tab,
    dir: effectiveDir,
    agent,
    model,
    effort: opts.effort,
    permission: opts.permission,
    name: opts.name,
    sessionId,
    // Agents that find their own newest conversation (Codex).
    resumeLatest: resumeLatest && agent !== "claude",
    // The session knows its own tab: scripts/heavy-step.sh writes it into the
    // lock's owner and waiter records, which is how the builder knows this
    // session is at a heavy step and not idle (lib/session-keep).
    env: {
      ...runEnv,
      LOKI_TAB: tab,
      ...(lokiUpdatesTools() ? { DISABLE_AUTOUPDATER: "1" } : {}),
    },
    // And it says what it is running: a verify in the background prints
    // nothing, and only the session itself can see its own processes when it
    // is sealed (lib/session-watch).
    watchRecord: sessionWatchFile(tab),
    // In a sealed session one command that takes too much memory is stopped
    // alone, before it takes the session with it (R137.6).
    ...(sealedSessions() ? { guardFiles: commandGuardFiles(os.homedir(), tab) } : {}),
    workspaceId: runnerWorkspaceId(tab),
  });
  forgetWatchdogStop(tab);
  startChecks.set(tab.toLowerCase(), {
    temporaryFolder: isTemporaryFolder(effectiveDir),
    connectors: agent === "codex" ? readConnectorApprovals() : null,
  });
  agentByTab.set(tab.toLowerCase(), agent);
  dirByTab.set(tab.toLowerCase(), effectiveDir);
  // Written down so a builder restart reopens it (tab-memory). Crossed off
  // only when the agent exits AND the builder is still here a moment later:
  // a restart ends both at once, and that is not the session ending.
  startedByTab.set(tab.toLowerCase(), {
    model: model?.trim() || undefined,
    effort: opts.effort?.trim() || undefined,
    name: opts.name?.trim() || undefined,
    sessionId: sessionId || undefined,
    permission: opts.permission,
    startedAt: Date.now(),
  });
  // On every screen now, not with the next heartbeat minutes later.
  void import("./pusher").then((m) => m.pushNow()).catch(() => undefined);
  const gen = rememberTab({
    tab,
    dir: effectiveDir,
    agent,
    ...(model?.trim() ? { model: model.trim() } : {}),
    ...(opts.effort?.trim() ? { effort: opts.effort.trim() } : {}),
    ...(opts.name?.trim() ? { name: opts.name.trim() } : {}),
    ...(opts.permission ? { permission: opts.permission } : {}),
  });
  exitWatch.get(tab.toLowerCase())?.();
  exitWatch.set(
    tab.toLowerCase(),
    executor.subscribe(runnerWorkspaceId(tab), 0, (e) => {
      if (e.kind === "output") {
        lastOutputByTab.set(tab.toLowerCase(), Date.now());
        noteShellCheck(tab);
      }
      if (e.kind !== "exit") return;
      const key = tab.toLowerCase();
      const started = startedByTab.get(key);
      const screen = peekPtyBuffer(tab)?.slice(-4000) ?? "";
      const engine = agentByTab.get(key);
      const refusal = engine && !closedOnPurpose.has(key)
        ? engineLimit(engine, started?.model ?? null, screen, ptyLastOutputAt(tab) ?? Date.now())
        : null;
      if (refusal) noteEngineReset(refusal);
      // Every end is written down. A close Loki asked for is "closed" unless
      // a more specific reason (memory, idle, restart) was already recorded.
      const why: SessionEndWhy | null =
        recentlyRecorded(tab) || watchdogStopOf(tab)
          ? null
          : closedOnPurpose.has(key)
            ? "closed"
            : refusal ? "quota" : endOfOwnExit(e, looksLikeAgentCapacityIssue(screen));
      if (why) {
        recordSessionEnd({
          tab,
          why,
          folder: dirByTab.get(key),
          model: started?.model,
          effort: started?.effort,
          provider: agentByTab.get(key) ?? undefined,
          projectKey: baseProjectKey(tab),
          task: started?.name,
          wasWorking: why !== "closed" && why !== "exit",
          exitCode: e.exitCode ?? undefined,
          signal: e.signal,
          outOfMemory: why === "crash" && oomKilledJustNow(),
        });
        void import("./pusher").then((m) => m.pushNow()).catch(() => undefined);
      }
      closedOnPurpose.delete(key);
      setTimeout(() => forgetTab(tab, gen), EXIT_SETTLE_MS).unref();
    }),
  );
}

/** What the start found out (R42, R67): whether local commands run, and
 *  whether the folder is one that can be gone after a restart. */
const startChecks = new Map<string, { shell?: string; temporaryFolder: boolean; connectors: string | null }>();

/** Read off the first lines, once: the AI tool draws over them. */
function noteShellCheck(tab: string): void {
  const checks = startChecks.get(tab.toLowerCase());
  if (!checks || checks.shell) return;
  const line = shellCheckLine(peekPtyBuffer(tab) ?? "");
  if (line) checks.shell = line;
}

export const startChecksOf = (tab: string) => startChecks.get(tab.toLowerCase()) ?? null;

/** What a session was started with: its model, label and resumed
 *  conversation. Reported in the heartbeat so the session list can say them. */
export function ptyStartedForTab(
  tab: string,
): {
  model?: string;
  effort?: string;
  name?: string;
  sessionId?: string;
  permission?: "ask" | "auto" | "full";
} | null {
  return startedByTab.get(tab.toLowerCase()) ?? null;
}

/**
 * The session's own log says which model and effort it is on (R35): the list,
 * the record of its end and a restart then all use that, not what it was
 * started with. True when something changed.
 */
export function adoptPtySettings(
  tab: string,
  now: SessionSettings,
): boolean {
  const started = startedByTab.get(tab.toLowerCase());
  if (!started) return false;
  const { model = started.model, effort = started.effort, permission = started.permission } = now;
  if (
    model === started.model &&
    effort === started.effort &&
    permission === started.permission
  )
    return false;
  Object.assign(started, { model, effort, permission });
  updateRememberedTab(tab, {
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(permission ? { permission } : {}),
  });
  return true;
}

/** The AI tool in this tab is stopped at its usage limit (lib/handoff). */
export function ptyAtLimit(tab: string, now = Date.now()): boolean {
  const last = ptyLastOutputAt(tab);
  const screen = peekPtyBuffer(tab)?.slice(-6000);
  const agent = ptyAgentForTab(tab);
  if (!screen || !agent || !last || !atUsageLimit(screen, now - last)) return false;
  const refusal = engineLimit(agent, ptyStartedForTab(tab)?.model ?? null, screen, last);
  if (refusal) noteEngineReset(refusal);
  return Boolean(refusal);
}

/** Every open session with an AI tool in it, for the watch on its log. */
export function openAgentSessions(): Array<{
  tab: string;
  dir: string;
  agent: AgentOption;
  startedAt: number;
  sessionId?: string;
}> {
  return [...startedByTab].flatMap(([tab, started]) => {
    const dir = dirByTab.get(tab);
    const agent = agentByTab.get(tab);
    if (!dir || !agent || !isPtyBacked(tab)) return [];
    const { startedAt, sessionId } = started;
    return [{ tab, dir, agent, startedAt, ...(sessionId ? { sessionId } : {}) }];
  });
}

export function ptyAgentForTab(tab: string): AgentOption | null {
  return agentByTab.get(tab.toLowerCase()) ?? null;
}

export function shouldReplacePtyAgent(
  current: AgentOption | null,
  requested: AgentOption,
): boolean {
  return current !== null && current !== requested;
}

/**
 * Write a prompt into the agent's PTY stdin and submit it.
 *
 * Claude Code's TUI treats a large multi-line write as a bracketed paste and
 * renders it as "[Pasted text +N lines]" WITHOUT submitting — a trailing CR in
 * the same write gets absorbed into the paste buffer as content, not Enter. So
 * the prompt sits in the input and the agent never "picks it up". (Observed
 * live driving kivvi: 59-line next-best template stuck in `-- INSERT --`.)
 *
 * Fix: write the body, then send the submit CR as a SEPARATE keystroke after a
 * short settle so the TUI registers it as Enter rather than paste content. A
 * second nudged CR covers TUIs that need an extra beat after a big paste. Safe
 * for short single-line prompts too (the extra CRs are harmless no-ops at an
 * empty prompt).
 */
export function injectPty(tab: string, text: string): void {
  // Last line of defence: prompts are for agents. Nothing types an agent's
  // prompt into a plain shell, whatever queued it.
  if (isShellTab(tab)) throw new Error('refusing to inject a prompt into a shell')
  if (isHomeTab(tab)) throw new Error('refusing to inject a prompt into the home terminal')
  const id = runnerWorkspaceId(tab);
  const body = text.replace(/[\r\n]+$/, "");
  // Explicit bracketed paste (ESC[200~ … ESC[201~): the TUI ingests the whole
  // blob as ONE atomic paste event. Without the markers, a big dispatch
  // prompt (RAG context blocks) was still being ingested when the fixed-delay
  // CRs below arrived — they were swallowed as in-paste newlines and the
  // prompt sat in the composer unsubmitted (2026-07-02, all six box
  // dispatches). Modern TUIs (Claude Code/Ink, readline ≥ bash 5.1) treat a
  // CR AFTER the end marker as a real keypress: submit.
  executor.write(id, `\x1b[200~${body}\x1b[201~`);
  unsentByTab.delete(tab.toLowerCase());
  setTimeout(() => executor.write(id, "\r"), 250);
  setTimeout(() => executor.write(id, "\r"), 800);
}

/**
 * A message from Loki itself. Not typed into a shell, nor over a question the
 * session is asking: the Enter after it would answer that question.
 */
export function tellSession(tab: string, text: string): boolean {
  if (!isPtyBacked(tab) || isShellTab(tab) || isHomeTab(tab)) return false;
  const agent = agentByTab.get(tab.toLowerCase());
  if (agent && detectSessionWaiting(agent, peekPtyBuffer(tab)?.slice(-6000))) return false;
  injectPty(tab, text);
  return true;
}

/**
 * True when the owned PTY is actively generating (status "running"). Used to
 * verify a dispatch landed: a submitted prompt keeps the agent generating,
 * while a paste that never submitted falls quiet → "idle" after IDLE_MS.
 */
export function isPtyBusy(tab: string): boolean {
  return executor.get(runnerWorkspaceId(tab))?.status === "running";
}

/**
 * Observe output produced after a prompt is submitted.
 *
 * Sampling `isPtyBusy` once at the end of an eight-second window loses real
 * agents: Grok alternates between short output bursts and quiet inference, so
 * a run can be visibly working in Terminal at second seven and read idle at
 * second eight. Subscribe before injection and remember any later output.
 */
export function waitForPtyOutput(
  tab: string,
  timeoutMs = 8000,
  opts: { agent?: AgentOption; prompt?: string } = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    const id = runnerWorkspaceId(tab);
    let replaying = true;
    let settled = false;
    let raw = "";
    let timer: ReturnType<typeof setTimeout>;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsub();
      resolve(value);
    };
    const unsub = executor.subscribe(id, 0, (event) => {
      if (replaying || event.kind !== "output" || !event.data) return;
      raw += event.data;
      // Byte volume is not evidence: a composer redrawing `1;2c1;2c…` (viewer
      // DA answers) or the echo of our own paste produces plenty of bytes
      // while the prompt sits unsubmitted (Substrata on Antigravity,
      // 2026-10-21: "Agent is working" for 14 minutes, nothing ran).
      if (promptAcceptedEvidence(raw, opts.agent ?? null, opts.prompt ?? "")) finish(true);
    });
    replaying = false;
    timer = setTimeout(() => finish(false), timeoutMs);
  });
}

/**
 * Resolve when the agent's composer is on screen, so the paste lands in the
 * input and not in a boot banner, trust dialog or terminal-capability probe.
 * Agents without a known marker resolve at once (the caller already waited for
 * first output).
 */
const COMPOSER_MARKERS: Partial<Record<AgentOption, RegExp>> = {
  // 0.65.0 shows no "Type your message" placeholder; its banner ends with the
  // getting-started tips right before the composer opens.
  gemini: /\? for shortcuts|type your message|tips for getting started|\/help for more information/i,
};

export function waitForAgentComposer(
  tab: string,
  agent: AgentOption,
  maxWaitMs = 30000,
): Promise<boolean> {
  const marker = COMPOSER_MARKERS[agent];
  if (!marker) return Promise.resolve(true);
  const seen = () => marker.test(stripReportResidue((peekPtyBuffer(tab) ?? "").replace(ANSI_RE, "")));
  if (seen()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = setInterval(() => {
      if (seen()) {
        clearInterval(tick);
        resolve(true);
      } else if (Date.now() - started > maxWaitMs) {
        clearInterval(tick);
        resolve(false);
      }
    }, 250);
  });
}

/** Turn a silent PTY into a cause and a concrete recovery action. */
export function explainPtyDispatchFailure(tab: string, agent: AgentOption): string {
  const rawScreen = peekPtyBuffer(tab) ?? "";
  const shellFailure = shellPreflightFailure(rawScreen);
  if (shellFailure) return shellFailure;
  const screen = rawScreen.toLowerCase();
  const capacity = capacityFailureFromScreen(screen, agent);
  if (capacity) return capacity;
  if (/do you trust|trust (?:this|the) (?:directory|folder|workspace)/.test(screen)) {
    return `${agent} is waiting for workspace trust, so it consumed the prompt before the agent was ready. Open Terminal, approve this folder once, then Retry.`;
  }
  if (/not (?:logged|signed) in|login required|authentication required|unauthorized|\b401\b/.test(screen)) {
    return `${agent} is not logged in on this computer. Open Terminal, run ${agent === "cursor" ? "cursor-agent login" : `${agent} login`}, then Retry.`;
  }
  const startFailure = containerStartFailure(peekPtyBuffer(tab) ?? "");
  if (startFailure) {
    return `${agentLabel(agent)}'s container failed to start: ${startFailure}. Nothing ran, so this says nothing about ${agentLabel(agent)} itself; Loki moves the run to the next AI provider. Check the builder (sealed-builds containers / clean-dead).`;
  }
  if (process.env.LOKI_EXECUTOR === "sandbox" && !isPtyBacked(tab) && !(peekPtyBuffer(tab) ?? "").trim()) {
    return `${agentLabel(agent)}'s container failed to start: it exited before printing anything. Nothing ran; Loki moves the run to the next AI provider. Check the builder (sealed-builds containers / journal).`;
  }
  const seen = screenExcerpt(peekPtyBuffer(tab) ?? "");
  if (WORKING_MARKERS[agent]) {
    return (
      `${agentLabel(agent)} never accepted the prompt: Loki submitted it but the CLI never started working on it. Loki moves the run to the next AI provider; to keep ${agentLabel(agent)}, open Terminal to see its screen, then Retry.` +
      (seen ? ` Its screen ended with: “${seen}”` : "")
    );
  }
  return (
    `${agent} opened on this computer, but produced no response after Loki submitted the prompt. Open Terminal to see the live CLI; if it is idle, choose another AI provider and Retry.` +
    (seen ? ` Its screen ended with: “${seen}”` : "")
  );
}

/**
 * The last few lines the CLI actually drew, as one short quote — so a failure
 * that names no known cause still says what the agent was showing, instead of
 * leaving the person to guess (Petvity, 2026-09-28: "produced no response"
 * twice, while Claude was logged in and far from any limit).
 */
export function screenExcerpt(raw: string, maxLines = 6, maxChars = 320): string {
  const lines = raw
    .replace(ANSI_RE, "")
    .split(/\r?\n|\r/)
    .map((line) => line.replace(/[─━│┃╭╮╰╯┌┐└┘├┤┬┴┼═║]+/g, " ").replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 1);
  const tail = lines.slice(-maxLines).join(" / ");
  return tail.length > maxChars ? `…${tail.slice(-maxChars)}` : tail;
}

const agentLabel = (agent: AgentOption) => (agent === "gemini" ? "Antigravity" : agent);

const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g;
const normalizeScreenText = (s: string) => s.replace(ANSI_RE, "").toLowerCase().replace(/\s+/g, " ").trim();

/** A CLI quota wall redraws the terminal, so output volume alone cannot prove
 * generation. Convert the provider's own screen into an exact blocker before
 * the runner acknowledges `generating`.
 *
 * `prompt` is what Loki just injected. The CLI echoes it, and a task ABOUT
 * rate limits, credits or context windows is not a quota wall: on 2026-09-25
 * a Skif brief asking the agent to adopt limitkit was NACKed as "usage limit
 * exhausted" while Claude was visibly working on it. A line of the screen that
 * is only a piece of the prompt is ignored; the wall has to be something the
 * CLI said. */
export function capacityFailureFromScreen(
  screen: string,
  agent: AgentOption,
  prompt?: string,
): string | null {
  const echoed = prompt ? normalizeScreenText(prompt) : "";
  // A TUI redraw often drops the spaces of an echoed line (cursor moves stand
  // in for them), so compare without whitespace too: "ratelimiterresets" is
  // still our own brief, not the agent's answer (2026-11-12).
  const compact = (t: string) => t.replace(/[\s│┃|>]+/g, "");
  const echoedCompact = compact(echoed);
  const said = screen
    .replace(ANSI_RE, "")
    .split(/\r?\n|\r/)
    .map(normalizeScreenText)
    // Box-drawing borders and the composer's "> " marker wrap an echoed prompt.
    .map((line) => line.replace(/^[\s>│┃|]+|[\s│┃|]+$/g, ""))
    .filter((line) => line && looksLikeAgentCapacityIssue(line))
    .filter((line) => !(echoed && echoed.includes(line)))
    .filter((line) => !(echoedCompact && echoedCompact.includes(compact(line))));
  if (!said.length) return null;
  return `${agent} cannot generate because its usage limit is exhausted. Switch this project to a provider with available capacity, then Retry.`;
}

/**
 * Collect what the PTY prints from NOW on. Start it before injecting: a quota
 * wall is the CLI's answer to the prompt, so only output after the injection
 * can be one. Scanning the whole buffer read the boot banner, the previous
 * turn and the agent's own `cat` of a file mentioning "credit" as a wall.
 */
export function startPtyOutputCapture(tab: string): { text: () => string; stop: () => void } {
  let replaying = true;
  let buf = "";
  const unsub = executor.subscribe(runnerWorkspaceId(tab), 0, (e) => {
    if (!replaying && e.kind === "output" && e.data) buf += e.data;
  });
  replaying = false;
  return { text: () => buf, stop: unsub };
}

export function detectPtyCapacityFailure(
  tab: string,
  agent: AgentOption,
  opts: { since?: string; prompt?: string } = {},
): string | null {
  return capacityFailureFromScreen(opts.since ?? peekPtyBuffer(tab) ?? "", agent, opts.prompt);
}

/**
 * Write raw terminal keystroke bytes into the agent's PTY, VERBATIM — no CR
 * append, no settle delays, no prompt-state side effects (unlike injectPty).
 * This is the interactive-terminal fast lane (Ctrl-C, arrows, Tab, etc.).
 * No-ops if the tab has no live owned PTY — a stray key for a dead tab is
 * harmless, mirroring executor.write's own guard.
 */
export function writeRawKey(tab: string, bytes: string): void {
  if (!isPtyBacked(tab)) return;
  // A viewer's answer to a terminal query is not a key (terminal-reports.ts).
  const keys = stripTerminalReports(bytes);
  if (!keys) return;
  const key = tab.toLowerCase();
  unsentByTab.set(key, unsentAfter(unsentByTab.get(key) ?? false, keys));
  executor.write(runnerWorkspaceId(tab), keys);
}

/** Tabs with words typed and not sent (lib/unsent-input). */
const unsentByTab = new Map<string, boolean>();
export const ptyHasUnsentInput = (tab: string): boolean =>
  unsentByTab.get(tab.toLowerCase()) ?? false;

/** Resize the agent's PTY (interactive terminal fit). No-ops without a live PTY. */
export function resizePty(tab: string, cols: number, rows: number): void {
  if (!isPtyBacked(tab)) return;
  executor.resize(runnerWorkspaceId(tab), cols, rows);
}

/**
 * Record an end unless a more specific reason was written a moment ago. After
 * a watchdog stop the later facts (the copied files) are added to that stop.
 */
export function noteSessionEnd(
  tab: string,
  why: SessionEndWhy,
  wasWorking = why !== "closed",
  kept?: {
    snapshotDir?: string;
    filesKept?: boolean;
    snapshotFailed?: string;
    heldBytes?: number;
    capBytes?: number;
  },
): void {
  if (recentlyRecorded(tab) && !watchdogStopOf(tab)) return;
  const key = tab.toLowerCase();
  const started = startedByTab.get(key);
  recordSessionEnd({
    tab,
    why,
    folder: dirByTab.get(key),
    model: started?.model,
    effort: started?.effort,
    provider: agentByTab.get(key) ?? undefined,
    projectKey: baseProjectKey(tab),
    task: started?.name,
    wasWorking,
    snapshotDir: kept?.snapshotDir,
    filesKept: kept?.filesKept,
    snapshotFailed: kept?.snapshotFailed,
    heldBytes: kept?.heldBytes,
    capBytes: kept?.capBytes,
  });
  void import("./pusher").then((m) => m.pushNow()).catch(() => undefined);
}

/** Kill the agent's PTY and release the workspace. */
export async function terminatePty(
  tab: string,
  why: SessionEndWhy = "closed",
  /** The copy already made, when the caller had to stop the processes first. */
  copied?: SnapshotResult,
): Promise<void> {
  // Snapshot uncommitted work before the stop (R67). A failed snapshot is
  // recorded in the log; the stop message must not claim the files were kept
  // unless this check succeeded.
  const snap = copied?.ok ? copied : snapshotWorktree(tab, ptyDirForTab(tab));
  if (!snap.ok) console.warn(`[snapshot] ${tab}: ${stopKeptLine(snap)}`);
  // Closed on purpose: it must not come back after the next restart.
  // The end is still written down, so Earlier can say when and why, and
  // whether the uncommitted files were kept.
  noteSessionEnd(tab, why, sessionEndUnexpected(why, true), {
    filesKept: snap.ok,
    snapshotDir: snap.ok ? snap.dir : undefined,
    snapshotFailed: snap.ok ? undefined : snap.reason,
  });
  closedOnPurpose.add(tab.toLowerCase());
  forgetTab(tab);
  await executor.terminate(runnerWorkspaceId(tab));
  agentByTab.delete(tab.toLowerCase());
  startedByTab.delete(tab.toLowerCase());
  startChecks.delete(tab.toLowerCase());
  unsentByTab.delete(tab.toLowerCase());
  lastOutputByTab.delete(tab.toLowerCase());
  deferredClose.delete(tab.toLowerCase());
}

/**
 * Sessions Loki meant to close but did not, because closing would have
 * stopped work or stranded it (lib/session-keep): tab → why, and since when.
 * They are closed once nothing holds them and they have been quiet
 * (closeDeferredSessions). Lost on a builder restart, when the hours-idle
 * close below is what remains.
 */
const deferredClose = new Map<string, { tab: string; reason: SessionKeepReason; since: number }>();

/** Why Loki may not close this session by itself now, or null. */
export function ptyKeepReason(tab: string, opts: { withWork?: boolean } = {}): SessionKeepReason | null {
  if (isPersonTab(tab) || !isPtyBacked(tab)) return null;
  return sessionKeep({
    tab,
    dir: ptyDirForTab(tab),
    lock: readHeavyLock(),
    waiters: readHeavyLockWaiters(),
    withWork: opts.withWork,
  });
}

/** Why this session's automatic close was put off, while it still is. */
export function ptyKeptOpen(tab: string): SessionKeepReason | null {
  return deferredClose.get(tab.toLowerCase())?.reason ?? null;
}

/**
 * Close a session because Loki decided to (its run closed, it sat idle), not
 * because a person asked. Refused while the session is at the heavy-step lock
 * or holds work that is nowhere else; the close is then remembered and done
 * later. Returns the reason it was kept, or null when it was closed.
 */
export async function autoClosePty(
  tab: string,
  why: SessionEndWhy = "closed",
): Promise<SessionKeepReason | null> {
  // Asked fresh: a decision to end a session is not made on a minute-old read.
  forgetSessionFolderWork(ptyDirForTab(tab));
  const keep = ptyKeepReason(tab);
  if (keep) {
    const known = deferredClose.get(tab.toLowerCase());
    deferredClose.set(tab.toLowerCase(), { tab, reason: keep, since: known?.since ?? Date.now() });
    console.log(`[auto-close] ${tab}: kept open (${keep}); closing later, when it is free and quiet`);
    return keep;
  }
  await terminatePty(tab, why);
  return null;
}

/** Close the put-off sessions that are free and quiet now. Returns them. */
export async function closeDeferredSessions(now = Date.now()): Promise<string[]> {
  if (deferredClose.size === 0) return [];
  const prefix = "runner:";
  const activity = new Map(
    executor
      .list()
      .filter((h) => h.status !== "exited" && h.id.startsWith(prefix))
      .map((h) => [h.id.slice(prefix.length).toLowerCase(), h.lastActivityAt] as const),
  );
  const deferred = [...deferredClose.values()].map((d) => {
    const keep = ptyKeepReason(d.tab);
    // What holds it can change (the lock wait ends, the work is still there).
    if (keep) deferredClose.set(d.tab.toLowerCase(), { ...d, reason: keep });
    return { tab: d.tab, keep, lastActivityAt: activity.get(d.tab.toLowerCase()) };
  });
  // A session that is gone needs no closing.
  for (const d of deferred) if (!activity.has(d.tab.toLowerCase())) deferredClose.delete(d.tab.toLowerCase());
  const due = deferredClosesDue({ now, deferred });
  for (const tab of due) {
    console.log(`[auto-close] ${tab}: free and quiet now; closing as planned`);
    await terminatePty(tab).catch((e) =>
      console.warn(`[auto-close] ${tab}: ${redactedErrorText(e)}`),
    );
  }
  return due;
}

/**
 * Close agent sessions on the cloud builder that nobody has touched for hours
 * (lib/idle-sessions). Returns the tabs it closed. Closed like a person closing
 * them: forgotten, so a restart does not bring them back.
 */
export async function closeIdleSessions(now = Date.now()): Promise<string[]> {
  const prefix = "runner:";
  const sessions = executor
    .list()
    .filter((h) => h.status !== "exited" && h.id.startsWith(prefix))
    .map((h) => ({ tab: h.id.slice(prefix.length), lastActivityAt: h.lastActivityAt }));
  const quiet = idleSessionsToClose({
    channel: (process.env.LOKI_RUNNER_PRESENCE_CHANNEL ?? "local").trim(),
    now,
    sessions,
    maxIdleMs: agentIdleCloseMs(),
  });
  const tabs: string[] = [];
  for (const tab of quiet) {
    // Quiet is not idle: a session waiting for the heavy-step lock prints
    // nothing, and one with work nobody else has must not lose its agent.
    const kept = await autoClosePty(tab, "idle").catch((e) => {
      console.warn(`[idle-close] ${tab}: ${redactedErrorText(e)}`);
      return "error" as const;
    });
    if (kept) continue;
    console.log(`[idle-close] ${tab}: no input or output for hours; closed to free memory`);
    tabs.push(tab);
  }
  return [...tabs, ...(await closeDeferredSessions(now))];
}

/**
 * Room for one more agent session, or why there is none. When the builder is
 * full, the longest-idle session is parked (its PTY ended; its conversation
 * and work folder kept) and the new one takes its place — nobody is asked to
 * close anything. Only when every session is at work is the new one refused,
 * in the words the queue holds it on (`builder-full`).
 */
export async function ensureAgentSlot(tab: string): Promise<string | null> {
  const channel = (process.env.LOKI_RUNNER_PRESENCE_CHANNEL ?? "local").trim();
  for (let pass = 0; pass < 3; pass++) {
    const refusal = agentLimitRefusal({ channel, tab, openTabs: listPtyTabs(), quiet: quietPtyTabs() });
    if (!refusal) return null;
    const prefix = "runner:";
    const sessions = executor
      .list()
      .filter((h) => h.status !== "exited" && h.id.startsWith(prefix))
      .map((h) => {
        const open = h.id.slice(prefix.length);
        const agent = agentByTab.get(open.toLowerCase());
        return {
          tab: open,
          lastActivityAt: h.lastActivityAt,
          waiting: Boolean(detectSessionWaiting(agent, peekPtyBuffer(open)?.slice(-6000))),
          // At the heavy-step lock, or holding work nobody else has: never
          // parked (lib/session-keep).
          busy: Boolean(ptyKeepReason(open)),
        };
      });
    const park = sessionToPark({ now: Date.now(), sessions });
    if (!park) return refusal;
    console.log(`[agent-slot] builder full: parking idle session ${park} to start ${tab}`);
    await terminatePty(park, "closed").catch((e) =>
      console.warn(`[agent-slot] ${park}: ${redactedErrorText(e)}`),
    );
  }
  return agentLimitRefusal({ channel, tab, openTabs: listPtyTabs(), quiet: quietPtyTabs() });
}

/** The open sessions that are not at work: no place is counted for them. */
export function quietPtyTabs(now = Date.now()): string[] {
  const prefix = "runner:";
  return quietSessions(
    now,
    executor
      .list()
      .filter((h) => h.status !== "exited" && h.id.startsWith(prefix))
      .map((h) => {
        const tab = h.id.slice(prefix.length);
        return {
          tab,
          lastActivityAt: h.lastActivityAt,
          // Files that are not saved yet keep it open; they are not work going on.
          atWork: Boolean(ptyKeepReason(tab, { withWork: false })),
        };
      }),
  );
}

/** Tabs currently backed by a live owned PTY (for the heartbeat's open-tabs). */
export function listPtyTabs(): string[] {
  const prefix = "runner:";
  return executor
    .list()
    .filter((h) => h.status !== "exited" && h.id.startsWith(prefix))
    .map((h) => h.id.slice(prefix.length));
}

/**
 * Resolve once the agent shows life (first running/idle event) so a paste lands
 * in the CLI prompt, not the boot banner. Mirrors the server's settle. Returns
 * false on timeout (caller injects anyway / retries).
 */
export function waitForPtyReady(tab: string, maxWaitMs = 15000): Promise<boolean> {
  return new Promise((resolve) => {
    const id = runnerWorkspaceId(tab);
    const cur = executor.get(id);
    if (cur && (cur.status === "running" || cur.status === "idle")) {
      resolve(true);
      return;
    }
    let done = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      unsub();
      clearTimeout(timer);
      resolve(v);
    };
    const unsub = executor.subscribe(id, 0, (e) => {
      if (e.kind === "status" && (e.status === "running" || e.status === "idle")) finish(true);
    });
    const timer = setTimeout(() => finish(false), maxWaitMs);
  });
}
