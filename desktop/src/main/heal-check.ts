/**
 * Kills a test session of Loki's own once after every start of the cloud
 * runner, which is every deploy that changes it, and sees that it comes back
 * (redesign PRD R136). What counts as working is lib/heal-check.
 *
 * It waits for a free place and never makes one: no session is parked, and
 * nothing starts while the machine is short of memory.
 */
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { lokiStateFile } from '@/lib/agent-execution/state-dir'
import { sandboxContainerName } from '@/lib/agent-execution/sandbox'
import { agentLimitRefusal } from '@/lib/agent-session-limit'
import type { AgentOption } from '@/lib/agent-registry'
import {
  CHECK_DID_NOT_RUN,
  HEAL_CHECK_MAX_MS,
  healCheckDidNotRun,
  healCheckTab,
  isHealCheckTab,
  judgeHealCheck,
  sanitizeHealCheck,
  waitForOneBox,
  type HealCheck,
} from '@/lib/heal-check'
import { missingAgentReason } from '@/lib/agents/launch-check'
import { redactedErrorText } from '@/lib/secret-redact'
import { newSessionHold } from './lane-census'
import {
  isPtyBacked,
  launchAgentPty,
  listPtyTabs,
  quietPtyTabs,
  ptyDirForTab,
  runnerWorkspaceId,
  terminatePty,
  waitForPtyReady,
} from './pty-runtime'
import { endedSessions, forgetSessionEnd } from './session-ends'
import { briefOf } from './session-heal'

/** After the sessions of before the restart are back. */
const FIRST_MS = 4 * 60_000
const AGAIN_MS = 10 * 60_000
/** A check that could not run is tried this often, then left until the next start. */
const TRIES = 4
const file = () => lokiStateFile('heal-check.json')

export function lastHealCheck(): HealCheck | null {
  try {
    return sanitizeHealCheck(JSON.parse(fs.readFileSync(file(), 'utf8')))
  } catch {
    return null
  }
}

const podman = (args: string[]): Promise<string> =>
  new Promise((resolve, reject) =>
    execFile('podman', args, { timeout: 15_000 }, (e, out) => (e ? reject(e) : resolve(out))),
  )

/** The boxes the test session runs in now. */
async function boxesOf(tab: string): Promise<string[]> {
  const prefix = sandboxContainerName(runnerWorkspaceId(tab))
  return (await podman(['ps', '--filter', `name=^${prefix}`, '--format', '{{.Names}}']))
    .split('\n')
    .filter((n) => n.startsWith(prefix))
}

async function check(agent: AgentOption): Promise<HealCheck> {
  const id = randomBytes(4).toString('hex')
  const tab = healCheckTab(id)
  const folder = lokiStateFile(path.join('heal-check', id))
  fs.mkdirSync(folder, { recursive: true })
  try {
    await launchAgentPty(tab, folder, agent, undefined, undefined, false, {
      name: 'Loki checks that sessions come back',
    })
    await waitForPtyReady(tab)
    // Ready is the terminal's first letter, or fifteen seconds without one:
    // podman can still be making the box then. Looked at once at that moment,
    // the check found "0 boxes" and reported a fault that was not there.
    const box = await waitForOneBox({ boxes: () => boxesOf(tab), open: () => isPtyBacked(tab) })
    const killedAt = Date.now()
    // As a crash would: from outside, at once.
    await podman(['kill', '--signal', 'KILL', box])
    const endOf = () => endedSessions().find((e) => e.tab === tab) ?? null
    while (Date.now() - killedAt < HEAL_CHECK_MAX_MS + 5_000) {
      const end = endOf()
      if (end?.resumedAt || end?.notResumed) break
      await new Promise((r) => setTimeout(r, 1_000))
    }
    return judgeHealCheck({
      killedAt,
      end: endOf(),
      live: isPtyBacked(tab),
      folder: ptyDirForTab(tab),
      expectedFolder: folder,
      brief: briefOf(tab),
      now: Date.now(),
    })
  } finally {
    if (isPtyBacked(tab)) await terminatePty(tab, 'closed').catch(() => undefined)
    // The exit that follows is written down too; both go.
    await new Promise((r) => setTimeout(r, 3_000))
    forgetSessionEnd(tab)
    fs.rmSync(folder, { recursive: true, force: true })
  }
}

/** Only where sessions run in podman boxes: the cloud builder. */
export function startHealCheck(onChanged: () => void, env: NodeJS.ProcessEnv = process.env): void {
  if (env.LOKI_EXECUTOR !== 'sandbox' || (env.LOKI_SANDBOX_RUNTIME ?? '').trim() !== 'podman') return
  let couldNotRun = 0
  const attempt = async (): Promise<void> => {
    // One a restart interrupted and the runner reopened.
    for (const tab of listPtyTabs().filter(isHealCheckTab)) {
      await terminatePty(tab, 'closed').catch(() => undefined)
      forgetSessionEnd(tab)
    }
    const agent = (['claude', 'codex'] as const).find((a) => !missingAgentReason(a, 'cloud'))
    const full = agentLimitRefusal({
      channel: 'cloud',
      tab: healCheckTab('next'),
      openTabs: listPtyTabs(),
      quiet: quietPtyTabs(),
    })
    if (!agent || full || (await newSessionHold()).newSessionHold) {
      setTimeout(() => void attempt(), AGAIN_MS).unref()
      return
    }
    const result = await check(agent).catch(
      (e: unknown): HealCheck => ({
        at: new Date().toISOString(),
        ok: false,
        seconds: null,
        problem: `${CHECK_DID_NOT_RUN}: ${redactedErrorText(e).slice(0, 200)}`,
      }),
    )
    // Nothing was found out about sessions coming back: tried again.
    if (healCheckDidNotRun(result) && ++couldNotRun < TRIES) {
      setTimeout(() => void attempt(), AGAIN_MS).unref()
    }
    console.log(`[heal-check] ${result.ok ? `ok, ${result.seconds} s` : result.problem}`)
    fs.writeFileSync(file(), JSON.stringify(result))
    onChanged()
  }
  setTimeout(() => void attempt(), FIRST_MS).unref()
}
