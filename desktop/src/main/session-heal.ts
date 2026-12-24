/**
 * The runner brings a stopped session back (redesign PRD R136): the same AI
 * tool, conversation and folder, with a short note of where things stood.
 * What to do is lib/session-heal; this does it.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { lokiStateFile } from '@/lib/agent-execution/state-dir'
import { isPersonTab } from '@/lib/home-terminal'
import { baseProjectKey } from '@/lib/run-tab'
import {
  healBrief,
  healPlan,
  HEAL_MAX_PER_WINDOW,
  HEAL_WINDOW_MS,
  HEALED_TOO_OFTEN,
  type HealFacts,
} from '@/lib/session-heal'
import { isHealCheckTab } from '@/lib/heal-check'
import type { SessionEnd } from '@/lib/session-end'
import { redactedErrorText } from '@/lib/secret-redact'
import type { AgentOption } from '@/lib/agent-registry'
import {
  injectPty,
  isPtyBacked,
  launchAgentPty,
  ptyStartedForTab,
  waitForPtyReady,
} from './pty-runtime'
import { lastAskedIn } from './prompt-reporter'
import { endedSessions, onSessionEnd, recordSessionEnd, updateSessionEnd } from './session-ends'
import type { RememberedTab } from './tab-memory'

/** Long enough for the stopped session to be torn down, well inside a minute. */
const HEAL_AFTER_MS = 20_000
/** The list of open sessions is touched every few seconds, the end once. */
const SEEN_SLACK_MS = 60_000
/** The composer needs a moment after the screen is up. */
const COMPOSER_SETTLE_MS = 1_500

let checkBrief: { tab: string; brief: string } | null = null
/** The note a test session would have been given (heal-check). */
export function briefOf(tab: string): string | null {
  return checkBrief?.tab === tab ? checkBrief.brief : null
}

const pending = new Set<string>()

/** When each session was brought back, on disk: a restart of the runner must
 *  not give a session that keeps failing three more tries. */
const healsFile = () => lokiStateFile('session-heals.json')

function healsOf(tab: string, now: number): number[] {
  return (readHeals()[tab] ?? []).filter((at) => now - at < HEAL_WINDOW_MS)
}

function readHeals(): Record<string, number[]> {
  try {
    const raw = JSON.parse(fs.readFileSync(healsFile(), 'utf8')) as Record<string, unknown> | null
    return Object.fromEntries(
      Object.entries(raw ?? {}).map(([tab, at]) => [
        tab,
        Array.isArray(at) ? at.filter((n): n is number => typeof n === 'number') : [],
      ]),
    )
  } catch {
    return {}
  }
}

function noteHeal(tab: string, now: number): void {
  const recent = Object.entries({ ...readHeals(), [tab]: [...healsOf(tab, now), now] })
    .map(([key, at]) => [key, at.filter((t) => now - t < HEAL_WINDOW_MS)] as const)
    .filter(([, at]) => at.length > 0)
  try {
    fs.mkdirSync(path.dirname(healsFile()), { recursive: true })
    fs.writeFileSync(healsFile(), JSON.stringify(Object.fromEntries(recent)))
  } catch (e) {
    console.warn(`[session-heal] could not write: ${redactedErrorText(e)}`)
  }
}

function gitLines(dir: string, args: string[]): string[] {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 10_000 })
      .split('\n')
      .filter((l) => l.trim())
  } catch {
    return []
  }
}

export async function healFacts(dir: string): Promise<HealFacts> {
  return {
    lastAsked: await lastAskedIn(dir).catch(() => null),
    lastCommit: gitLines(dir, ['log', '-1', '--format=%h %s'])[0] ?? null,
    uncommitted: gitLines(dir, ['status', '--porcelain']),
  }
}

async function bringBack(
  end: SessionEnd,
  started: ReturnType<typeof ptyStartedForTab>,
): Promise<void> {
  const { tab, folder, provider } = end
  // Somebody already started it again.
  if (isPtyBacked(tab) || !folder || !provider) return
  const facts = await healFacts(folder)
  await launchAgentPty(tab, folder, provider as AgentOption, end.model, started?.sessionId, true, {
    name: end.task,
    effort: end.effort,
    permission: started?.permission,
  })
  await tellToGoOn(end, facts)
}

/** It is open again: say where things stood, and write that down. */
async function tellToGoOn(end: SessionEnd, facts: HealFacts): Promise<void> {
  const { tab } = end
  const ready = await waitForPtyReady(tab)
  await new Promise((r) => setTimeout(r, ready ? COMPOSER_SETTLE_MS : 0))
  const brief = healBrief(end, facts)
  // Loki's own test session is asked nothing: the note is looked at instead.
  if (isHealCheckTab(tab)) checkBrief = { tab, brief }
  else injectPty(tab, brief)
  updateSessionEnd(tab, { resumedAt: new Date().toISOString() })
}

/**
 * A restart reopened these sessions with their conversation, but one that was
 * in the middle of its work sat at an empty prompt until somebody noticed.
 * Each is told to go on, within the same limit as every other return.
 */
export async function goOnAfterRestart(
  tabs: readonly RememberedTab[],
  seenAt: number,
): Promise<void> {
  for (const t of tabs) {
    const key = t.tab.toLowerCase()
    if (!t.working || !isPtyBacked(t.tab) || isPersonTab(t.tab) || isHealCheckTab(t.tab)) continue
    const now = Date.now()
    // Written when the runner was told to stop; not when it was killed.
    const written = endedSessions(now).find((e) => e.tab.toLowerCase() === key)
    const end =
      written && Date.parse(written.at) >= seenAt - SEEN_SLACK_MS
        ? written
        : recordSessionEnd({
            tab: t.tab,
            why: 'runner-restart',
            now: seenAt,
            folder: t.dir,
            model: t.model,
            effort: t.effort,
            task: t.name,
            provider: t.agent,
            projectKey: baseProjectKey(t.tab),
          })
    if (healsOf(key, now).length >= HEAL_MAX_PER_WINDOW) {
      updateSessionEnd(t.tab, { notResumed: HEALED_TOO_OFTEN })
      continue
    }
    noteHeal(key, now)
    try {
      await tellToGoOn(end, await healFacts(t.dir))
    } catch (e) {
      console.warn(`[session-heal] ${t.tab}: ${redactedErrorText(e)}`)
    }
  }
}

export function startSessionHeal(onChanged: () => void, afterMs = HEAL_AFTER_MS): void {
  onSessionEnd((end) => {
    const key = end.tab.toLowerCase()
    // A stop and the exit that follows it are one end.
    if (pending.has(key)) return
    const now = Date.now()
    const plan = healPlan(end, healsOf(key, now), now)
    if (plan.kind === 'leave') return
    if (plan.kind === 'say') {
      // After the write that is telling us, not inside it.
      setImmediate(() => {
        updateSessionEnd(end.tab, { notResumed: plan.why })
        onChanged()
      })
      return
    }
    pending.add(key)
    noteHeal(key, now)
    // Read now: the runner forgets a tab a few seconds after it exits.
    const started = ptyStartedForTab(end.tab)
    setTimeout(() => {
      bringBack(end, started)
        .catch((e) => {
          const reason = redactedErrorText(e)
          console.warn(`[session-heal] ${end.tab}: ${reason}`)
          updateSessionEnd(end.tab, { notResumed: reason.slice(0, 160) })
        })
        .finally(() => {
          pending.delete(key)
          onChanged()
        })
    }, afterMs).unref()
  })
}
